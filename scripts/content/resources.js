// Companion assets are delivered verbatim with their declared relative paths.
const mediaFormats = new Map([
  ['wav', ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave']],
  ['mp3', ['audio/mpeg']],
  ['ogg', ['audio/ogg', 'video/ogg', 'application/ogg']],
  ['opus', ['audio/opus', 'audio/ogg']],
  ['m4a', ['audio/mp4', 'audio/x-m4a']],
  ['aac', ['audio/aac']],
  ['flac', ['audio/flac', 'audio/x-flac']],
  ['weba', ['audio/webm']],
  ['mp4', ['video/mp4', 'audio/mp4']],
  ['webm', ['video/webm', 'audio/webm']],
  ['png', ['image/png']],
  ['jpeg', ['image/jpeg']],
  ['jpg', ['image/jpeg']],
  ['webp', ['image/webp']],
  ['gif', ['image/gif']],
  ['avif', ['image/avif']],
  ['json', ['application/json']],
  ['vtt', ['text/vtt']],
]);

const ascii = (data, start, end) => data.toString('ascii', start, end);
const hex = (data, end) => data.toString('hex', 0, end);

// This verifies container signatures. WAV also gets extent and frame checks.
const mediaSignatures = {
  wav: validWave,
  mp3: data => ascii(data, 0, 3) === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0),
  ogg: data => ascii(data, 0, 4) === 'OggS',
  opus: data => ascii(data, 0, 4) === 'OggS' && data.includes('OpusHead'),
  m4a: data => ascii(data, 4, 8) === 'ftyp',
  aac: data => data[0] === 0xff && (data[1] & 0xf6) === 0xf0,
  flac: data => ascii(data, 0, 4) === 'fLaC',
  weba: data => hex(data, 4) === '1a45dfa3',
  mp4: data => ascii(data, 4, 8) === 'ftyp',
  webm: data => hex(data, 4) === '1a45dfa3',
  png: data => hex(data, 8) === '89504e470d0a1a0a',
  jpeg: data => hex(data, 3) === 'ffd8ff',
  jpg: data => hex(data, 3) === 'ffd8ff',
  webp: data => ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 12) === 'WEBP',
  gif: data => /^GIF8[79]a$/.test(ascii(data, 0, 6)),
  avif: data => ascii(data, 4, 8) === 'ftyp' && /avif|avis/.test(ascii(data, 8, 32)),
  json: data => {
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    return true;
  },
  vtt: data => /^WEBVTT(?:[ \t]|\r?\n|$)/.test(new TextDecoder('utf-8', { fatal: true }).decode(data)),
};

function validWave(bytes) {
  if (bytes.length < 44 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 12) !== 'WAVE'
      || bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let blockSize;
  let audioSize;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return false;
    const kind = ascii(bytes, offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    offset = end + (size % 2);
    // Some writers omit the final pad byte when the data chunk has an odd size.
    if (end > bytes.length || offset > bytes.length + 1) return false;
    if (kind === 'fmt ') {
      if (size < 16 || blockSize !== undefined) return false;
      let codec = bytes.readUInt16LE(start);
      if (codec === 0xfffe && size >= 40) codec = bytes.readUInt16LE(start + 24);
      if (codec !== 1 && codec !== 3) return false;
      const channels = bytes.readUInt16LE(start + 2);
      const sampleRate = bytes.readUInt32LE(start + 4);
      const dataRate = bytes.readUInt32LE(start + 8);
      blockSize = bytes.readUInt16LE(start + 12);
      const bits = bytes.readUInt16LE(start + 14);
      if (!channels || !sampleRate || ![8, 16, 24, 32, 64].includes(bits)
          || blockSize !== channels * (bits / 8) || dataRate !== blockSize * sampleRate) return false;
    } else if (kind === 'data') {
      if (audioSize !== undefined) return false;
      audioSize = size;
    }
  }
  return Boolean(blockSize && audioSize && audioSize % blockSize === 0);
}

function validateResourceAvailability(module) {
  const required = new Set(module.blocks.filter(block => block.required)
    .flatMap(block => block.data.resourceIds ?? []));
  for (const activity of module.activities.filter(activity => activity.required)) {
    for (const id of activity.resourceIds) required.add(id);
    for (const question of activity.questions) {
      for (const id of question.resourceIds) required.add(id);
    }
  }

  const resources = new Map(module.resources.map(resource => [resource.id, resource]));
  const blocks = new Map(module.blocks.map(block => [block.id, block]));
  const audio = ['audio', 'listeningPassage', 'pronunciation', 'tts'];
  for (const resource of module.resources) {
    if (resource.delivery === 'external') {
      const url = new URL(resource.url);
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error(`Resource ${resource.id} requires a public HTTPS URL without credentials`);
      }
    }
    if (!required.has(resource.id) || ['companion', 'inline'].includes(resource.delivery)) continue;

    const fallback = blocks.get(resource.fallbackBlockId);
    if (!fallback || fallback.type === 'extension') {
      throw new Error(`Required resource ${resource.id} (${resource.delivery}) needs a usable self-contained fallback`);
    }
    const substitutes = (fallback.data.resourceIds ?? []).map(id => resources.get(id));
    if (substitutes.some(candidate => !['companion', 'inline'].includes(candidate.delivery))) {
      throw new Error(`Fallback ${fallback.id} for required resource ${resource.id} has a nonlocal or unavailable dependency`);
    }
    const format = audio.includes(resource.type) ? 'audio/' : resource.type === 'signedVideo' ? 'video/' : null;
    if (format && !substitutes.some(candidate => candidate.delivery === 'companion' && candidate.format.startsWith(format))) {
      throw new Error(`Fallback ${fallback.id} for required resource ${resource.id} must supply recorded ${format.slice(0, -1)}`);
    }
  }
}

export function validateCompanions(module, files) {
  validateResourceAvailability(module);
  const verified = new Map();
  for (const resource of module.resources) {
    if (resource.delivery !== 'companion') continue;
    const { id, path, format } = resource;
    const bytes = files.get(path);
    if (!bytes) throw new Error(`Resource ${id} is missing its exact companion path ${path}`);
    const suffix = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    if (!mediaFormats.get(suffix)?.includes(format)) {
      throw new Error(`Resource ${id} path ${path} conflicts with declared media type ${format}`);
    }
    try {
      if (!bytes.length || !mediaSignatures[suffix](bytes)) throw new Error('invalid file or media container');
    } catch (error) {
      throw new Error(`Resource ${id} at ${path} is unreadable: ${error.message}`);
    }
    verified.set(path, bytes);
  }
  return verified;
}

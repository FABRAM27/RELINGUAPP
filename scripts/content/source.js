import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import crc32 from 'crc-32'
import yauzl from 'yauzl'

const MiB = 1024 * 1024

export const DEFAULT_LIMITS = Object.freeze({
  maxEntries: 2048,
  maxArchiveBytes: 128 * MiB,
  maxFileBytes: 128 * MiB,
  maxModuleBytes: 16 * MiB,
  maxTotalBytes: 256 * MiB,
  maxCompressionRatio: 512,
})

const languageDirectory = /^(?:(?:[a-z]{2,8}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?(?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*(?:-x(?:-[a-z0-9]{1,8})+)?)|x(?:-[a-z0-9]{1,8})+)$/i
const packageFolder = /-(?:PRE_A1|A1|A2|B1|B2|C1)(?:_|$)/i
const excludedNames = new Set([
  'archive', 'archives', 'archived', 'backup', 'backups', 'build', 'dist',
  'docs', 'documentation', 'example', 'examples', 'fixtures', 'generated',
  'node_modules', 'scratch', 'temp', 'test', 'tests', 'tmp',
])
const allowedExtensions = new Set([
  '.json', '.wav', '.mp3', '.ogg', '.opus', '.m4a', '.aac', '.flac', '.weba',
  '.mp4', '.webm', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.vtt',
])
const portableDirectory = /^[a-z0-9_-]+$/i
const portableFile = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/i
const deviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i

function compareNames(left, right) {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
}

function ignored(name) {
  const lower = name.toLowerCase()
  if (name.startsWith('.') || name.endsWith('~') || excludedNames.has(lower)
    || /^readme(?:\.|$)/i.test(name)) return true
  return !languageDirectory.test(name)
    && /[._-](?:tmp|temp|part|partial|bak|old|archive|archived)(?:\.(?:zip|json))?$/i.test(name)
}

async function list(path, allowMissing = false) {
  try {
    return (await readdir(path, { withFileTypes: true })).sort(compareNames)
  } catch (error) {
    if (allowMissing && error.code === 'ENOENT') return []
    throw error
  }
}

function packageExtension(name) {
  const extension = extname(name).toLowerCase()
  return extension === '.zip' || extension === '.json' ? extension : null
}

export async function discoverPackages(lessonsRoot) {
  try {
    if (!(await lstat(lessonsRoot)).isDirectory()) {
      throw new Error(`${lessonsRoot} must be a real directory`)
    }
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }

  const candidates = []
  const languages = new Map()
  for (const language of await list(lessonsRoot)) {
    if (ignored(language.name)) continue
    const path = join(lessonsRoot, language.name)
    if (packageExtension(language.name) && packageFolder.test(language.name)) {
      throw new Error(`${path}: move the package into lessons/<languageTag>/`)
    }
    if (!languageDirectory.test(language.name)) continue
    if (language.isSymbolicLink()) throw new Error(`${path}: symlink language directory`)
    if (!language.isDirectory()) continue
    const key = language.name.toLowerCase()
    if (languages.has(key)) {
      throw new Error(`${path}: language directory case-collides with ${languages.get(key)}`)
    }
    languages.set(key, language.name)

    for (const entry of await list(path)) {
      if (ignored(entry.name)) continue
      const source = join(path, entry.name)
      const extension = packageExtension(entry.name)
      if (entry.isSymbolicLink()) {
        throw new Error(`${source}: symlink educational package`)
      }
      if (entry.isFile() && extension) {
        candidates.push({
          path: source,
          language: language.name,
          stem: basename(entry.name, extname(entry.name)),
          kind: extension.slice(1),
        })
      }
      if (entry.isDirectory() && (packageFolder.test(entry.name)
        || (await list(source)).some(child => !ignored(child.name) && packageExtension(child.name) === '.json'))) {
        candidates.push({ path: source, language: language.name, stem: entry.name, kind: 'directory' })
      }
    }
  }
  return candidates
}

async function collect(stream, maximum, path) {
  const chunks = []
  let count = 0
  for await (const chunk of stream) {
    count += chunk.length
    if (count > maximum) throw new Error(`${path}: exceeded ${maximum} byte limit while reading`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, count)
}

async function readRegularFile(path, maximum) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const before = await handle.stat()
    if (!before.isFile()) throw new Error(`${path}: expected a regular file`)
    if (before.size > maximum) throw new Error(`${path}: exceeds ${maximum} byte limit`)
    const data = await collect(handle.createReadStream({ autoClose: false }), maximum, path)
    if (before.size !== data.length) throw new Error(`${path}: changed size during reading`)
    return data
  } finally {
    await handle.close()
  }
}

function checkPath(name, directory, seen, explicit) {
  const segments = name.split('/')
  const filename = segments.pop()
  if (name.length > 4096 || [...segments, filename].some(part => part.length > 255 || deviceName.test(part))
    || !segments.every(part => portableDirectory.test(part))
    || !(directory ? portableDirectory : portableFile).test(filename)) {
    throw new Error(`${name}: unsafe package path`)
  }
  if (!directory && !allowedExtensions.has(extname(filename).toLowerCase())) {
    throw new Error(`${name}: unsupported package file type`)
  }
  if (explicit.has(name)) throw new Error(`${name}: duplicate package entry`)
  explicit.add(name)

  let parent = ''
  for (const segment of segments) {
    parent = parent ? `${parent}/${segment}` : segment
    registerPath(parent, true, seen)
  }
  registerPath(name, directory, seen)
}

function registerPath(name, directory, seen) {
  const key = name.toLowerCase()
  const prior = seen.get(key)
  if (prior && (prior.name !== name || prior.directory !== directory)) {
    throw new Error(`${name}: case or path type collision with ${prior.name}`)
  }
  seen.set(key, { name, directory })
}

function prepareEntries(entries, stem, limits) {
  const files = []
  const seen = new Map()
  const explicit = new Set()
  let size = 0

  for (const entry of entries) {
    checkPath(entry.name, entry.directory, seen, explicit)
    if (entry.directory) continue
    const maximum = entry.name === `${stem}.json`
      ? Math.min(limits.maxModuleBytes, limits.maxFileBytes) : limits.maxFileBytes
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > maximum) {
      throw new Error(`${entry.name}: declared size exceeds ${maximum} byte file limit`)
    }
    size += entry.size
    if (size > limits.maxTotalBytes) {
      throw new Error(`${entry.name}: package exceeds ${limits.maxTotalBytes} byte decompressed limit`)
    }
    files.push(entry)
  }

  const roots = files.filter(({ name }) => !name.includes('/') && extname(name).toLowerCase() === '.json')
  if (roots.length !== 1 || roots[0].name !== `${stem}.json`) {
    const found = roots.map(({ name }) => name).join(', ') || 'none'
    throw new Error(`expected exactly one root module JSON named ${stem}.json, found ${found}`)
  }
  return files
}

async function readEntries(entries, stem, limits, read) {
  const files = new Map()
  let moduleBytes
  let total = 0
  for (const entry of prepareEntries(entries, stem, limits)) {
    const main = entry.name === `${stem}.json`
    const maximum = Math.min(
      main ? limits.maxModuleBytes : limits.maxFileBytes,
      limits.maxFileBytes,
      limits.maxTotalBytes - total,
    )
    const data = await read(entry, maximum)
    if (data.length !== entry.size) throw new Error(`${entry.name}: declared and read sizes disagree`)
    total += data.length
    if (main) moduleBytes = data
    else files.set(entry.name, data)
  }
  return { moduleBytes, files }
}

async function directoryEntries(root, limits) {
  const entries = []
  const visit = async (path, relative) => {
    for (const entry of await list(path)) {
      const name = relative ? `${relative}/${entry.name}` : entry.name
      if (entries.length >= limits.maxEntries) {
        throw new Error(`${name}: package exceeds ${limits.maxEntries} entries`)
      }
      const source = join(path, entry.name)
      const stat = await lstat(source)
      const directory = stat.isDirectory()
      if (!directory && !stat.isFile()) throw new Error(`${name}: expected a regular file or directory`)
      // Check each component before walking children so malformed names cannot drive deep scans.
      const valid = directory ? portableDirectory : portableFile
      if (!valid.test(entry.name) || name.length > 4096 || deviceName.test(entry.name)) {
        throw new Error(`${name}: unsafe package path`)
      }
      entries.push({ name, source, directory, size: directory ? 0 : stat.size })
      if (directory) await visit(source, name)
    }
  }

  if (!(await lstat(root)).isDirectory()) throw new Error(`${root}: expected a real directory`)
  await visit(root, '')
  return entries
}

async function zipEntries(zip, limits) {
  if (zip.entryCount > limits.maxEntries) {
    throw new Error(`archive exceeds ${limits.maxEntries} entries`)
  }
  const entries = []
  for await (const file of zip.eachEntry()) {
    const { fileName, uncompressedSize, compressedSize, externalFileAttributes } = file
    const directory = fileName.endsWith('/')
    const modeType = (externalFileAttributes >>> 16) & 0o170000
    if (modeType && modeType !== (directory ? 0o040000 : 0o100000)) {
      throw new Error(`${fileName}: symlink or special archive entry`)
    }
    if (file.isEncrypted() || ![0, 8].includes(file.compressionMethod)) {
      throw new Error(`${fileName}: unsupported encryption or compression method`)
    }
    if (directory && uncompressedSize) {
      throw new Error(`${fileName}: unexpected data in directory entry`)
    }
    if (uncompressedSize > 8 * MiB && uncompressedSize > compressedSize * limits.maxCompressionRatio) {
      throw new Error(`${fileName}: exceeds maximum compression ratio (${limits.maxCompressionRatio}:1)`)
    }
    const local = await zip.readLocalFileHeaderPromise(file)
    const dataDescriptor = Boolean(file.generalPurposeBitFlag & 8)
    const sizeMatches = (value, expected) => value === expected || value === 0xffffffff
    if (!local.fileName.equals(file.fileNameRaw) || !file.fileNameRaw.equals(Buffer.from(fileName, 'ascii'))
      || local.compressionMethod !== file.compressionMethod || local.generalPurposeBitFlag !== file.generalPurposeBitFlag
      || (!dataDescriptor && (local.crc32 !== file.crc32
        || !sizeMatches(local.compressedSize, compressedSize)
        || !sizeMatches(local.uncompressedSize, uncompressedSize)))) {
      throw new Error(`${fileName}: ZIP member name or metadata differs between headers`)
    }
    const name = directory ? fileName.slice(0, -1) : fileName
    entries.push({ name, size: uncompressedSize, file, directory })
  }
  return entries
}

export async function loadPackage(candidate, overrides = {}) {
  if (!overrides || Array.isArray(overrides) || typeof overrides !== 'object') {
    throw new Error('content limits must be a JSON object')
  }
  const limits = { ...DEFAULT_LIMITS, ...overrides }
  for (const [field, value] of Object.entries(limits)) {
    if (!Object.hasOwn(DEFAULT_LIMITS, field)) throw new Error(`unknown content limit ${field}`)
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`invalid content limit ${field}`)
  }

  if (candidate.kind === 'json') {
    const maximum = Math.min(limits.maxModuleBytes, limits.maxFileBytes, limits.maxTotalBytes)
    return { moduleBytes: await readRegularFile(candidate.path, maximum), files: new Map() }
  }
  if (candidate.kind === 'directory') {
    const entries = await directoryEntries(candidate.path, limits)
    return readEntries(entries, candidate.stem, limits, (entry, maximum) => readRegularFile(entry.source, maximum))
  }
  if (candidate.kind !== 'zip') throw new Error(`unsupported package kind: ${candidate.kind}`)

  const bytes = await readRegularFile(candidate.path, limits.maxArchiveBytes)
  const options = { autoClose: false, strictFileNames: true, validateEntrySizes: true }
  const zip = await yauzl.fromBufferPromise(bytes, options).catch(error => {
    throw new Error(`invalid ZIP archive: ${error.message}`, { cause: error })
  })
  try {
    const entries = await zipEntries(zip, limits)
    return await readEntries(entries, candidate.stem, limits, async ({ name, file }, maximum) => {
      const stream = await zip.openReadStreamPromise(file)
      const data = await collect(stream, maximum, name)
      if ((crc32.buf(data) >>> 0) !== file.crc32) throw new Error(`${name}: ZIP CRC32 integrity check failed`)
      return data
    })
  } finally {
    zip.close()
  }
}

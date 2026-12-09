import { createHash } from 'node:crypto';
import { parseTree, printParseErrorCode } from 'jsonc-parser';

export function readModuleJson(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) {
    throw new Error('JSON must use UTF-8 without a byte-order mark');
  }
  const contents = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const errors = [];
  const tree = parseTree(contents, errors, { disallowComments: true });
  if (errors.length) {
    const error = errors[0];
    throw new Error(`Invalid JSON at character ${error.offset}: ${printParseErrorCode(error.error)}`);
  }
  inspectJson(tree, '$');
  return JSON.parse(contents);
}

function inspectJson(node, path) {
  if (node.type === 'object') {
    const keys = new Set();
    for (const { children: [key, value] } of node.children) {
      if (keys.has(key.value)) throw new Error(`Duplicate JSON member ${JSON.stringify(key.value)} at ${path}`);
      keys.add(key.value);
      inspectJson(key, path);
      inspectJson(value, `${path}[${JSON.stringify(key.value)}]`);
    }
  }
  if (node.type === 'array') {
    for (const [index, child] of node.children.entries()) inspectJson(child, `${path}[${index}]`);
  }
  if (node.type === 'string' && /[\uD800-\uDFFF]/u.test(node.value)) {
    throw new Error(`Unpaired Unicode surrogate at ${path}`);
  }
  if (node.type === 'number' && !Number.isFinite(node.value)) {
    throw new Error(`Non-finite number at ${path}`);
  }
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => (
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function moduleHash(json, resources) {
  const assets = [...resources.entries()].sort(([left], [right]) => left < right ? -1 : Number(left > right));
  return sha256(canonicalJson([sha256(json), assets.map(([name, bytes]) => [name, sha256(bytes)])]));
}

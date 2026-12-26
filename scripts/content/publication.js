import {
  mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { catalogueModules, createCatalogue, releaseHash, summarizeModule } from './catalogue.js';
import { canonicalJson, moduleHash } from './encoding.js';
import { checkBinding, checkSelection, registrationIndex } from './eligibility.js';

const digestPattern = /^[0-9a-f]{64}$/;
const localIdPattern = /^[A-Za-z0-9_-]+$/;

export async function readOptionalJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw new Error(`${path}: ${error.message}`, { cause: error });
  }
}

export function addAccepted(accepted, { id, revision, hash }, { baseline = false } = {}) {
  if (!localIdPattern.test(id) || !Number.isSafeInteger(revision) || revision < 1 || !digestPattern.test(hash)) {
    throw new Error(`Invalid publication ledger entry for ${id}`);
  }
  const previous = accepted.get(id);
  if (!previous || revision > previous.revision) {
    accepted.set(id, { revision, hash });
  } else if (revision === previous.revision && hash !== previous.hash) {
    throw new Error(`${id}: conflicting content at revision ${revision}; use a newer revision for changes`);
  } else if (revision < previous.revision && !baseline) {
    throw new Error(`${id}: revision downgrade from ${previous.revision} to ${revision} is not allowed`);
  }
}

export async function readAccepted(paths, output) {
  const accepted = new Map();
  for (const path of paths.filter(Boolean)) {
    const ledger = await readOptionalJson(path);
    if (!ledger) continue;
    if (ledger.formatVersion !== 1 || typeof ledger.modules !== 'object' || !ledger.modules || Array.isArray(ledger.modules)) {
      throw new Error(`${path}: invalid publication ledger`);
    }
    for (const [id, edition] of Object.entries(ledger.modules)) {
      addAccepted(accepted, { id, ...edition }, { baseline: true });
    }
  }
  const active = await readOptionalJson(join(output, 'catalogue.json'));
  if (active) {
    for (const entry of catalogueModules(active)) addAccepted(accepted, entry, { baseline: true });
  }
  return accepted;
}

function jsonBytes(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function atomicWrite(path, content) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const stage = await mkdtemp(join(directory, '.pending-'));
  try {
    const pending = join(stage, 'file');
    await writeFile(pending, content);
    await rename(pending, path);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function writeLedger(path, accepted) {
  const modules = Object.fromEntries([...accepted.entries()].sort(([left], [right]) => left < right ? -1 : Number(left > right)));
  await atomicWrite(path, jsonBytes({ formatVersion: 1, modules }));
}

function inside(parent, path) {
  const base = resolve(parent);
  const target = resolve(base, path);
  if (!target.startsWith(`${base}${sep}`)) throw new Error(`Unsafe publication path: ${path}`);
  return target;
}

function verifyIndex(catalogue) {
  if (catalogue.formatVersion !== 1 || !digestPattern.test(catalogue.releaseId)) {
    throw new Error('Invalid generated catalogue version or release identifier');
  }
  const modules = catalogueModules(catalogue);
  if (new Set(modules.map(({ id }) => id)).size !== modules.length || releaseHash(modules) !== catalogue.releaseId) {
    throw new Error('Catalogue has duplicate modules or its declared release hash differs');
  }
  return modules;
}

// The static build copies a whole directory. Refuse extra files and folders,
// including old release trees that cleanup may have failed to prune.
async function verifyInventory(root, allowed) {
  for (const path of allowed) {
    const parent = dirname(path);
    if (parent !== root) allowed.add(parent);
  }
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (!allowed.has(path) || (!entry.isFile() && !entry.isDirectory())) {
      throw new Error(`Unexpected file or directory in generated content: ${path}`);
    }
  }
}

async function verifyRelease(root, catalogue, bindings) {
  const packages = [];
  const allowed = new Set();
  for (const item of verifyIndex(catalogue)) {
    const { id, modulePath, assetBase, hash } = item;
    const base = `releases/${catalogue.releaseId}/${id}/`;
    if (!localIdPattern.test(id) || assetBase !== base || modulePath !== `${base}${id}.json`) {
      throw new Error(`Invalid catalogue paths for ${id}`);
    }
    const path = inside(root, modulePath);
    allowed.add(path);
    const moduleBytes = await readFile(path);
    const module = JSON.parse(moduleBytes);
    if (module.meta.moduleId !== id || module.meta.revision !== item.revision) {
      throw new Error(`Catalogue metadata does not agree with normalized module ${id}`);
    }
    const resources = new Map();
    for (const resource of module.resources) {
      if (resource.delivery !== 'companion') continue;
      const asset = inside(inside(root, assetBase), resource.path);
      allowed.add(asset);
      resources.set(resource.path, await readFile(asset));
    }
    if (moduleHash(moduleBytes, resources) !== hash) throw new Error(`Publication integrity check failed for ${id}`);
    if (bindings) await checkBinding(bindings, module, hash);
    packages.push(summarizeModule(module, hash));
  }
  const release = resolve(root, 'releases', catalogue.releaseId);
  if (bindings) {
    checkSelection(bindings, packages);
    allowed.add(resolve(root, 'catalogue.json'));
    allowed.add(release);
  }
  // During activation another release may still be serving learners. The
  // completed publication and the static build must contain only this one.
  await verifyInventory(bindings ? resolve(root) : release, allowed);
  if (canonicalJson(createCatalogue(packages)) !== canonicalJson(catalogue)) {
    throw new Error('Generated catalogue metadata or hierarchy differs from the normalized modules');
  }
}

export async function verifyContent(output, registrations) {
  const catalogue = await readOptionalJson(join(output, 'catalogue.json'));
  if (!catalogue) throw new Error(`Generated catalogue not found in ${output}`);
  await verifyRelease(output, catalogue, registrationIndex(registrations));
  return catalogue;
}

export async function createStage(cache) {
  const stage = await mkdtemp(join(cache, 'stage-'));
  await mkdir(join(stage, 'modules'));
  return stage;
}

export async function stageModule(stage, { module, normalized, resources }) {
  const id = module.meta.moduleId;
  const root = inside(join(stage, 'modules'), id);
  await mkdir(root);
  await writeFile(join(root, `${id}.json`), normalized);
  for (const [path, bytes] of resources) {
    const target = inside(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: 'wx' });
  }
}

export async function publishContent(output, catalogue, stage) {
  const releaseDir = join('releases', catalogue.releaseId);
  await mkdir(join(stage, 'releases'));
  await rename(join(stage, 'modules'), join(stage, releaseDir));
  await verifyRelease(stage, catalogue);
  await mkdir(join(output, 'releases'), { recursive: true });
  try {
    await rename(join(stage, releaseDir), join(output, releaseDir));
  } catch (error) {
    if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error;
    await verifyRelease(output, catalogue);
  }
  await atomicWrite(join(output, 'catalogue.json'), jsonBytes(catalogue));
  // The catalogue is the activation pointer. Pruning is cleanup after activation.
  try {
    const entries = await readdir(join(output, 'releases'), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && digestPattern.test(entry.name) && entry.name !== catalogue.releaseId) {
        await rm(join(output, 'releases', entry.name), { force: true, recursive: true });
      }
    }
  } catch (error) {
    console.warn(`Could not prune an unused publication release: ${error.message}`);
  }
}

import { registrations } from '../../src/registry.js';
import { verifyDependencies } from './curriculum.js';

export function registrationIndex(entries = registrations) {
  const index = new Map();
  for (const entry of entries) {
    const { id, revision, hash, implementation } = entry;
    if (index.has(id)) throw new Error(`Duplicate implementation registration for ${id}`);
    if (!id || !Number.isSafeInteger(revision) || revision < 1 || !/^[0-9a-f]{64}$/.test(hash)) {
      throw new Error(`Invalid implementation registration for ${id}`);
    }
    for (const method of ['validate', 'renderReading', 'renderWork']) {
      if (typeof implementation?.[method] !== 'function') {
        throw new Error(`${id}: the registered lesson implementation is missing ${method}()`);
      }
    }
    index.set(id, entry);
  }
  return index;
}

// Replacing a registered source must never silently remove its previous
// edition. Fail before activation, leaving the previous site intact.
export async function checkBinding(index, module, hash) {
  const { moduleId: id, revision } = module.meta;
  const entry = index.get(id);
  if (!entry) throw new Error(`${id}: no registered lesson implementation`);
  if (entry.revision !== revision || entry.hash !== hash) {
    throw new Error(`${id}: source revision ${revision} and fingerprint ${hash} do not match the registered edition. Review and materialize this candidate before updating the registration.`);
  }
  if (await entry.implementation.validate(module) === false) {
    throw new Error(`${id}: the authored lesson rejected this edition`);
  }
}

export function checkSelection(index, selected) {
  const present = new Set(selected.map(({ meta }) => meta.moduleId));
  for (const id of index.keys()) {
    if (!present.has(id)) throw new Error(`${id}: missing source for a registered lesson`);
  }
  verifyDependencies(selected, { requireAll: true });
}

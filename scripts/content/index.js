import { mkdir, rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { checkBinding, checkSelection, registrationIndex } from './eligibility.js';
import { createCatalogue, summarizeModule } from './catalogue.js';
import { verifyDependencies } from './curriculum.js';
import { addAccepted, createStage, publishContent, readAccepted, stageModule, writeLedger } from './publication.js';
import { discoverPackages } from './source.js';
import { createValidator } from './validation.js';

export { catalogueModules } from './catalogue.js';
export { verifyContent } from './publication.js';

export async function buildContent({
  root = process.cwd(),
  lessonsRoot = join(root, 'lessons'),
  schemaRoot = join(root, 'schemas', 'educational-module'),
  output = join(root, 'public', 'content'),
  publish = true,
  accept = false,
  checkCurriculum = true,
  registrations,
  onSource,
  limits,
} = {}) {
  if (accept && !publish) throw new Error('A release must be published locally before it can be accepted');
  const cache = join(root, '.relinguapp');
  const lock = join(cache, 'build.lock');
  const localLedger = join(cache, 'accepted.json');
  const repositoryLedger = join(root, 'publication-ledger.json');
  if (publish) {
    await mkdir(cache, { recursive: true });
    try {
      await mkdir(lock);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      throw new Error(`Content build lock exists at ${lock}; wait for the active build or remove a stale lock after verifying no build is running`);
    }
  }
  let stage;
  try {
    const candidates = await discoverPackages(lessonsRoot);
    const validate = createValidator(schemaRoot, { limits, checkCurriculum });
    const bindings = registrationIndex(registrations);
    const accepted = await readAccepted([repositoryLedger, process.env.RELINGUAPP_LEDGER, localLedger], output);
    const packages = [];
    const selected = [];
    const stems = new Set();
    if (publish) stage = await createStage(cache);
    for (const candidate of candidates) {
      if (stems.has(candidate.stem)) {
        throw new Error(`${candidate.path}: duplicate module identity ${candidate.stem}; provide one active package representation`);
      }
      stems.add(candidate.stem);
      const item = await validate(candidate);
      const summary = { ...summarizeModule(item.module, item.hash), source: item.source };
      const { moduleId: id, revision } = summary.meta;
      // The ledger remembers every validated source, including pending ones.
      const edition = { id, revision, hash: item.hash };
      onSource?.({ ...edition, registered: bindings.has(id) });
      addAccepted(accepted, edition);
      packages.push(summary);
      if (!bindings.has(id)) continue;
      await checkBinding(bindings, item.module, item.hash);
      if (stage) await stageModule(stage, item);
      selected.push(summary);
    }
    verifyDependencies(packages);
    checkSelection(bindings, selected);
    const catalogue = createCatalogue(selected);
    if (publish) {
      await publishContent(output, catalogue, stage);
      await writeLedger(localLedger, accepted);
      if (accept) await writeLedger(repositoryLedger, accepted);
    }
    return catalogue;
  } finally {
    try {
      if (stage) await rm(stage, { recursive: true, force: true });
    } finally {
      if (publish) await rmdir(lock);
    }
  }
}

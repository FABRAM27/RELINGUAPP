import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';
import { buildContent } from '../../scripts/content/index.js';
import { discoverPackages, loadPackage } from '../../scripts/content/source.js';
import { canonicalJson, moduleHash } from '../../scripts/content/encoding.js';
import { registrations as authoredLessons } from '../../src/registry.js';
import * as implementation from './fixture-implementation.js';

const inheritedLedger = process.env.RELINGUAPP_LEDGER;
if (inheritedLedger !== undefined) {
  // Fixture publications use ledgers in their own temporary repositories.
  before(() => { delete process.env.RELINGUAPP_LEDGER; });
  after(() => { process.env.RELINGUAPP_LEDGER = inheritedLedger; });
}

export const repository = fileURLToPath(new URL('../../', import.meta.url));
export const initialId = 'nb-PRE_A1_U01_L01';
export const secondId = 'nb-PRE_A1_U01_L02';
export const initialArchive = join(repository, 'lessons', 'nb', `${initialId}.zip`);
export const schemaRoot = join(repository, 'schemas/educational-module');
export const authenticSHA256 = '3bae16c36b4cf34f752e17720f3a44248fead9704c578d130ac2b1458fc45c70';

export async function originalLessonPresent() {
  try {
    const bytes = await readFile(initialArchive);
    return createHash('sha256').update(bytes).digest('hex') === authenticSHA256;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function appendixB1() {
  const path = new URL('../fixtures/ulc-v1-appendix-b1.json', import.meta.url);
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function temporaryPublication(t, { authentic = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'relinguapp-test-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const options = {
    root,
    lessonsRoot: join(root, 'lessons'),
    output: join(root, 'public/content'),
    schemaRoot,
    checkCurriculum: authentic,
    fixtureRegistry: !authentic,
  };
  await mkdir(join(options.lessonsRoot, 'nb'), { recursive: true });
  const initialPath = join(options.lessonsRoot, 'nb', `${initialId}.zip`);
  if (authentic) {
    // Keep this single-lesson fixture independent of future registrations.
    options.registrations = authoredLessons.filter(({ id }) => id === initialId);
    await cp(initialArchive, initialPath);
  } else {
    const { module, files } = await technicalLesson();
    await writeFixtureArchive(initialPath, module, files);
  }
  return options;
}

export async function readInitialPackage() {
  const source = await loadPackage({
    path: initialArchive,
    kind: 'zip',
    language: 'nb',
    stem: initialId,
  });
  return { module: JSON.parse(source.moduleBytes), files: source.files };
}

function mapStrings(value, transform) {
  if (typeof value === 'string') return transform(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, transform));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, mapStrings(item, transform)]),
    );
  }
  return value;
}

export function nextLessonFixture(original) {
  const priorCoreCount = original.inventory.words.length;
  const priorExpressionCount = original.inventory.expressions.length;
  const fixture = mapStrings(original, (value) => {
    if (/^W\d{6}$/.test(value)) return `W${String(Number(value.slice(1)) + priorCoreCount).padStart(6, '0')}`;
    if (/^E\d{6}$/.test(value)) return `E${String(Number(value.slice(1)) + priorExpressionCount).padStart(6, '0')}`;
    return value.replaceAll('PRE_A1_U01_L01', 'PRE_A1_U01_L02');
  });
  Object.assign(fixture.meta, {
    originalTitle: 'Technical fixture · Second module',
    levelLessonNumber: 2,
    unitLessonNumber: 2,
    coursePosition: 2,
  });
  fixture.alignment.prerequisites = ['PRE_A1_U01_L01'];
  Object.assign(fixture.inventory, {
    priorCoreCount,
    priorExpressionCount,
    cumulativeCoreCount: priorCoreCount * 2,
    cumulativeExpressionCount: priorExpressionCount * 2,
  });
  return fixture;
}

export function additionalLanguageFixture(original) {
  const fixture = mapStrings(original, (value) => value === 'nb'
    ? 'en'
    : value.replace(/^(?:nb(?=[_-])|ULC-nb$)/, (prefix) => prefix.replace('nb', 'en')));
  fixture.meta.languageName = 'Technical fixture language';
  fixture.meta.standardVariety = 'Technical fixture variety';
  fixture.meta.originalTitle = 'Technical fixture · Additional language';
  return fixture;
}

export function revisedLessonFixture(original, originalFiles) {
  const oldPath = original.resources[0].path;
  const updatedPath = 'media/fixture-replacement.wav';
  const fixture = mapStrings(original, (value) => value === oldPath ? updatedPath : value);
  fixture.meta.originalTitle = 'Technical fixture · Revised module';
  fixture.meta.revision = 2;
  const date = fixture.meta.createdOn;
  fixture.meta.revisedOn = date;
  fixture.meta.history.push({
    revision: 2,
    date,
    reason: 'Exercise publication replacement in an isolated technical test.',
    affected: [initialId],
    consequences: 'Change a companion path for the lifecycle test.',
  });
  // A different supplied recording makes both the path and file contents change.
  const files = new Map(originalFiles);
  files.set(updatedPath, files.get(original.resources[1].path));
  files.delete(oldPath);
  return { module: fixture, files, oldPath, updatedPath };
}

export async function assessmentFixture({ level, unitId, moduleType, prerequisites }) {
  const fixture = await appendixB1();
  const universalModuleId = unitId ? `${unitId}_CHECK` : `${level}_EXIT`;
  const moduleId = `nb-${universalModuleId}`;
  delete fixture.meta.parentModuleId;
  delete fixture.meta.unitId;
  if (unitId) fixture.meta.unitId = unitId;
  Object.assign(fixture.meta, {
    level,
    moduleType,
    moduleId,
    universalModuleId,
    levelDesignVersion: `ULC-${level}-1.0`,
    languageTag: 'nb',
    languageName: 'Norwegian',
    standardVariety: 'Technical fixture',
    courseId: 'ULC-nb',
    originalTitle: `Technical fixture · ${moduleType}`,
    status: 'complete',
  });
  fixture.meta.history[0].affected = [moduleId];
  fixture.alignment.prerequisites = prerequisites;
  fixture.sections[0].role = 'assessment';
  return fixture;
}

function fixtureWave(sample) {
  const sampleRate = 8000;
  const frames = Buffer.alloc(800, sample);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(frames.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(frames.length, 40);
  return Buffer.concat([header, frames]);
}

export async function technicalLesson() {
  const module = await assessmentFixture({
    level: 'PRE_A1',
    unitId: 'PRE_A1_U01',
    moduleType: 'lesson',
    prerequisites: [],
  });
  Object.assign(module.meta, {
    universalModuleId: 'PRE_A1_U01_L01',
    moduleId: initialId,
    originalTitle: 'Technical fixture · First module',
    levelLessonNumber: 1,
    unitLessonNumber: 1,
    coursePosition: 1,
  });
  module.meta.history[0].affected = [initialId];
  const id = 'W000001';
  const formId = 'nb_FORM_000001';
  module.alignment.expectedWordIds = [id];
  Object.assign(module.inventory, {
    words: [{
      id,
      headword: 'Marker',
      meaning: 'The position used by this technical test.',
      referenceCategory: 'Noun',
      senseRestriction: 'Technical illustration only.',
      realizations: [{ formId, condition: 'Fixture usage.' }],
      mappingNote: 'One labeled position in the fixture.',
      exampleIds: ['ex-0001'],
      activityIds: ['a-0001', 'a-0002'],
    }],
    forms: [{
      id: formId,
      representation: { lang: 'en', value: 'A' },
      formGuidance: 'Marker label.',
      grammar: 'Fixture token.',
      usage: 'Technical illustration only.',
      resourceIds: ['r-0001', 'r-0002'],
    }],
    priorCoreCount: 0,
    cumulativeCoreCount: 1,
    priorExpressionCount: 0,
    cumulativeExpressionCount: 0,
  });
  module.examples[0].itemIds = [id];
  for (const activity of module.activities) activity.questions[0].itemIds = [id];
  module.coverage = [{
    itemId: id,
    demonstration: ['ex-0001'],
    comprehension: ['q-0001'],
    production: ['q-0002'],
  }];
  module.blocks.push({
    ...module.blocks[0],
    id: 'b-0009',
    type: 'inventoryTable',
    subject: 'inventory',
    itemIds: [id],
    title: 'Fixture vocabulary',
    data: { collection: 'words' },
  });
  module.sections = [
    ['newInventory', ['b-0009']],
    ['concepts', ['b-0001', 'b-0002', 'b-0003']],
    ['explanation', ['b-0004', 'b-0006']],
    ['examples', ['b-0005']],
    ['practice', ['b-0007', 'b-0008']],
  ].map(([role, blockIds], index) => ({
    id: `sec-000${index + 1}`, role, title: `Fixture ${role}`, blockIds,
  }));
  const files = new Map();
  module.resources = [1, 2].map((number) => {
    const path = `media/fixture-${number}.wav`;
    files.set(path, fixtureWave(127 + number));
    return {
      id: `r-000${number}`,
      type: 'pronunciation',
      delivery: 'companion',
      format: 'audio/wav',
      path,
      language: 'nb',
      purpose: 'Exercise media references with a small generated WAV.',
      caption: `Technical WAV ${number}`,
      accessibility: 'No linguistic content.',
      attribution: 'Generated test fixture.',
      availability: 'available',
    };
  });
  return { module, files };
}

export async function writeFixtureArchive(path, module, files) {
  const zip = new yazl.ZipFile();
  const moduleName = `${module.meta.moduleId}.json`;
  zip.addBuffer(Buffer.from(JSON.stringify(module)), moduleName);
  for (const [name, bytes] of files) {
    if (name.endsWith('.json')) continue;
    zip.addBuffer(bytes, name);
  }
  await mkdir(dirname(path), { recursive: true });
  const completed = pipeline(zip.outputStream, createWriteStream(path));
  zip.end();
  await completed;
}

export async function writeExtractedFixture(parent, module, files) {
  const root = join(parent, module.meta.moduleId);
  for (const [name, bytes] of files) {
    if (name.endsWith('.json')) continue;
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  await writeFile(join(root, `${module.meta.moduleId}.json`), JSON.stringify(module));
}

export function registerFixture(module, files = new Map()) {
  implementation.validate(module);
  const { moduleId: id, revision } = module.meta;
  const hash = moduleHash(canonicalJson(module), files);
  return { id, revision, hash, implementation };
}

// Legacy source lifecycle tests exercise all their synthetic marker packages.
// Real lesson tests always use the version-controlled registry.
export async function publish(options) {
  if (!options.fixtureRegistry || options.registrations) return buildContent(options);
  const registrations = [];
  for (const source of await discoverPackages(options.lessonsRoot)) {
    const { moduleBytes, files } = await loadPackage(source);
    registrations.push(registerFixture(JSON.parse(moduleBytes), files));
  }
  return buildContent({ ...options, registrations });
}

export async function currentCatalogue(options) {
  return JSON.parse(await readFile(join(options.output, 'catalogue.json'), 'utf8'));
}

export function courseModules(catalogue, languageId) {
  const language = catalogue.languages.find(({ id }) => id === languageId);
  return language?.levels.flatMap((level) => [
    ...(level.modules ?? []),
    ...level.units.flatMap((unit) => unit.modules),
  ]) ?? [];
}

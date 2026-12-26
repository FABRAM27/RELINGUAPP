import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  additionalLanguageFixture,
  assessmentFixture,
  authenticSHA256,
  courseModules,
  currentCatalogue,
  initialId,
  nextLessonFixture,
  originalLessonPresent,
  publish,
  readInitialPackage,
  revisedLessonFixture,
  secondId,
  technicalLesson,
  temporaryPublication,
  writeExtractedFixture,
  writeFixtureArchive,
} from './support/content-fixtures.js';

const originalPresent = await originalLessonPresent();

function moduleEntry(catalogue, id) {
  const language = id.slice(0, id.indexOf('-'));
  const entries = courseModules(catalogue, language).filter((entry) => entry.id === id);
  assert.equal(entries.length, 1, `Expected one catalogue entry for ${id}`);
  return entries[0];
}

test('the original authentic package publishes through the registered implementation', {
  skip: !originalPresent && 'The original lesson revision is absent from the checkout.',
}, async (t) => {
  const options = await temporaryPublication(t, { authentic: true });
  const file = join(options.lessonsRoot, 'nb', `${initialId}.zip`);
  const original = await readFile(file);
  assert.equal(createHash('sha256').update(original).digest('hex'), authenticSHA256);
  await publish(options);

  const catalogue = await currentCatalogue(options);
  const language = catalogue.languages.find(({ id }) => id === 'nb');
  assert.equal(language.levels[0].id, 'PRE_A1');
  assert.equal(language.levels[0].units[0].id, 'PRE_A1_U01');
  const entry = moduleEntry(catalogue, initialId);
  assert.equal(entry.title, 'Entering an interaction');
  assert.equal(entry.revision, 1);
  assert.equal(entry.wordCount, 60);
  assert.equal(entry.expressionCount, 5);

  const module = JSON.parse(await readFile(join(options.output, entry.modulePath), 'utf8'));
  assert.deepEqual(module.sections.map(({ role }) => role),
    ['newInventory', 'concepts', 'explanation', 'examples', 'practice']);
  const source = await readInitialPackage();
  const resources = module.resources.filter(({ delivery }) => delivery === 'companion');
  assert.equal(resources.length, 98);
  for (const resource of resources) {
    const bytes = await readFile(join(options.output, entry.assetBase, resource.path));
    assert.deepEqual(bytes, source.files.get(resource.path), resource.path);
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  }
  assert.deepEqual(await readFile(file), original);

  await publish(options);
  assert.deepEqual(await currentCatalogue(options), catalogue);
});

test('discovery orders distinct levels and includes standalone assessments', async (t) => {
  const options = await temporaryPublication(t);
  const nb = join(options.lessonsRoot, 'nb');
  const ignored = join(options.lessonsRoot, 'fixtures');
  await mkdir(ignored);
  await writeFile(join(ignored, 'excluded-fixture.zip'), '\r\n');
  await writeFile(join(nb, 'unfinished.tmp.zip'), '\r\n');

  const checkpoint = await assessmentFixture({
    level: 'PRE_A1',
    unitId: 'PRE_A1_U01',
    moduleType: 'unitCheckpoint',
    prerequisites: ['PRE_A1_U01_L01'],
  });
  const exit = await assessmentFixture({
    level: 'A1',
    moduleType: 'levelExit',
    prerequisites: [checkpoint.meta.universalModuleId],
  });
  for (const fixture of [exit, checkpoint]) {
    await writeFile(join(nb, `${fixture.meta.moduleId}.json`), JSON.stringify(fixture));
  }
  await publish(options);

  const { languages } = await currentCatalogue(options);
  assert.equal(languages.length, 1);
  const levels = languages[0].levels;
  assert.deepEqual(levels.map(({ id }) => id), ['PRE_A1', 'A1']);
  const firstUnit = levels[0].units[0];
  assert.deepEqual(firstUnit.modules.map(({ type, wordCount }) => [type, wordCount]),
    [['lesson', 1], ['unitCheckpoint', 0]]);
  assert.equal(levels[1].units.length, 0);
  assert.deepEqual(levels[1].modules.map(({ type }) => type), ['levelExit']);

  await rm(nb, { recursive: true });
  await publish(options);
  assert.deepEqual((await currentCatalogue(options)).languages, []);
});

test('isolated additions, replacements, conflicts, and removals preserve publication integrity', async (t) => {
  const options = await temporaryPublication(t);
  const { module: original, files } = await technicalLesson();
  const nb = join(options.lessonsRoot, 'nb');
  const firstFile = join(nb, `${initialId}.zip`);
  const secondFile = join(nb, `${secondId}.zip`);
  await publish({ ...options, accept: true });
  const first = moduleEntry(await currentCatalogue(options), initialId);

  await t.test('adding a second ZIP preserves order and prerequisite metadata', async () => {
    await writeFixtureArchive(secondFile, nextLessonFixture(original), files);
    await publish(options);
    const catalogue = await currentCatalogue(options);
    const modules = courseModules(catalogue, 'nb');
    assert.deepEqual(modules.map(({ id }) => id), [initialId, secondId]);
    const second = moduleEntry(catalogue, secondId);
    assert.equal(second.position, 2);
    assert.deepEqual(second.prerequisites, ['PRE_A1_U01_L01']);
    assert.equal(second.wordCount, 1);
    assert.equal(second.expressionCount, 0);
  });

  await t.test('an added language directory becomes a separate course', async () => {
    const module = additionalLanguageFixture(original);
    await writeExtractedFixture(join(options.lessonsRoot, 'en'), module, files);
    await publish(options);
    const catalogue = await currentCatalogue(options);
    assert.deepEqual(catalogue.languages.map(({ id }) => id).sort(), ['en', 'nb']);
    assert.equal(moduleEntry(catalogue, module.meta.moduleId).title, module.meta.originalTitle);
  });

  await t.test('a duplicate conflict and corrupt edit preserve the accepted catalogue', async () => {
    const accepted = await currentCatalogue(options);
    const duplicate = nextLessonFixture(original);
    duplicate.meta.originalTitle = 'Technical fixture · Conflicting duplicate';
    await writeExtractedFixture(nb, duplicate, files);
    await assert.rejects(() => publish(options), /duplicat|conflict/i);
    assert.deepEqual(await currentCatalogue(options), accepted);
    await rm(join(nb, secondId), { recursive: true });

    await writeFile(secondFile, '\r\n');
    await assert.rejects(() => publish(options), /zip|archiv/i);
    assert.deepEqual(await currentCatalogue(options), accepted);
    await writeFixtureArchive(secondFile, nextLessonFixture(original), files);
  });

  const revision = revisedLessonFixture(original, files);
  let revisedCatalogue;
  await t.test('revision 2 retains the ID and replaces obsolete media', async () => {
    await writeFixtureArchive(firstFile, revision.module, revision.files);
    await publish({ ...options, accept: true });
    revisedCatalogue = await currentCatalogue(options);
    const updated = moduleEntry(revisedCatalogue, initialId);
    assert.equal(updated.id, first.id);
    assert.equal(updated.revision, 2);
    assert.equal(updated.title, revision.module.meta.originalTitle);
    assert.notEqual(updated.hash, first.hash);
    const generated = JSON.parse(await readFile(join(options.output, updated.modulePath), 'utf8'));
    assert.equal(generated.resources[0].path, revision.updatedPath);
    assert.deepEqual(await readFile(join(options.output, updated.assetBase, revision.updatedPath)),
      revision.files.get(revision.updatedPath));
    await assert.rejects(readFile(join(options.output, first.assetBase, revision.oldPath)), { code: 'ENOENT' });
  });

  await t.test('same-revision edits and downgrades fail against persisted state', async () => {
    const changed = structuredClone(revision.module);
    changed.meta.originalTitle = 'Technical fixture · Same revision conflict';
    await writeFixtureArchive(firstFile, changed, revision.files);
    await assert.rejects(() => publish(options), /conflict|revision/i);
    assert.deepEqual(await currentCatalogue(options), revisedCatalogue);

    await writeFixtureArchive(firstFile, original, files);
    await assert.rejects(() => publish({
      ...options,
      output: join(options.root, 'fresh/content'),
    }), /downgrade|revision/i);
    assert.deepEqual(await currentCatalogue(options), revisedCatalogue);
  });

  await t.test('equivalent extracted representation preserves identity and output', async () => {
    await rm(firstFile);
    await writeExtractedFixture(nb, revision.module, revision.files);
    await publish(options);
    assert.deepEqual(await currentCatalogue(options), revisedCatalogue);
  });

  await t.test('removed modules and their generated assets disappear', async () => {
    const oldSecond = moduleEntry(revisedCatalogue, secondId);
    await rm(secondFile);
    await publish(options);
    const catalogue = await currentCatalogue(options);
    assert.deepEqual(courseModules(catalogue, 'nb').map(({ id }) => id), [initialId]);
    await assert.rejects(readFile(join(options.output, oldSecond.modulePath)), { code: 'ENOENT' });
  });
});

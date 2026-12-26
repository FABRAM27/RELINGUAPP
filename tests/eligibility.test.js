import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { buildContent, catalogueModules, verifyContent } from '../scripts/content/index.js';
import {
  additionalLanguageFixture, currentCatalogue, initialId, nextLessonFixture, registerFixture,
  repository, revisedLessonFixture, secondId, technicalLesson, temporaryPublication,
  writeExtractedFixture, writeFixtureArchive,
} from './support/content-fixtures.js';

test('the pilot validates all source packages but releases only the authored edition', async t => {
  const { root, output, schemaRoot } = await temporaryPublication(t);
  const sources = [];
  const catalogue = await buildContent({
    root, output, schemaRoot, lessonsRoot: join(repository, 'lessons'),
    onSource: source => sources.push(source),
  });
  const status = new Map(sources.map(({ id, registered }) => [id, registered]));
  assert.equal(status.get(initialId), true);
  assert.equal(status.get(secondId), false);
  assert.equal(status.get('nb-PRE_A1_U01_L03'), false);
  assert.deepEqual(catalogueModules(catalogue).map(entry => entry.id), [initialId]);
  const release = join(output, 'releases', catalogue.releaseId);
  assert.deepEqual(await readdir(release), [initialId]);
  const active = join(release, initialId);
  assert.deepEqual((await readdir(active)).sort(), ['media', `${initialId}.json`]);
  assert.equal((await readdir(join(active, 'media'))).length, 98);
  await verifyContent(output);
});

test('source-only fixtures stay pending until individually registered', async t => {
  const options = await temporaryPublication(t);
  const { module, files } = await technicalLesson();
  const second = nextLessonFixture(module);
  const firstPin = registerFixture(module, files);
  const secondPin = registerFixture(second, files);
  const publish = registrations => buildContent({ ...options, registrations });
  const initial = await publish([firstPin]);
  const archive = join(options.lessonsRoot, 'nb', `${secondId}.zip`);
  await writeFixtureArchive(archive, second, files);
  const pending = additionalLanguageFixture(module);
  await writeExtractedFixture(join(options.lessonsRoot, 'en'), pending, files);

  assert.deepEqual(await publish([firstPin]), initial);
  const ledger = JSON.parse(await readFile(join(options.root, '.relinguapp/accepted.json')));
  assert.equal(ledger.modules[secondId].hash, secondPin.hash, 'ledger history is independent of eligibility');
  assert.deepEqual((await publish([])).languages, [], 'no empty language or unit when all sources are pending');
  await publish([firstPin]);
  await writeFile(archive, 'invalid');
  await assert.rejects(publish([firstPin]), /invalid ZIP archive/, 'pending packages still undergo validation');
  assert.deepEqual(await currentCatalogue(options), initial);
  await writeFixtureArchive(archive, second, files);

  const missingCoverage = {
    ...secondPin.implementation,
    validate() { throw new Error('Incomplete coverage'); },
  };
  for (const [registrations, expected] of [
    [[secondPin], /prerequisite .* is not materialized/],
    [[firstPin, firstPin], /Duplicate implementation/],
    [[firstPin, { ...secondPin, implementation: {} }], /missing validate/],
    [[firstPin, { ...secondPin, implementation: { validate() {} } }], /missing renderReading/],
    [[firstPin, { ...secondPin, implementation: missingCoverage }], /Incomplete coverage/],
    [[firstPin, { ...secondPin, hash: 'a'.repeat(64) }], /fingerprint/],
    [[firstPin, { ...secondPin, revision: 2 }], /source revision/],
    [[firstPin, { ...secondPin, id: 'unavailable' }], /missing source/],
  ]) {
    await assert.rejects(publish(registrations), expected);
    assert.deepEqual(await currentCatalogue(options), initial);
  }
  const next = await publish([firstPin, secondPin]);
  assert.deepEqual(catalogueModules(next).map(({ id }) => id), [initialId, secondId]);
  assert.equal(catalogueModules(next)[0].hash, firstPin.hash);
  assert.deepEqual(next.languages.map(({ id }) => id), ['nb']);
  await verifyContent(options.output, [firstPin, secondPin]);
  await assert.rejects(verifyContent(options.output, [firstPin]), /no registered lesson/);
});

test('a candidate revision or different recording cannot displace a pinned edition', async t => {
  const options = await temporaryPublication(t);
  const { module, files } = await technicalLesson();
  const registrations = [registerFixture(module, files)];
  const active = await buildContent({ ...options, registrations });
  const [entry] = catalogueModules(active);
  const archive = join(options.lessonsRoot, 'nb', `${initialId}.zip`);
  const revision = revisedLessonFixture(module, files);
  await writeFixtureArchive(archive, revision.module, revision.files);
  await assert.rejects(buildContent({ ...options, registrations }), /source revision 2/);
  assert.deepEqual(await verifyContent(options.output, registrations), active);
  assert.deepEqual(await readFile(join(options.output, entry.assetBase, revision.oldPath)), files.get(revision.oldPath));

  // A fresh checkout has no cache or accepted ledger to catch a media swap.
  const fresh = await temporaryPublication(t);
  const swapped = new Map(files);
  swapped.set(revision.oldPath, files.get(module.resources[1].path));
  await writeFixtureArchive(join(fresh.lessonsRoot, 'nb', `${initialId}.zip`), module, swapped);
  await assert.rejects(buildContent({ ...fresh, registrations }), /fingerprint/);
  await assert.rejects(currentCatalogue(fresh), { code: 'ENOENT' });
});

test('verification rejects unlisted media and obsolete releases before static activation', async t => {
  const options = await temporaryPublication(t);
  const { module, files } = await technicalLesson();
  const registrations = [registerFixture(module, files)];
  const catalogue = await buildContent({ ...options, registrations });
  const [entry] = catalogueModules(catalogue);
  const unlisted = join(options.output, entry.assetBase, 'media/obsolete.wav');
  await writeFile(unlisted, files.get(module.resources[0].path));
  await assert.rejects(verifyContent(options.output, registrations), /Unexpected file/);
  await assert.rejects(buildContent({ ...options, registrations }), /Unexpected file/);
  await rm(unlisted);
  await mkdir(join(options.output, 'releases', 'a'.repeat(64), secondId), { recursive: true });
  await assert.rejects(verifyContent(options.output, registrations), /Unexpected file/);
});

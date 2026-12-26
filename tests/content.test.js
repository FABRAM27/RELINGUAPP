import assert from 'node:assert/strict';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import test from 'node:test';
import yazl from 'yazl';
import { readModuleJson } from '../scripts/content/encoding.js';
import { buildContent, verifyContent } from '../scripts/content/index.js';
import { discoverPackages, loadPackage } from '../scripts/content/source.js';
import {
  initialId, registerFixture, technicalLesson, temporaryPublication, writeFixtureArchive,
} from './support/content-fixtures.js';

test('strict educational JSON rejects ambiguous, malformed and lossy input', () => {
  const invalid = [
    ['{"nested":{"same":0,"\\u0073ame":1}}', /Duplicate JSON member "same"/],
    ['{"x":1,}', /Invalid JSON/],
    ['{"x":/* hidden */1}', /Invalid JSON/],
    ['{"x":1}{}', /Invalid JSON/],
    ['\ufeff{}', /byte-order mark/],
    ['{"x":"\\ud800"}', /Unpaired Unicode surrogate/],
    ['{"x":1e400}', /Non-finite number/],
  ];
  for (const [text, reason] of invalid) assert.throws(() => readModuleJson(Buffer.from(text)), reason);
  assert.throws(() => readModuleJson(Buffer.from([0xc0, 0xaf])), /encoded data was not valid/i);
  assert.deepEqual(readModuleJson(Buffer.from('{"x":"\\uD83D\\uDE00"}')), { x: '😀' });
});

test('discovery skips hidden files, temporary copies and separate technical fixture directories', async t => {
  const options = await temporaryPublication(t);
  const norwegian = join(options.lessonsRoot, 'nb');
  const ignored = join(options.lessonsRoot, 'fixtures', 'nb');
  await mkdir(ignored, { recursive: true });
  await Promise.all([
    writeFile(join(ignored, `${initialId}.zip`), ''),
    writeFile(join(norwegian, `.${initialId}.zip`), ''),
    writeFile(join(norwegian, `${initialId}-archive.zip`), ''),
    writeFile(join(norwegian, `${initialId}.zip.part`), ''),
    writeFile(join(norwegian, 'README.md'), ''),
  ]);
  assert.deepEqual((await discoverPackages(options.lessonsRoot)).map(item => item.stem), [initialId]);
});

async function temporaryArchive(t, entries) {
  const { root } = await temporaryPublication(t);
  const path = join(root, 'technical-fixture.zip');
  const zip = new yazl.ZipFile();
  for (const [name, content, options] of entries) zip.addBuffer(Buffer.from(content), name, options);
  const complete = pipeline(zip.outputStream, createWriteStream(path));
  zip.end();
  await complete;
  return { path, kind: 'zip', language: 'nb', stem: initialId };
}

test('ZIP loader rejects case, duplicate, type and size violations with scoped diagnostics', async t => {
  const standard = [`${initialId}.json`, '{}'];
  await t.test('case mismatch', async t => {
    const archive = await temporaryArchive(t, [standard, ['Media/first.wav', 'x'], ['media/second.wav', 'y']]);
    await assert.rejects(loadPackage(archive), /case or path type collision/);
  });
  await t.test('duplicate members', async t => {
    const archive = await temporaryArchive(t, [standard, standard]);
    await assert.rejects(loadPackage(archive), /duplicate package entry/);
  });
  await t.test('unsupported file', async t => {
    const archive = await temporaryArchive(t, [standard, ['guide.html', '<p>Guide</p>']]);
    await assert.rejects(loadPackage(archive), /unsupported package file type/);
  });
  await t.test('extraction limits', async t => {
    const archive = await temporaryArchive(t, [standard, ['media/one.wav', 'x'.repeat(512)]]);
    await assert.rejects(loadPackage(archive, { maxTotalBytes: 128 }), /decompressed limit/);
    await assert.rejects(loadPackage(archive, { maxEntries: 1 }), /exceeds 1 entries/);
  });
  await t.test('ambiguous authoritative JSON', async t => {
    const archive = await temporaryArchive(t, [standard, ['unexpected.json', '{}']]);
    await assert.rejects(loadPackage(archive), /exactly one root module JSON/);
  });
  await t.test('unsafe path', async t => {
    const archive = await temporaryArchive(t, [standard, ['ab/test.wav', 'x']]);
    const bytes = await readFile(archive.path);
    const filename = Buffer.from('ab/test.wav');
    for (let offset = bytes.indexOf(filename); offset !== -1; offset = bytes.indexOf(filename, offset + filename.length)) {
      bytes.write('..', offset);
    }
    await writeFile(archive.path, bytes);
    await assert.rejects(loadPackage(archive), /invalid relative path|unsafe package path/i);
  });
});

test('validation rejects modules with invalid status, metadata, references and companions', async t => {
  const original = await technicalLesson();
  const scenarios = [
    ['unsupported schema', m => { m.meta.schemaVersion = '2.0.0'; }, /Unsupported meta.schemaVersion/],
    ['missing fields', m => { delete m.meta.originalTitle; }, /originalTitle/],
    ['invalid identifiers', m => { m.blocks[0].id = 'block one'; }, /blocks\/0\/id/],
    ['language mismatch', m => { m.meta.languageTag = 'de'; }, /source directory tag/],
    ['invalid release', m => {
      m.meta.status = 'unvalidated';
      m.limitations.push('Technical fixture status');
    }, /official publication requires complete/],
    ['invalid block reference', m => { m.sections[0].blockIds[0] = 'b-99999'; }, /unresolved reference "b-99999"/],
    ['invalid question ownership', m => {
      const target = m.activities.flatMap(a => a.questions).find(q => q.solution.kind === 'one');
      target.solution.keys = ['c-99999'];
    }, /different or unknown question/],
    ['invalid counts', m => { m.inventory.cumulativeCoreCount += 1; }, /cumulativeCoreCount/],
    ['missing companion', (m, files) => { files.delete(m.resources[0].path); }, /missing its exact companion path/],
    ['unknown resource', m => { m.blocks.find(b => b.type === 'media').data.resourceIds = ['r-99999']; }, /unresolved reference "r-99999"/],
    ['required external resource without local equivalent', m => {
      const resource = m.resources[0];
      delete resource.path;
      Object.assign(resource, {
        delivery: 'external', url: 'https://example.com/technical-fixture.wav',
        checkedOn: '2026-12-05', availability: 'verifiedExternal',
      });
      m.blocks.find(b => b.type === 'media').required = true;
    }, /requires|needs a usable self-contained fallback/],
    ['corrupted companion', (m, files) => { files.set(m.resources[0].path, Buffer.from('invalid WAV')); }, /unreadable/],
    ['unsupported component version', m => { m.blocks[0].componentVersion = '2.0.0'; }, /componentVersion/],
  ];

  for (const [description, change, reason] of scenarios) {
    await t.test(description, async t => {
      const options = await temporaryPublication(t);
      const module = structuredClone(original.module);
      const files = new Map(original.files);
      change(module, files);
      const path = join(options.lessonsRoot, 'nb', `${initialId}.zip`);
      await rm(path);
      await writeFixtureArchive(path, module, files);
      await assert.rejects(buildContent({ ...options, publish: false }), reason);
    });
  }
});

test('verification detects generated catalogue metadata inconsistent with normalized content', async t => {
  const options = await temporaryPublication(t);
  const { module, files } = await technicalLesson();
  const registrations = [registerFixture(module, files)];
  const catalogue = await buildContent({ ...options, registrations });
  await verifyContent(options.output, registrations);
  const entry = catalogue.languages[0].levels[0].units[0].modules[0];
  entry.wordCount += 1;
  await writeFile(join(options.output, 'catalogue.json'), JSON.stringify(catalogue));
  await assert.rejects(verifyContent(options.output, registrations), /metadata or hierarchy differs/);
});

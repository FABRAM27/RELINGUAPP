import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'vite';
import {
  appendixB1,
  initialId,
  nextLessonFixture,
  originalLessonPresent,
  publish,
  readInitialPackage,
  repository,
  revisedLessonFixture,
  secondId,
  technicalLesson,
  temporaryPublication,
  writeFixtureArchive,
} from './support/content-fixtures.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const lessonRoute = (moduleId) => `#/courses/nb/modules/${moduleId}`;
const originalPresent = await originalLessonPresent();
const sectionTitles = [
  'New words and expressions',
  'Concepts to learn',
  'How the encounter works',
  'Examples in context',
  'Guided practice, completion check, and review',
];

async function browserSetup(t, options) {
  const server = await createServer({
    root: repository,
    configFile: false,
    cacheDir: join(options.root, 'vite-cache'),
    publicDir: dirname(options.output),
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const { port } = server.httpServer.address();

  const installedChromium = '/usr/bin/chromium';
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    || (!existsSync(chromium.executablePath()) && existsSync(installedChromium) ? installedChromium : undefined);
  const browser = await chromium.launch({
    executablePath,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  t.after(() => browser.close());
  return { browser, url: `http://127.0.0.1:${port}/` };
}

async function visible(locator) {
  await locator.waitFor({ state: 'visible', timeout: 10_000 });
}

async function capture(page, name) {
  const path = process.env.RELINGUAPP_SCREENSHOTS;
  if (!path) return;
  await mkdir(path, { recursive: true });
  await page.screenshot({ path: join(path, `${name}.png`) });
}

function button(page, name) {
  return page.getByRole('button', { name, exact: true });
}

function heading(page, name, level) {
  return page.getByRole('heading', { name, level, exact: true });
}

async function selectSection(page, title) {
  const nav = page.getByRole('navigation', { name: 'Lesson sections', exact: true });
  await nav.getByText(title, { exact: true }).click();
  await visible(heading(page, title, 2));
}

test('the original authentic lesson works in desktop and mobile Chromium', {
  timeout: 90_000,
  skip: !originalPresent && 'The original lesson revision is absent from the checkout.',
}, async (t) => {
  const options = await temporaryPublication(t, { authentic: true });
  await publish(options);
  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const requestedWav = [];
  const requestedJSON = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.location().url}: ${message.text()}`);
  });
  page.on('request', (request) => {
    if (request.url().endsWith('.wav')) requestedWav.push(request.url());
    if (request.url().endsWith('.json')) requestedJSON.push(request.url());
  });

  await page.goto(url);
  await visible(heading(page, 'Language courses', 1));
  await capture(page, 'relinguapp-home-desktop');
  const openCourse = page.getByRole('link', { name: 'Open Norwegian course' });
  await openCourse.focus();
  await page.keyboard.press('Enter');
  await visible(heading(page, 'Norwegian', 1));
  const lessonLink = page.getByRole('link', { name: 'Entering an interaction', exact: true });
  for (const label of ['Pre-A1', 'First communicative actions']) {
    const summary = page.locator('summary').filter({ hasText: label }).first();
    if (await summary.isVisible() && !await summary.evaluate((node) => node.parentNode.open)) {
      await summary.click();
    }
  }
  await visible(lessonLink);
  await capture(page, 'relinguapp-course-desktop');
  await lessonLink.click();
  await visible(heading(page, 'Entering an interaction', 1));
  const nav = page.getByRole('navigation', { name: 'Lesson sections', exact: true });
  const navTitles = (await nav.getByRole('link').allTextContents()).slice(0, sectionTitles.length);
  assert.deepEqual(navTitles, sectionTitles);

  await visible(heading(page, sectionTitles[0], 2));
  const words = page.locator('#b-0002 table');
  const expressions = page.locator('#b-0003 table');
  await visible(words);
  await visible(expressions);
  assert.equal(await words.locator('tbody tr').count(), 60);
  assert.equal(await expressions.locator('tbody tr').count(), 5);
  await visible(page.locator('#b-0001 strong').first());
  assert.ok(requestedJSON.some((path) => path.endsWith('/catalogue.json')));
  assert.equal(requestedJSON.filter((path) => !path.endsWith('/catalogue.json')).length, 1);
  assert.deepEqual(requestedWav, [], 'recordings should load on demand');
  await capture(page, 'relinguapp-lesson-desktop');

  const audio = page.locator('audio').first();
  await visible(audio);
  assert.equal(await audio.getAttribute('preload'), 'none');
  const audioResponse = page.waitForResponse((response) => response.url().endsWith('.wav')
    && [200, 206].includes(response.status()));
  await audio.evaluate((player) => player.play());
  await audioResponse;
  await page.waitForFunction(() => {
    const player = document.querySelector('audio');
    return player && player.currentTime > 0 && player.duration > 0;
  });
  await audio.evaluate((player) => player.pause());

  await selectSection(page, sectionTitles[1]);
  await visible(heading(page, 'Reference and person', 3));
  await visible(heading(page, 'This word, that word', 3));
  await visible(page.locator('#sec-0002 table').first());
  await selectSection(page, sectionTitles[2]);
  await visible(heading(page, 'Enter and manage a short exchange', 3));
  await selectSection(page, sectionTitles[3]);
  await visible(heading(page, 'Identity, pointing, and answers', 3));
  await selectSection(page, sectionTitles[4]);
  const card = page.locator('#b-0040');
  await visible(card.getByText('I — The speaker referring to themself', { exact: true }));
  assert.equal(await card.getByText('jeg', { exact: true }).isVisible(), false);
  const reveal = button(card, 'Reveal answer');
  assert.equal(await reveal.isEnabled(), false);
  await card.getByRole('checkbox', { name: 'I attempted recall', exact: true }).check();
  await reveal.click();
  await visible(card.getByText('jeg', { exact: true }));
  await button(card, 'Try again').click();
  assert.equal(await card.getByText('jeg', { exact: true }).isVisible(), false);

  const choose = page.locator('fieldset').filter({ hasText: 'Who does jeg identify?' }).first();
  const feedback = 'The person who says jeg is identifying themself.';
  assert.equal(await choose.getByText(feedback, { exact: true }).isVisible(), false);
  await choose.getByRole('radio', { name: 'The speaker', exact: true }).check();
  await button(choose, 'Check answer').click();
  await visible(choose.getByText(feedback, { exact: true }));

  const fill = page.locator('fieldset').filter({ hasText: '___ er klar.' }).first();
  await fill.getByRole('textbox').fill('Jeg');
  await button(fill, 'Check answer').click();
  await visible(fill.getByText('Jeg identifies the speaker. Er is the present of å være.', { exact: true }));

  const manual = page.locator('fieldset').filter({ hasText: 'A new course partner arrives.' }).first();
  assert.equal(await manual.locator('.lesson-model').count(), 0);
  await manual.getByRole('textbox').fill('Hei!');
  await button(manual, 'Review model').click();
  await visible(manual.locator('.lesson-model').getByText('Hei!', { exact: true }));
  const rubric = manual.locator('.lesson-rubric').first();
  await visible(rubric.locator('summary'));
  await rubric.locator('summary').click();
  await visible(rubric.locator('li').first());

  const completion = page.locator('#b-0072');
  const submit = button(completion, 'Submit responses');
  await submit.click();
  await visible(completion.getByText('Complete each response before submitting.', { exact: true }));
  const { module } = await readInitialPackage();
  const questions = module.activities.find(({ id }) => id === 'a-0025').questions;
  for (const question of questions) {
    const correct = question.choices.find(({ id }) => id === question.solution.keys[0]);
    const card = completion.getByRole('group', { name: question.prompt.value, exact: true });
    await card.getByRole('radio', { name: correct.label.value, exact: true }).check();
  }
  assert.equal(await completion.locator('.lesson-model').count(), 0);
  await submit.click();
  await visible(completion.getByText('Score 10/10', { exact: true }));
  assert.equal(await completion.locator('.lesson-model').count(), questions.length);
  assert.equal(await submit.isEnabled(), false);
  await capture(page, 'relinguapp-practice-desktop');
  assert.deepEqual(errors, [], 'no unexpected console or page errors');

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  await mobile.goto(url + lessonRoute(initialId));
  await visible(heading(mobile, 'Entering an interaction', 1));
  await visible(heading(mobile, sectionTitles[0], 2));
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'the mobile page should fit its viewport');
  await capture(mobile, 'relinguapp-lesson-mobile');

  await page.goto(url + '#/unknown-route');
  await visible(heading(page, 'Page unavailable', 1));
  await page.goto(url + lessonRoute('nb-PRE_A1_U01_L99'));
  await visible(heading(page, 'Lesson unavailable', 1));

  await page.route('**/*.wav', (route) => route.abort('failed'));
  await page.goto(url + lessonRoute(initialId));
  await visible(heading(page, sectionTitles[0], 2));
  const failingAudio = page.locator('audio').first();
  await failingAudio.evaluate((player) => player.play().catch(() => {}));
  await visible(page.getByRole('status').filter({ hasText: 'Playback failed.' }).first());
});

test('Appendix B1 illustrates disclosure and safe Markdown', {
  timeout: 60_000,
}, async (t) => {
  const options = await temporaryPublication(t);
  await publish(options);
  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage();
  await page.goto(url);
  await visible(heading(page, 'Language courses', 1));

  const fixture = await appendixB1();
  const markdown = fixture.blocks[0].data.markdown;
  markdown.value += '\n\n[Unsafe link](javascript:alert(1)) <img id="unsafe-markup" src=x>';
  await page.evaluate(async (module) => {
    const { renderLesson } = await import('/src/render.js');
    document.body.replaceChildren(renderLesson(module, {
      assetBase: new URL('content/', location.href).href,
      sectionId: module.sections[0].id,
      onSectionChange: () => {},
    }));
  }, fixture);

  await visible(page.getByText('Marker fixture.', { exact: true }));
  assert.equal(await page.locator('#unsafe-markup').count(), 0);
  assert.equal(await page.locator('a[href^="javascript:"]').count(), 0);
  const disclosure = button(page, 'What is a marker?');
  const definition = page.getByText('Here a marker is a labeled position.', { exact: true });
  assert.equal(await definition.isVisible(), false);
  await disclosure.focus();
  await page.keyboard.press('Enter');
  await visible(definition);
  await page.keyboard.press('Enter');
  assert.equal(await definition.isVisible(), false);

  const anchoredQuestion = page.getByRole('group', { name: 'Which cell gives the start?' });
  await visible(anchoredQuestion);
  assert.equal(await anchoredQuestion.locator('.lesson-model').count(), 0);
  await anchoredQuestion.getByRole('radio', { name: 'A', exact: true }).check();
  await button(anchoredQuestion, 'Check answer').click();
  await visible(anchoredQuestion.getByText('A appears under Start.', { exact: true }));
});

test('another package and a revised module use the same navigation after a fresh build', {
  timeout: 60_000,
}, async (t) => {
  const options = await temporaryPublication(t);
  await publish(options);
  const { module, files } = await technicalLesson();
  const second = nextLessonFixture(module);
  const revised = revisedLessonFixture(module, files);
  const nb = join(options.lessonsRoot, 'nb');
  await writeFixtureArchive(join(nb, `${secondId}.zip`), second, files);
  await writeFixtureArchive(join(nb, `${initialId}.zip`), revised.module, revised.files);
  await publish(options);

  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage();
  await page.goto(url + lessonRoute(initialId));
  await visible(heading(page, revised.module.meta.originalTitle, 1));
  await visible(page.getByText(/Revision\s+2/i).first());
  const expectedAudio = page.locator('audio[src$="/fixture-replacement.wav"]');
  await visible(expectedAudio.first());

  await page.goto(url + '#/courses/nb');
  const secondLink = page.getByRole('link', { name: second.meta.originalTitle, exact: true });
  await visible(secondLink);
  await secondLink.click();
  await visible(heading(page, second.meta.originalTitle, 1));
  assert.ok(page.url().endsWith(lessonRoute(secondId)));
});

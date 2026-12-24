import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'vite';
import {
  appendixB1,
  assessmentFixture,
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
const courseRoute = '#/courses/nb';
const lessonRoute = (moduleId) => `#/courses/nb/modules/${moduleId}`;
const readingRoute = (moduleId, section) => `${lessonRoute(moduleId)}?section=${section}`;
const workRoute = (moduleId, section, work) => `${lessonRoute(moduleId)}?section=${section}&work=${work}`;
const originalPresent = await originalLessonPresent();
const sectionTitles = [
  'New words and expressions',
  'Concepts to learn',
  'How the encounter works',
  'Examples and dialogues',
  'Guided practice and review',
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

function namedDetails(scope, title) {
  return scope.getByText(title, { exact: true }).locator('xpath=ancestor-or-self::summary/..');
}

async function openDetails(details) {
  const summary = details.locator(':scope > summary');
  await visible(summary);
  if (!await details.evaluate((node) => node.open)) await summary.click();
}

async function openStudyBlock(page, section, block) {
  await openDetails(page.locator(`#${section} details#${block}`));
}

async function openCourseLesson(page, title) {
  const level = namedDetails(page, 'Pre-A1');
  await openDetails(level);
  const unit = namedDetails(level, 'First communicative actions');
  await openDetails(unit);
  const lesson = namedDetails(unit, title);
  await openDetails(lesson);
  return lesson;
}

async function visibleWork(page, title) {
  await visible(heading(page, title, 1));
  const work = page.locator('.lesson-work');
  await visible(work);
  return work;
}

async function workSignature(work) {
  return work.evaluate((root) => ({
    decks: root.querySelectorAll('.lesson-flashcards').length,
    activities: root.querySelectorAll('.lesson-activity').length,
    questions: Array.from(root.querySelectorAll('fieldset legend'), (legend) => legend.textContent),
    recordings: Array.from(root.querySelectorAll('audio'), (audio) => audio.getAttribute('src')),
    expanded: Array.from(root.querySelectorAll('fieldset')).every((question) =>
      question.getClientRects().length > 0),
  }));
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
  const outline = namedDetails(page, 'In this module');
  await openDetails(outline);
  const link = outline.getByRole('link', { name: title, exact: true });
  const path = await link.getAttribute('href');
  await link.click();
  await page.waitForURL((url) => url.hash === path);
}

async function assertFont(locator) {
  assert.ok(await locator.evaluate(async (node) => {
    const style = getComputedStyle(node);
    if (!style.fontFamily.startsWith('"Google Sans"')) return false;
    const faces = await document.fonts.load(`${style.fontWeight} ${style.fontSize} "Google Sans"`, 'Bokmål');
    return faces.some((face) => face.status === 'loaded');
  }), 'Google Sans must load for the current element');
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
  await assertFont(heading(page, 'Language courses', 1));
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
  const outline = namedDetails(page, 'In this module');
  assert.equal(await outline.evaluate((node) => node.open), false);
  assert.equal(await namedDetails(page, 'Learning objectives').evaluate((node) => node.open), false);
  await capture(page, 'relinguapp-lesson-desktop');
  await page.keyboard.press('Tab');
  const outlineSummary = outline.locator('summary').first();
  await outlineSummary.focus();
  assert.ok(await outlineSummary.evaluate((node) => {
    const style = getComputedStyle(node);
    return node.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
  }));
  await outlineSummary.press('Enter');
  const navTitles = await outline.locator('.lesson-menu-row-text > span:first-child').allTextContents();
  assert.deepEqual(navTitles.map((title) => title.trim()), sectionTitles.slice(0, 3));
  await selectSection(page, sectionTitles[0]);

  const words = page.locator('#b-0002 table');
  const expressions = page.locator('#b-0003 table');
  assert.equal(await words.isVisible(), false);
  assert.equal(await expressions.isVisible(), false);
  await openStudyBlock(page, 'sec-0001', 'b-0002');
  await visible(words);
  await assertFont(words.locator('td').first());
  await openStudyBlock(page, 'sec-0001', 'b-0003');
  await visible(expressions);
  assert.equal(await words.locator('tbody tr').count(), 60);
  assert.equal(await expressions.locator('tbody tr').count(), 5);
  await openStudyBlock(page, 'sec-0001', 'b-0001');
  await visible(page.locator('#b-0001 strong').first());
  assert.ok(requestedJSON.some((path) => path.endsWith('/catalogue.json')));
  assert.equal(requestedJSON.filter((path) => !path.endsWith('/catalogue.json')).length, 1);
  assert.deepEqual(requestedWav, [], 'recordings should load on demand');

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

  await page.goto(url + readingRoute(initialId, 'sec-0002'));
  await visible(heading(page, 'Concepts to learn', 1));
  const concepts = page.locator('#sec-0002');
  const reference = namedDetails(concepts, 'Reference and person');
  const diagram = namedDetails(concepts, 'This word, that word');
  await openDetails(reference);
  await openDetails(diagram);
  await reference.locator(':scope > summary').press('Space');
  assert.equal(await reference.evaluate((node) => node.open), false);
  assert.equal(await diagram.evaluate((node) => node.open), true);
  await openDetails(namedDetails(concepts, 'Lip and tongue positions for y, u and ø'));
  await visible(concepts.locator('table').first());
  await page.goto(url + readingRoute(initialId, 'sec-0003'));
  await openDetails(namedDetails(page.locator('#sec-0003'), 'Enter and manage a short exchange'));
  await page.goto(url + readingRoute(initialId, 'sec-0004'));
  await openDetails(namedDetails(page.locator('#sec-0004'), 'Identity, pointing, and answers'));

  await page.goto(url + workRoute(initialId, 'set-0001', 'practice'));
  await visibleWork(page, 'Practice');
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
  await assertFont(fill.getByRole('textbox'));
  await fill.getByRole('textbox').fill('Jeg');
  await button(fill, 'Check answer').click();
  await visible(fill.getByText('Jeg identifies the speaker. Er is the present of å være.', { exact: true }));

  await page.goto(url + workRoute(initialId, 'set-0004', 'practice'));
  await visibleWork(page, 'Practice');
  const manual = page.locator('fieldset').filter({ hasText: 'A new course partner arrives.' }).first();
  assert.equal(await manual.locator('.lesson-model').count(), 0);
  assert.equal(await manual.locator('audio[src$="/r-0264.wav"]').count(), 0);
  await manual.getByRole('textbox').fill('Hei!');
  await button(manual, 'Review model').click();
  await visible(manual.locator('.lesson-model').getByText('Hei!', { exact: true }));
  await visible(manual.locator('audio[src$="/r-0264.wav"]'));
  const rubric = manual.locator('.lesson-rubric').first();
  await openDetails(rubric);
  await visible(rubric.locator('li').first());

  await page.goto(url + readingRoute(initialId, 'set-0005'));
  const assessment = await visibleWork(page, 'Assessment');
  assert.equal(await assessment.getByRole('button', { name: 'Expand all', exact: true }).count(), 0);
  assert.equal(await assessment.locator('.lesson-model, .lesson-flashcard-answer').count(), 0);
  await visible(assessment.getByText('Submit the initial assessment to open the review and retry.'));
  const completion = page.locator('#b-0072');
  const submit = button(completion, 'Submit responses');
  await submit.click();
  await visible(completion.getByText('Complete each response before submitting.', { exact: true }));
  const { module } = await readInitialPackage();
  const questions = module.activities.find(({ id }) => id === 'a-0025').questions;
  const criterion = module.assessment.criteria.find(({ activityIds }) => activityIds.includes('a-0025'));
  assert.equal(await completion.getByText(criterion.description, { exact: true }).count(), 0);
  for (const question of questions) {
    const correct = question.choices.find(({ id }) => id === question.solution.keys[0]);
    const card = completion.getByRole('group', { name: question.prompt.value, exact: true });
    await card.getByRole('radio', { name: correct.label.value, exact: true }).check();
  }
  assert.equal(await completion.locator('.lesson-model').count(), 0);
  await submit.click();
  await visible(completion.getByText('Score 10/10', { exact: true }));
  await visible(completion.getByText(criterion.description, { exact: true }));
  assert.equal(await completion.locator('.lesson-model').count(), questions.length);
  assert.equal(await submit.isEnabled(), false);
  assert.equal(await page.locator('#b-0076 fieldset').count(), 0);
  assert.equal(await page.locator('#b-0077 fieldset').count(), 0);
  const encounter = page.locator('#b-0073');
  await encounter.getByRole('checkbox', { name: 'No observable evidence available' }).check();
  await button(encounter, 'Submit responses').click();
  assert.equal(await page.locator('#b-0076 fieldset').count(), 0);
  const written = page.locator('#b-0074');
  await written.getByRole('textbox').fill('Nora\nspørsmål\nJeg skriver.');
  await button(written, 'Submit responses').click();
  await visible(heading(assessment, 'Retry', 3));
  assert.equal(await assessment.locator('.lesson-activity').count(), 5);
  assert.equal(await assessment.locator('fieldset').count(), 23);
  assert.equal(await page.locator('#b-0076 .lesson-model, #b-0077 .lesson-model').count(), 0);
  await capture(page, 'relinguapp-assessment-desktop');
  assert.deepEqual(errors, [], 'no unexpected console or page errors');

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  await mobile.goto(url + lessonRoute(initialId));
  await visible(heading(mobile, 'Entering an interaction', 1));
  assert.equal(await mobile.locator('#b-0002 table').isVisible(), false);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'the mobile page should fit its viewport');
  await capture(mobile, 'relinguapp-lesson-mobile');

  await page.goto(url + '#/unknown-route');
  await visible(heading(page, 'Page unavailable', 1));
  await page.goto(url + lessonRoute('nb-PRE_A1_U01_L99'));
  await visible(heading(page, 'Lesson unavailable', 1));

  await page.route('**/*.wav', (route) => route.abort('failed'));
  await page.goto(url + readingRoute(initialId, 'sec-0001'));
  await page.reload();
  await visible(heading(page, 'New words and expressions', 1));
  await openStudyBlock(page, 'sec-0001', 'b-0002');
  const failingAudio = page.locator('audio').first();
  await visible(failingAudio);
  await failingAudio.evaluate((player) => player.play().catch(() => {}));
  await visible(page.getByRole('status').filter({ hasText: 'Playback failed.' }).first());
});

test('session, vocabulary, and practice routes share the authentic course records', {
  timeout: 90_000,
  skip: !originalPresent && 'The original lesson revision is absent from the checkout.',
}, async (t) => {
  const options = await temporaryPublication(t, { authentic: true });
  await publish(options);
  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const { module } = await readInitialPackage();
  const sampleSessions = [
    { vocabulary: 'words', work: 'practice', decks: 2, activities: 5, questions: 38 },
    { vocabulary: 'words', work: 'practice', decks: 2, activities: 4, questions: 44 },
    { vocabulary: 'words', work: 'practice', decks: 2, activities: 4, questions: 38 },
    { vocabulary: 'expressions', work: 'practice', decks: 1, activities: 11, questions: 53 },
    { work: 'assessment', decks: 0, activities: 5, questions: 23 },
  ];

  await page.goto(url + courseRoute);
  await visible(heading(page, 'Norwegian', 1));
  const vocabulary = page.getByRole('link', { name: 'Vocabulary', exact: true });
  const practice = page.getByRole('link', { name: 'Practice', exact: true });
  await visible(vocabulary);
  await visible(practice);
  await visible(heading(page, 'Curriculum', 2));
  assert.ok(await vocabulary.evaluate((link) => {
    const h1 = document.querySelector('main h1');
    const h2 = Array.from(document.querySelectorAll('main h2')).find((title) => title.textContent === 'Curriculum');
    return Boolean(h1.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING)
      && Boolean(link.compareDocumentPosition(h2) & Node.DOCUMENT_POSITION_FOLLOWING);
  }));
  await vocabulary.click();
  await visible(heading(page, 'Vocabulary', 1));
  const entry = await openCourseLesson(page, module.meta.originalTitle);
  const words = namedDetails(entry, 'Words');
  const expressions = namedDetails(entry, 'Expressions');
  await openDetails(words);
  await openDetails(expressions);
  await visible(words.locator('tbody tr').first());
  await visible(expressions.locator('tbody tr').first());
  const wordRows = await words.locator('tbody tr').allTextContents();
  const expressionRows = await expressions.locator('tbody tr').allTextContents();
  assert.equal(wordRows.length, 60);
  assert.equal(expressionRows.length, 5);
  const forms = new Map(module.inventory.forms.map((form) => [form.id, form]));
  const resources = new Map(module.resources.map((resource) => [resource.id, resource]));
  for (const [table, entries] of [[words, module.inventory.words], [expressions, module.inventory.expressions]]) {
    const expected = entries.flatMap((entry) => entry.realizations.map(({ formId }) => forms.get(formId)));
    assert.deepEqual(await table.locator('.lesson-form .lesson-target').allTextContents(),
      expected.map((form) => form.representation.value));
    const recordings = await table.locator('audio').evaluateAll((players, moduleId) =>
      players.map((player) => new URL(player.src).pathname.split(`/${moduleId}/`).at(-1)), initialId);
    assert.deepEqual(recordings, expected.flatMap((form) =>
      form.resourceIds.map((id) => resources.get(id).path)));
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(page, 'relinguapp-vocabulary-desktop');

  await page.goto(url + lessonRoute(initialId) + '?section=set-0001&block=b-0001');
  await visible(page.locator('#set-0001 details#set-0001-b-0001[open] strong').first());

  let fromSession;
  for (const [index, sample] of sampleSessions.entries()) {
    const session = module.studySets[index];
    const sessionBlocks = session.blockIds.map((id) => module.blocks.find((block) => block.id === id));
    const activities = sessionBlocks.flatMap(({ data }) => data.activityIds ?? []);
    const sourceQuestions = activities.reduce((count, id) => count
      + module.activities.find((activity) => activity.id === id).questions.length, 0);
    assert.equal(sessionBlocks.filter((block) => block.type === 'flashcards').length, sample.decks);
    assert.equal(activities.length, sample.activities);
    assert.equal(sourceQuestions, sample.questions);

    const sessionPath = `${lessonRoute(initialId)}?section=${session.id}`;
    await page.goto(url + sessionPath);
    if (sample.vocabulary) {
      const reading = page.locator(`#${session.id}`);
      await visible(reading);
      const wordsLink = reading.getByRole('link', { name: `View ${sample.vocabulary}`, exact: true });
      await visible(wordsLink);
      assert.equal(await reading.locator('.lesson-table').count(), 0);
      await wordsLink.scrollIntoViewIfNeeded();
      const readingPosition = await wordsLink.evaluate((link) => link.getBoundingClientRect().top);
      await wordsLink.click();
      const vocabularyId = sample.vocabulary === 'words' ? 'b-0002' : 'b-0003';
      const table = page.locator(`#${vocabularyId} table`);
      await visible(table);
      const originalRows = sample.vocabulary === 'words' ? wordRows : expressionRows;
      assert.deepEqual(await table.locator('tbody tr').allTextContents(), originalRows);
      await page.getByRole('link', { name: 'Back to session', exact: true }).first().click();
      await page.waitForURL((address) => address.hash === sessionPath);
      await visible(wordsLink);
      await page.waitForFunction(({ id, position }) => {
        const link = document.activeElement;
        return link?.matches('.inventory-link') && link.closest('.reading-content')?.id === id
          && Math.abs(link.getBoundingClientRect().top - position) < 3;
      }, { id: session.id, position: readingPosition });
      assert.equal(await page.locator('.lesson-work fieldset').count(), 0);
      const workLink = reading.getByRole('link', { name: 'Practice', exact: true });
      await visible(workLink);
      await workLink.click();
    }

    const work = await visibleWork(page, sample.work === 'assessment' ? 'Assessment' : 'Practice');
    const signature = await workSignature(work);
    assert.equal(signature.decks, sample.decks);
    assert.equal(signature.activities, sample.work === 'assessment' ? 3 : sample.activities);
    assert.equal(signature.questions.length, sample.work === 'assessment' ? 12 : sample.questions);
    assert.equal(signature.expanded, true);
    assert.equal(await work.locator('.lesson-model, .lesson-flashcard-answer').count(), 0);
    assert.equal(await page.locator('#b-0004 .lesson-prose').count(), 0);
    if (index === 0) {
      fromSession = signature;
      await page.goBack();
      await visible(page.locator(`#${session.id}`));
      await page.goForward();
      assert.deepEqual(await workSignature(await visibleWork(page, 'Practice')), fromSession);
    }
  }

  await page.goto(url + courseRoute + '/practice');
  await visible(heading(page, 'Practice', 1));
  const lesson = await openCourseLesson(page, module.meta.originalTitle);
  const assessmentSession = namedDetails(lesson, module.studySets[4].title);
  await openDetails(assessmentSession);
  await visible(assessmentSession.getByRole('link', { name: 'Assessment', exact: true }));
  const firstSession = namedDetails(lesson, module.studySets[0].title);
  await openDetails(firstSession);
  await firstSession.getByRole('link', { name: 'Practice', exact: true }).click();
  assert.deepEqual(await workSignature(await visibleWork(page, 'Practice')), fromSession);
  await page.getByRole('link', { name: 'Back to practice list', exact: true }).first().click();
  await visible(heading(page, 'Practice', 1));
  await visible(namedDetails(page, 'Pre-A1').locator('summary').first());

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  });
  await mobile.goto(url + lessonRoute(initialId) + '?section=set-0001');
  await visible(mobile.locator('#set-0001'));
  await mobile.locator('#set-0001 .inventory-link').click();
  const mobileTable = mobile.locator('#b-0002 .lesson-table-scroll');
  await visible(mobileTable);
  assert.ok(await mobileTable.evaluate((node) => node.scrollWidth <= node.clientWidth));
  await mobile.getByRole('link', { name: 'Back to session', exact: true }).first().click();
  await visible(mobile.locator('#set-0001 .inventory-link:focus'));
  await mobile.locator('#set-0001').getByRole('link', { name: 'Practice', exact: true }).click();
  assert.deepEqual(await workSignature(await visibleWork(mobile, 'Practice')), fromSession);
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await capture(mobile, 'relinguapp-practice-mobile');
  await mobile.goto(url + courseRoute + '/practice');
  await visible(heading(mobile, 'Practice', 1));
  const mobileLesson = await openCourseLesson(mobile, module.meta.originalTitle);
  const mobileSession = namedDetails(mobileLesson, module.studySets[0].title);
  await openDetails(mobileSession);
  await mobileSession.getByRole('link', { name: 'Practice', exact: true }).click();
  assert.deepEqual(await workSignature(await visibleWork(mobile, 'Practice')), fromSession);
});

for (const width of [360, 1440]) {
  test(`focused lesson navigation preserves reading and practice state at ${width}px`, {
    timeout: 90_000,
    skip: !originalPresent && 'The original lesson revision is absent from the checkout.',
  }, async (t) => {
    const options = await temporaryPublication(t, { authentic: true });
    await publish(options);
    const { browser, url } = await browserSetup(t, options);
    const mobile = width === 360;
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 800 : 960 },
      isMobile: mobile, hasTouch: mobile,
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(6_000);
    const device = mobile ? 'mobile' : 'desktop';
    const { module } = await readInitialPackage();
    const route = lessonRoute(initialId);
    const menu = page.locator('.lesson-menu');
    const back = (label) => page.getByRole('link', { name: label, exact: true }).first();

    async function focusedAt(locator, position) {
      const handle = await locator.elementHandle();
      assert.ok(handle, 'the original navigation link is still present');
      try {
        await page.waitForFunction(({ element, position }) => element === document.activeElement
          && Math.abs(element.getBoundingClientRect().top - position) <= 3, { element: handle, position });
      } catch (cause) {
        const actual = await locator.evaluate(element => ({
          top: element.getBoundingClientRect().top, focused: element === document.activeElement,
        }));
        throw new Error(`Expected focus at ${position} on "${await locator.innerText()}", got ${JSON.stringify(actual)}`,
          { cause });
      }
      await handle.dispose();
    }

    await page.goto(url + courseRoute);
    await visible(heading(page, 'Norwegian', 1));
    const courseLesson = page.getByRole('link', { name: module.meta.originalTitle, exact: true });
    await courseLesson.scrollIntoViewIfNeeded();
    const coursePosition = await courseLesson.evaluate((element) => element.getBoundingClientRect().top);
    await courseLesson.click();
    await visible(menu);
    await back('Norwegian').click();
    await focusedAt(courseLesson, coursePosition);
    assert.equal(await courseLesson.locator('xpath=ancestor::details[not(@open)]').count(), 0);
    await courseLesson.click();
    await visible(menu);

    const groupNames = ['Learning objectives', 'In this module', 'Study sessions'];
    const groups = menu.locator('.lesson-menu-sections > details');
    assert.equal(await groups.count(), 3);
    for (const [index, label] of groupNames.entries()) {
      const group = groups.nth(index);
      assert.equal(await group.locator('summary').first().innerText(), label);
      assert.equal(await group.evaluate((node) => node.open), false);
      await openDetails(group);
    }
    assert.equal(await menu.locator('.lesson-menu-sections > details[open]').count(), 3);
    assert.equal(await page.locator('.reading-topic, .lesson-block, .lesson-work, .reader-outline').count(), 0);
    assert.equal(await menu.locator('a[href*="?section=set-"]').count(), module.studySets.length + 1);
    assert.match(await menu.locator('.lesson-review').innerText(), /Includes the lesson completion check/);
    const foundational = groups.nth(1);
    assert.deepEqual(await foundational.locator('.lesson-menu-row-text > span:first-child').allTextContents(), sectionTitles.slice(0, 3));
    await groups.nth(0).locator('summary').press('Space');
    await groups.nth(2).locator('summary').press('Space');
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, `relinguapp-menu-${device}`);
    await openDetails(groups.nth(0));
    await openDetails(groups.nth(2));

    const conceptsLink = foundational.getByRole('link', { name: 'Concepts to learn', exact: true });
    await conceptsLink.scrollIntoViewIfNeeded();
    const menuPosition = await conceptsLink.evaluate((element) => element.getBoundingClientRect().top);
    await conceptsLink.click();
    await visible(heading(page, 'Concepts to learn', 1));
    assert.equal(await menu.count(), 0);
    const concepts = page.locator('#sec-0002');
    assert.equal(await concepts.locator('.reading-topic').count(), 11);
    assert.equal(await concepts.locator('summary').first().innerText(), 'Reference and person');
    assert.equal(await page.locator('#sec-0001, #sec-0003, #set-0001').count(), 0);
    const first = page.locator('#b-0004');
    const second = page.locator('#b-0005');
    await openDetails(first);
    await openDetails(second);
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, `relinguapp-reading-${device}`);
    const collapse = button(first, 'Collapse topic');
    assert.ok(await collapse.evaluate((element) => {
      const body = element.closest('details').querySelector('.lesson-block');
      return element.getBoundingClientRect().top >= body.getBoundingClientRect().bottom;
    }), 'the collapse control must sit below the lesson content');
    await collapse.click();
    assert.equal(await first.evaluate((element) => element.open), false);
    assert.equal(await second.evaluate((element) => element.open), true);
    await page.waitForFunction(() => {
      const heading = document.querySelector('#b-0004 > summary');
      const { top, bottom } = heading.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight && heading === document.activeElement;
    });
    await back('Lesson menu').click();
    await visible(menu);
    await focusedAt(conceptsLink, menuPosition);
    assert.equal(await groups.nth(1).evaluate((node) => node.open), true);
    assert.equal(await groups.nth(2).evaluate((node) => node.open), true);

    const examplesLink = menu.getByRole('link', { name: 'Examples and dialogues', exact: true });
    await examplesLink.click();
    const examples = page.locator('#sec-0004');
    await visible(examples);
    assert.equal(await examples.locator('.reading-topic').count(), 12);
    await button(examples, 'Expand all').click();
    await visible(examples.locator('.lesson-example').first());
    assert.equal(await examples.locator('.lesson-example').count(), 201);
    await page.goBack();
    await visible(menu);
    await page.goForward();
    await visible(examples);
    await back('Lesson menu').click();
    await visible(menu);

    const guided = menu.getByRole('link', { name: /^Guided practice and review/ });
    await guided.click();
    await visible(page.locator('#sec-0005'));
    assert.equal(await page.locator('#sec-0005').getByRole('link', { name: 'Practice', exact: true }).count(), 4);
    await visible(page.locator('#sec-0005').getByRole('link', { name: 'Assessment', exact: true }));
    assert.equal(await page.locator('.lesson-question').count(), 0);
    await back('Lesson menu').click();
    await visible(menu);

    const firstAction = menu.getByRole('link', { name: 'Start studying', exact: true });
    assert.equal(await firstAction.getAttribute('href'), readingRoute(initialId, module.studySets[0].id));
    const sessionId = module.studySets[1].id;
    const sessionLink = groups.nth(2).getByRole('link', { name: module.studySets[1].title, exact: true });
    await sessionLink.click();
    const reading = page.locator(`#${sessionId}`);
    await visible(reading);
    const adjacent = page.getByRole('navigation', { name: 'Lesson navigation' });
    assert.equal(await adjacent.getByRole('link', { name: /^Previous/ }).getAttribute('href'),
      readingRoute(initialId, module.studySets[0].id));
    assert.equal(await adjacent.getByRole('link', { name: /^Next/ }).getAttribute('href'),
      readingRoute(initialId, module.studySets[2].id));
    assert.deepEqual(await reading.locator('[data-block]').evaluateAll((nodes) => nodes.map((node) => node.dataset.block)),
      module.studySets[1].blockIds.slice(0, 13));
    const topic = reading.locator('#set-0002-b-0005');
    await openDetails(topic);
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, `relinguapp-session-${device}`);
    const inventory = reading.getByRole('link', { name: 'View words', exact: true });
    await inventory.scrollIntoViewIfNeeded();
    const readingPosition = await inventory.evaluate((element) => element.getBoundingClientRect().top);
    await inventory.click();
    await visible(page.locator('#b-0002 table'));
    await back('Back to session').click();
    await focusedAt(inventory, readingPosition);
    assert.equal(await topic.evaluate((node) => node.open), true);

    const practiceLink = reading.getByRole('link', { name: 'Practice', exact: true });
    await practiceLink.scrollIntoViewIfNeeded();
    const actionPosition = await practiceLink.evaluate((element) => element.getBoundingClientRect().top);
    await practiceLink.click();
    const work = await visibleWork(page, 'Practice');
    const signature = await workSignature(work);
    const deck = work.locator('.lesson-flashcards').first();
    await deck.getByRole('checkbox', { name: 'I attempted recall', exact: true }).check();
    await button(deck, 'Reveal answer').click();
    await visible(deck.locator('.lesson-flashcard-answer'));
    const draft = work.getByRole('textbox').first();
    await draft.fill('draft saved during this visit');
    const checked = work.locator('.lesson-question').filter({ hasText: 'After reading it, say' }).first();
    await checked.getByRole('textbox').fill('forstår');
    await button(checked, 'Check answer').click();
    await visible(checked.getByText('Forstår expresses comprehension, and the same present works with vi.'));
    await page.evaluate(() => window.scrollTo(0, 0));
    await capture(page, `relinguapp-work-${device}`);
    await back('Back to session').click();
    await focusedAt(practiceLink, actionPosition);
    await inventory.click();
    await visible(page.locator('#b-0002 table'));
    await back('Back to session').click();
    await visible(reading);

    await back('Lesson menu').click();
    await visible(menu);
    assert.equal(await groups.nth(2).evaluate((node) => node.open), true);
    await visible(menu.getByRole('link', { name: 'Continue session 2', exact: true }));
    await back('Norwegian').click();
    await visible(heading(page, 'Norwegian', 1));
    await page.getByRole('link', { name: 'Practice', exact: true }).click();
    const practiceLesson = await openCourseLesson(page, module.meta.originalTitle);
    const activityGroup = namedDetails(practiceLesson, module.studySets[1].title);
    await openDetails(activityGroup);
    const coursePractice = activityGroup.getByRole('link', { name: 'Practice', exact: true });
    await coursePractice.scrollIntoViewIfNeeded();
    const practicePosition = await coursePractice.evaluate((element) => element.getBoundingClientRect().top);
    await coursePractice.click();
    await visibleWork(page, 'Practice');
    assert.deepEqual(await workSignature(work), signature);
    assert.equal(await draft.inputValue(), 'draft saved during this visit');
    await visible(checked.getByText('Forstår expresses comprehension, and the same present works with vi.'));
    await visible(deck.locator('.lesson-flashcard-answer'));
    await back('Back to practice list').click();
    await focusedAt(coursePractice, practicePosition);
    assert.equal(await activityGroup.evaluate((node) => node.open), true);

    await page.goto(url + route);
    await visible(menu);
    const resume = menu.getByRole('link', { name: 'Continue session 2', exact: true });
    await resume.click();
    await visible(reading);
    await openDetails(topic);
    await topic.evaluate((node) => window.scrollTo(0, scrollY + node.getBoundingClientRect().top + 80));
    await page.goBack();
    await visible(menu);
    await page.reload();
    await visible(menu);
    await resume.click();
    await visible(reading);
    assert.equal(await topic.evaluate((node) => node.open), true);
    assert.ok(await topic.evaluate((node) => Math.abs(node.getBoundingClientRect().top + 80) <= 3),
      'resume restores the relative reading offset after reload');
    await page.addStyleTag({ content: 'html { font-size: 125% }' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'the reader should fit the viewport with enlarged text');
    await page.goto(url + readingRoute(initialId, 'sec-0002') + '&block=b-0004');
    await page.reload();
    await visible(page.locator('#b-0004[open] .lesson-prose'));
    await back('Lesson menu').click();
    await visible(menu);
    await visible(menu.getByRole('link', { name: 'Continue session 2', exact: true }));
  });
}

test('Appendix B1 illustrates disclosure, safe Markdown, and concealed model audio', {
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

  // An answer resource can be referenced both by a support block and by its question.
  const { module } = await technicalLesson();
  const audio = module.resources[0];
  fixture.resources[0] = audio;
  fixture.activities[0].questions[0].modelResourceIds = [audio.id];
  await page.evaluate(async (lesson) => {
    const { renderWork } = await import('/src/work.js');
    document.body.replaceChildren(renderWork(lesson, {
      kind: 'practice',
      activityIds: ['a-0001'],
      entries: [
        { blockId: 'b-0004', requires: [] },
        { blockId: 'b-0008', activityIds: ['a-0001'], requires: [] },
      ],
    }, { assetBase: new URL('content/', location.href).href }));
  }, fixture);
  await visible(anchoredQuestion);
  assert.equal(await page.locator('audio').count(), 0);
  await anchoredQuestion.getByRole('radio', { name: 'A', exact: true }).check();
  await button(anchoredQuestion, 'Check answer').click();
  await visible(anchoredQuestion.locator('audio'));
  assert.equal(await page.locator('audio').count(), 1);
});

test('another package and a revised module use the same navigation after a fresh build', {
  timeout: 60_000,
}, async (t) => {
  const options = await temporaryPublication(t);
  await publish(options);
  const { module, files } = await technicalLesson();
  const second = nextLessonFixture(module);
  second.inventory.reviewed.push({
    id: module.inventory.words[0].id,
    meaning: module.inventory.words[0].meaning,
    introducedIn: module.meta.universalModuleId,
    formIds: [second.inventory.forms[0].id],
  });
  const revised = revisedLessonFixture(module, files);
  const nb = join(options.lessonsRoot, 'nb');
  await writeFixtureArchive(join(nb, `${secondId}.zip`), second, files);
  await writeFixtureArchive(join(nb, `${initialId}.zip`), revised.module, revised.files);
  const checkpoint = await assessmentFixture({
    level: 'PRE_A1', unitId: 'PRE_A1_U01', moduleType: 'unitCheckpoint',
    prerequisites: [second.meta.universalModuleId],
  });
  const exit = await assessmentFixture({
    level: 'A1', moduleType: 'levelExit', prerequisites: [checkpoint.meta.universalModuleId],
  });
  for (const fixture of [checkpoint, exit]) {
    await writeFile(join(nb, `${fixture.meta.moduleId}.json`), JSON.stringify(fixture));
  }
  await publish(options);

  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage();
  await page.goto(url + lessonRoute(initialId));
  await visible(heading(page, revised.module.meta.originalTitle, 1));
  await openDetails(namedDetails(page, 'Lesson details'));
  const details = namedDetails(page, 'Lesson details');
  await visible(details.getByText('Revision', { exact: true }));
  await visible(details.getByText('2', { exact: true }).first());
  assert.equal(await namedDetails(page, 'Study sessions').count(), 0);
  await page.goto(url + readingRoute(initialId, 'sec-0001'));
  const expectedAudio = page.locator('audio[src$="/fixture-replacement.wav"]');
  await openStudyBlock(page, 'sec-0001', 'b-0009');
  await visible(expectedAudio.first());

  await page.goto(url + '#/courses/nb');
  const secondLink = page.getByRole('link', { name: second.meta.originalTitle, exact: true });
  await visible(secondLink);
  await secondLink.click();
  await visible(heading(page, second.meta.originalTitle, 1));
  assert.ok(page.url().endsWith(lessonRoute(secondId)));

  await page.goto(url + courseRoute + '/vocabulary');
  await visible(heading(page, 'Vocabulary', 1));
  const revisedInventory = await openCourseLesson(page, revised.module.meta.originalTitle);
  const revisedWords = namedDetails(revisedInventory, 'Words');
  await openDetails(revisedWords);
  await visible(revisedWords.locator('audio[src$="/fixture-replacement.wav"]'));
  const secondInventory = await openCourseLesson(page, second.meta.originalTitle);
  const newWords = namedDetails(secondInventory, 'Words');
  await openDetails(newWords);
  const reviewed = namedDetails(secondInventory, 'Previously introduced');
  await openDetails(reviewed);
  await visible(newWords.locator('tbody tr').first());
  await visible(reviewed.locator('tbody tr').first());
  assert.equal(await newWords.locator('tbody tr').count(), 1);
  assert.equal(await reviewed.locator('tbody tr').count(), 1);
  assert.match(await reviewed.locator('tbody tr').first().textContent(), /W000001/);

  await page.goto(url + courseRoute + '/practice');
  await visible(heading(page, 'Practice', 1));
  const secondActivities = await openCourseLesson(page, second.meta.originalTitle);
  const practice = namedDetails(secondActivities, 'Fixture practice');
  await openDetails(practice);
  assert.deepEqual(await practice.getByRole('link').allTextContents(), ['Practice', 'Assessment']);
  await practice.getByRole('link', { name: 'Practice', exact: true }).click();
  await page.waitForURL((address) => address.hash.startsWith(workRoute(secondId, 'sec-0005', 'practice')));
  const work = await visibleWork(page, 'Practice');
  assert.equal((await workSignature(work)).decks, 1);
  await page.goBack();
  const refreshedLesson = await openCourseLesson(page, second.meta.originalTitle);
  const refreshedPractice = namedDetails(refreshedLesson, 'Fixture practice');
  await openDetails(refreshedPractice);
  await refreshedPractice.getByRole('link', { name: 'Assessment', exact: true }).click();
  await page.waitForURL((address) => address.hash.startsWith(workRoute(secondId, 'sec-0005', 'assessment')));
  const assessment = await visibleWork(page, 'Assessment');
  assert.ok((await workSignature(assessment)).questions.includes('Which cell gives the start?'));

  await page.goto(url + courseRoute + '/practice');
  const checkpointEntry = await openCourseLesson(page, checkpoint.meta.originalTitle);
  await openDetails(namedDetails(checkpointEntry, checkpoint.sections[0].title));
  await visible(checkpointEntry.getByRole('link', { name: 'Assessment', exact: true }));
  const level = namedDetails(page, 'A1');
  await openDetails(level);
  const exitEntry = namedDetails(level, exit.meta.originalTitle);
  await openDetails(exitEntry);
  await openDetails(namedDetails(exitEntry, exit.sections[0].title));
  await exitEntry.getByRole('link', { name: 'Assessment', exact: true }).click();
  await page.waitForURL((address) => address.hash.startsWith(
    workRoute(exit.meta.moduleId, exit.sections[0].id, 'assessment'),
  ));
  await visibleWork(page, 'Assessment');
});

const ankiDirectives = [
  '#separator:pipe',
  '#html:false',
  '#notetype column:1',
  '#deck column:2',
  '#tags column:5',
];

function parseAnkiDownload(bytes) {
  assert.ok(!bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), 'no UTF-8 byte-order mark');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const header = ankiDirectives.join('\n') + '\n';
  assert.ok(text.startsWith(header), 'exact Anki directives');
  assert.ok(text.endsWith('|\n'), 'last record has an empty tags field and newline');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let index = header.length; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') field += character;
      else if (text[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        quoted = false;
        assert.match(text[index + 1] ?? '', /^[|\n]$/);
      }
    } else if (character === '"') {
      assert.equal(field, '', 'opening quote must start a field');
      quoted = true;
    } else if (character === '|' || character === '\n') {
      if (character === '\n') {
        assert.equal(field, '', 'empty tags field');
        assert.equal(row.length, 4, 'one Anki note has exactly five columns');
        rows.push([...row, field]);
        row = [];
      } else row.push(field);
      field = '';
    } else {
      assert.notEqual(character, '\r', 'record separators use LF');
      field += character;
    }
  }
  assert.equal(quoted, false);
  assert.equal(field, '');
  assert.deepEqual(row, []);
  assert.ok(!/\[sound:|<audio|^#separator:/im.test(text.slice(header.length)), 'no media or repeated directives');
  return rows;
}

async function ankiDownload(page, dialog) {
  const downloaded = page.waitForEvent('download');
  await button(dialog, 'Download .txt').click();
  const file = await downloaded;
  assert.equal(await file.failure(), null);
  return { filename: file.suggestedFilename(), rows: parseAnkiDownload(await readFile(await file.path())) };
}

function collectionRows(lesson) {
  return lesson.locator('.collection-list > details > summary');
}

async function exampleRows(scope) {
  return scope.locator('.lesson-example').evaluateAll((items) => items.map((item) => ({
    id: item.dataset.exampleId,
    english: item.querySelector('.lesson-example-translation').textContent,
    target: item.querySelector('.lesson-example-target').textContent,
    language: item.querySelector('.lesson-example-target').lang,
    dir: item.querySelector('.lesson-example-target').dir,
    speaker: item.querySelector('.lesson-speaker')?.textContent ?? null,
    audio: [...item.querySelectorAll('audio')].map((audio) => audio.getAttribute('src')),
  })));
}

const mediaRequested = (url) => /\.(?:zip|wav|mp3|ogg|m4a|mp4|webm)(?:\?|$)/i.test(url);

test('Vocabulary preserves authored examples and exports only the learner’s final selection', {
  timeout: 90_000,
  skip: !originalPresent && 'The original lesson revision is absent from the checkout.',
}, async (t) => {
  const options = await temporaryPublication(t, { authentic: true });
  await publish(options);
  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const requestedMedia = [];
  page.on('request', (request) => {
    if (mediaRequested(request.url())) requestedMedia.push(request.url());
  });

  await page.goto(url + courseRoute + '/vocabulary');
  await visible(heading(page, 'Vocabulary', 1));
  const beforeExpansion = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(({ name }) => name.includes('/content/releases/')).length);
  assert.equal(beforeExpansion, 0, 'opening Vocabulary does not load lesson JSON');

  const { module } = await readInitialPackage();
  const lesson = await openCourseLesson(page, module.meta.originalTitle);
  const rows = collectionRows(lesson);
  await visible(rows.nth(2));
  assert.deepEqual((await rows.allTextContents()).map((text) => text.replace(/\s/g, '')), [
    'Words60', 'Expressions5', 'Examples201',
  ]);
  const words = namedDetails(lesson, 'Words');
  const expressions = namedDetails(lesson, 'Expressions');
  const examples = namedDetails(lesson, 'Examples');
  assert.equal(await lesson.locator('.collection-list > details[open]').count(), 0);

  await openDetails(words);
  await openDetails(examples);
  assert.ok(await words.evaluate((details) => details.open));
  assert.equal(await expressions.evaluate((details) => details.open), false);
  const groups = examples.locator('details[data-block]');
  assert.equal(await groups.count(), 12);
  assert.equal(await examples.locator('.lesson-example').count(), 0, 'only opened groups render examples');
  const blockIds = module.sections.find(({ role }) => role === 'examples').blockIds;
  assert.deepEqual(await groups.evaluateAll((details) => details.map((group) => group.dataset.block)), blockIds);
  for (const group of await groups.all()) await openDetails(group);
  const original = await browser.newPage();
  await original.goto(url + readingRoute(initialId, 'sec-0004'));
  const sourceGroups = original.locator('#sec-0004');
  await visible(sourceGroups);
  await button(sourceGroups, 'Expand all').click();
  const authoredRows = await exampleRows(sourceGroups);
  assert.equal(authoredRows.length, 201);
  assert.equal(new Set(authoredRows.map(({ id }) => id)).size, 201);
  assert.deepEqual(await exampleRows(examples), authoredRows);
  assert.ok(authoredRows.some(({ speaker }) => speaker));
  assert.ok(authoredRows.some(({ audio }) => audio.length));
  await original.close();
  await button(groups.first(), 'Collapse topic').click();
  assert.equal(await groups.first().evaluate((details) => details.open), false);
  assert.ok(await groups.nth(1).evaluate((details) => details.open));

  const opener = button(page, 'Export');
  await opener.scrollIntoViewIfNeeded();
  const position = await page.evaluate(() => window.scrollY);
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export to Anki', exact: true });
  await visible(dialog);
  assert.deepEqual(await dialog.getByRole('checkbox').evaluateAll((nodes) =>
    nodes.map((checkbox) => [checkbox.labels[0].textContent.trim(), checkbox.checked])), [
    ['Vocabulary', false], ['Expressions', false], ['Example sentences', false],
  ]);
  assert.ok(await dialog.getByRole('checkbox', { name: 'Vocabulary', exact: true })
    .evaluate((checkbox) => document.activeElement === checkbox));
  assert.equal(await dialog.getByRole('radio').count(), 0);
  assert.equal(await dialog.getByLabel('Anki note type', { exact: true }).isVisible(), false);
  await page.keyboard.press('Tab');
  assert.ok(await dialog.getByRole('checkbox', { name: 'Expressions', exact: true })
    .evaluate((checkbox) => document.activeElement === checkbox));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await opener.evaluate((control) => control === document.activeElement));
  assert.equal(await page.evaluate(() => window.scrollY), position);
  assert.ok(await examples.evaluate((details) => details.open));
  assert.ok(await groups.nth(1).evaluate((details) => details.open));

  await opener.click();
  await visible(dialog);
  await button(dialog, 'Select all').click();
  assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 3);
  await dialog.getByRole('radio', { name: 'Lesson', exact: true }).check();
  await dialog.getByRole('combobox', { name: 'Level', exact: true }).selectOption('PRE_A1');
  await dialog.getByRole('combobox', { name: 'Unit', exact: true }).selectOption('PRE_A1_U01');
  await dialog.getByRole('combobox', { name: 'Lesson', exact: true }).selectOption(initialId);
  const noteType = 'Relinguapp 日本語 custom';
  await dialog.getByLabel('Anki note type', { exact: true }).fill(noteType);
  await visible(dialog.locator('.anki-preview').getByText(/232\s+notes?/i).first());

  await dialog.getByRole('checkbox', { name: 'Vocabulary', exact: true }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Expressions', exact: true }).uncheck();
  const preview = dialog.locator('.anki-preview');
  await visible(preview.getByText(/167\s+notes?/i).first());
  await visible(preview.getByText(/34\s+repeated pairs? omitted/i).first());
  const selected = dialog.getByRole('checkbox', { name: 'Example sentences', exact: true });
  await selected.uncheck();
  assert.equal(await preview.isVisible(), false);
  assert.equal(await button(dialog, 'Download .txt').count(), 0);
  await selected.check();
  await visible(preview.getByText(/167\s+notes?/i).first());
  const path = 'Relinguapp::Norwegian (nb)::Example Sentences::Pre-A1 Unit 01::Lesson 01';
  const name = 'Relinguapp_nb_PRE_A1_U01_L01_examples.txt';
  const deckPaths = namedDetails(preview, 'View deck paths');
  await openDetails(deckPaths);
  assert.deepEqual(await deckPaths.locator('li').allTextContents(), [path]);
  await openDetails(namedDetails(preview, 'Export details'));
  await visible(preview.getByText(name, { exact: true }));
  const file = await ankiDownload(page, dialog);
  assert.equal(file.filename, name);

  const pairs = new Map();
  for (const { english, target } of authoredRows) pairs.set(JSON.stringify([english, target]), [english, target]);
  assert.equal(pairs.size, 167);
  assert.deepEqual(file.rows, [...pairs.values()].map(([english, target]) => [noteType, path, english, target, '']));
  assert.deepEqual(requestedMedia, [], 'browsing and export defer lesson media playback');
  await dialog.waitFor({ state: 'hidden' });
  await openDetails(groups.first());
  assert.equal((await exampleRows(examples)).length, 201);
  assert.ok(await words.evaluate((details) => details.open));
  assert.ok(await examples.evaluate((details) => details.open));
});

test('mobile exports include unopened current lessons and ignore stale or failed requests', {
  timeout: 90_000,
}, async (t) => {
  const options = await temporaryPublication(t);
  await publish(options);
  const { module, files } = await technicalLesson();
  const revised = revisedLessonFixture(module, files);
  revised.module.examples[0].english = 'The revised marker is here.';
  revised.module.examples[0].target = { lang: 'nb', value: 'Det reviderte merket er her.' };
  revised.module.examples[0].resourceIds = ['r-0001'];

  const second = nextLessonFixture(module);
  second.examples[0].english = 'Say "yes" | "no"';
  second.examples[0].target = { lang: 'nb', value: 'はい | いいえ\nJa eller nei.' };
  second.examples[0].speaker = 'B';
  second.examples[0].resourceIds = ['r-0002'];

  const empty = JSON.parse(JSON.stringify(second).replaceAll('PRE_A1_U01_L02', 'PRE_A1_U01_L03'));
  Object.assign(empty.meta, {
    originalTitle: 'Technical fixture · No teaching examples',
    unitLessonNumber: 3,
    levelLessonNumber: 3,
    coursePosition: 3,
  });
  empty.alignment.prerequisites = [second.meta.universalModuleId];
  // Keep the record required by the validated inventory as assessment material.
  empty.blocks.find(({ type }) => type === 'examples').subject = 'assessment';

  for (const [lesson, media] of [[revised.module, revised.files], [second, files], [empty, files]]) {
    await writeFixtureArchive(join(options.lessonsRoot, 'nb', `${lesson.meta.moduleId}.zip`), lesson, media);
  }
  await publish(options);

  const { browser, url } = await browserSetup(t, options);
  const page = await browser.newPage({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
  });
  const media = [];
  const moduleRequests = [];
  page.on('request', (request) => {
    const url = request.url();
    if (mediaRequested(url)) media.push(url);
    if (url.includes('/content/releases/') && url.endsWith('.json')) moduleRequests.push(url);
  });

  await page.goto(url + courseRoute);
  await visible(heading(page, 'Norwegian', 1));
  const opener = button(page, 'Export');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Export to Anki', exact: true });
  await visible(dialog);
  assert.equal(await dialog.getByRole('radio').count(), 0);
  assert.deepEqual(moduleRequests, []);
  const exampleChoice = dialog.getByRole('checkbox', { name: 'Example sentences', exact: true });
  await exampleChoice.check();
  const scope = (target) => dialog.getByRole('radio', { name: target, exact: true });
  await scope('Lesson').check();
  const level = dialog.getByRole('combobox', { name: 'Level', exact: true });
  const unit = dialog.getByRole('combobox', { name: 'Unit', exact: true });
  const lessonList = dialog.getByRole('combobox', { name: 'Lesson', exact: true });
  const noteType = dialog.getByLabel('Anki note type', { exact: true });
  const download = button(dialog, 'Download .txt');
  await level.selectOption('PRE_A1');
  await unit.selectOption('PRE_A1_U01');
  await noteType.fill('   ');
  assert.ok(!await download.isEnabled());
  await noteType.fill('Basic — 学習');

  const requestStarted = Promise.withResolvers();
  const release = Promise.withResolvers();
  const requestFinished = Promise.withResolvers();
  t.after(() => release.resolve());
  let delayFirst = true;
  let failSecond = true;
  await page.route('**/content/releases/**/*.json', async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1).replace(/\.json$/, '');
    if (id === initialId && delayFirst) {
      delayFirst = false;
      requestStarted.resolve();
      await release.promise;
      try {
        await route.continue();
      } finally {
        requestFinished.resolve();
      }
      return;
    }
    if (id === secondId && failSecond) {
      failSecond = false;
      await route.fulfill({ status: 503, body: 'Temporary fixture failure' });
      return;
    }
    await route.continue();
  });

  await lessonList.selectOption(initialId);
  await requestStarted.promise;
  await visible(dialog.getByRole('status').filter({ hasText: /Preparing/i }));
  await scope('Entire course').check();
  assert.ok(await exampleChoice.isChecked());
  assert.equal(await level.isVisible(), false);
  assert.equal(await unit.isVisible(), false);
  assert.equal(await lessonList.isVisible(), false);
  const retry = button(dialog, 'Try again');
  await visible(retry);
  await visible(dialog.getByRole('status').filter({ hasText: second.meta.originalTitle }));
  assert.ok(!await download.isEnabled());
  await retry.click();

  const preview = dialog.locator('.anki-preview');
  await visible(preview.getByText(/2\s+notes?/i).first());
  assert.ok(await download.isEnabled());
  await noteType.fill('Basic\nAnother name');
  assert.ok(!await download.isEnabled());
  await visible(dialog.getByRole('status').filter({ hasText: /line break or control character/i }));
  await noteType.fill('Basic — 学習');
  release.resolve();
  await requestFinished.promise;
  await visible(preview.getByText(/2\s+notes?/i).first());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await dialog.evaluate((modal) => modal.scrollWidth <= modal.clientWidth + 1));
  const courseExport = await ankiDownload(page, dialog);
  assert.equal(courseExport.filename, 'Relinguapp_nb_course_examples.txt');
  const base = 'Relinguapp::Norwegian (nb)::Example Sentences::Pre-A1 Unit 01::Lesson';
  assert.deepEqual(courseExport.rows, [
    ['Basic — 学習', `${base} 01`, revised.module.examples[0].english, revised.module.examples[0].target.value, ''],
    ['Basic — 学習', `${base} 02`, second.examples[0].english, second.examples[0].target.value, ''],
  ]);
  assert.ok([initialId, secondId, empty.meta.moduleId].every((id) =>
    moduleRequests.some((request) => request.endsWith(`/${id}.json`))));
  assert.deepEqual(media, []);

  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('link', { name: 'Vocabulary', exact: true }).click();
  await visible(heading(page, 'Vocabulary', 1));

  const first = await openCourseLesson(page, revised.module.meta.originalTitle);
  const next = await openCourseLesson(page, second.meta.originalTitle);
  let failEmptyLesson = true;
  await page.route(`**/${empty.meta.moduleId}.json`, async (route) => {
    if (failEmptyLesson) {
      failEmptyLesson = false;
      await route.fulfill({ status: 503, body: 'Temporary fixture failure' });
    } else await route.continue();
  });
  const noExamples = await openCourseLesson(page, empty.meta.originalTitle);
  await visible(noExamples.getByRole('alert').filter({ hasText: /could not load/i }));
  assert.equal(await collectionRows(noExamples).count(), 0, 'a failed load is not a zero count');
  await button(noExamples, 'Try again').click();
  await visible(collectionRows(noExamples).nth(2));
  const expectCounts = async (section, words, examples) => assert.deepEqual(
    (await collectionRows(section).allTextContents()).map((text) => text.replace(/\s/g, '')),
    [`Words${words}`, 'Expressions0', `Examples${examples}`],
  );
  await expectCounts(first, 1, 1);
  await expectCounts(next, 1, 1);
  await expectCounts(noExamples, 1, 0);

  for (const entry of [first, next]) {
    const examples = namedDetails(entry, 'Examples');
    await openDetails(examples);
    await openDetails(examples.locator('details[data-block]').first());
  }
  await openDetails(namedDetails(noExamples, 'Examples'));
  await visible(noExamples.getByText(/No example sentences/i));
  const revisedExamples = await exampleRows(first);
  const nextExamples = await exampleRows(next);
  assert.equal(revisedExamples[0].id, nextExamples[0].id);
  assert.equal(revisedExamples[0].english, revised.module.examples[0].english);
  assert.equal(nextExamples[0].english, second.examples[0].english);
  assert.equal(nextExamples[0].speaker, 'B');
  assert.match(revisedExamples[0].audio[0], /fixture-replacement\.wav$/);
  assert.match(nextExamples[0].audio[0], /fixture-2\.wav$/);
  const controls = next.locator('.lesson-example audio');
  await controls.evaluate((audio) => audio.play());
  await page.waitForFunction(() => [...document.querySelectorAll('audio')]
    .some((audio) => audio.currentTime > 0 && audio.src.endsWith('fixture-2.wav')));

  await button(page, 'Export').click();
  await visible(dialog);
  await exampleChoice.check();
  await scope('Lesson').check();
  await level.selectOption('PRE_A1');
  await unit.selectOption('PRE_A1_U01');
  await lessonList.selectOption(empty.meta.moduleId);
  await noteType.fill('Basic');
  await visible(dialog.getByText(/No (?:eligible|matching|example)|nothing to export/i).first());
  assert.ok(!await download.isEnabled());
  await button(dialog, 'Cancel').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await first.evaluate((details) => details.open));
  assert.ok(await next.evaluate((details) => details.open));
  assert.ok(await noExamples.evaluate((details) => details.open));
});

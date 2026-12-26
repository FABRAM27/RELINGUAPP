import assert from 'node:assert/strict'
import { test } from 'node:test'
import { browserSetup } from './support/browser.js'
import { initialId, publish, readInitialPackage, temporaryPublication } from './support/content-fixtures.js'

const session = `#/courses/nb/modules/${initialId}?section=set-0005`
const submit = block => block.getByRole('button', { name: 'Submit responses' })
const field = (page, id) => page.locator(`[data-question-id="${id}"]`)
const summary = (page, id) => page.locator(`[data-check="${id}"]`)

async function decide(page, question, { wrong, unavailable, replayTwice } = {}) {
  const card = field(page, question.id)
  if (question.resourceIds.length) {
    assert.ok(await card.getByRole('radio').first().isDisabled(), 'no evidence before playback')
    await card.getByRole('button', { name: 'Play clip', exact: true }).click()
    if (unavailable) {
      await card.getByText(/Playback failed/).waitFor()
      assert.ok(await card.getByRole('radio').first().isDisabled())
      await card.getByRole('checkbox', { name: 'Mark this stimulus unassessed' }).check()
      return
    }
    const replay = card.getByRole('button', { name: 'Replay clip' })
    await replay.waitFor()
    if (replayTwice) {
      await replay.click()
      await card.getByText('2 of 3 plays used').waitFor()
      await replay.click()
      await card.getByText('3 of 3 plays used').waitFor()
      assert.ok(await card.getByRole('button', { name: 'Play limit reached' }).isDisabled())
    }
  }
  const choice = question.choices.find(({ id }) => question.solution.keys.includes(id) !== Boolean(wrong))
  await card.getByRole('radio', { name: choice.label.value, exact: true }).check()
}

test('Norwegian completion check keeps incomplete evidence, observation and fresh decisions separate across entry paths', {
  timeout: 90_000,
}, async t => {
  const options = await temporaryPublication(t, { authentic: true })
  await publish(options)
  const { browser, url } = await browserSetup(t, options)
  const { module } = await readInitialPackage()
  const initial = module.activities.find(({ id }) => id === 'a-0025').questions
  const retry = module.activities.find(({ id }) => id === 'a-0028').questions
  const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true })
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  // A damaged clip must leave the decision unassessed, even with 8 correct elsewhere.
  await page.route('**/r-0121.wav', route => route.fulfill({ contentType: 'audio/wav', body: 'invalid' }))
  await page.goto(url + session + '&block=b-0076')
  const meanings = page.locator('#b-0072')
  const exchange = page.locator('#b-0073')
  const writing = page.locator('#b-0074')
  await meanings.waitFor()
  assert.equal(await page.locator('#b-0075, #b-0076, #b-0077, #b-0078, [data-check="a-0028"]').count(), 0)
  await summary(page, 'a-0025').press('Enter')
  assert.ok(await meanings.evaluate(node => node === document.activeElement))
  await submit(meanings).click()
  assert.equal(await meanings.locator('.lesson-model').count(), 0)
  for (const question of initial) {
    await decide(page, question, {
      wrong: question.id === 'q-0174',
      unavailable: question.id === 'q-0180',
      replayTwice: question.id === 'q-0181',
    })
  }
  assert.equal(await meanings.locator('.lesson-answer, .lesson-access').count(), 0)
  assert.ok(!(await meanings.innerText()).includes(initial.at(-1).feedback.success))
  await submit(meanings).click()
  await meanings.getByText('Observed score 8/9 · 1 unassessed').waitFor()
  assert.equal(await field(page, 'q-0180').locator('.lesson-answer-status').textContent(), 'Unassessed')
  assert.match(await field(page, 'q-0174').innerText(), /Review the answer/)
  assert.ok((await meanings.innerText()).includes(initial.at(-1).feedback.success))
  assert.equal(await meanings.locator('audio[controls]').count(), 3, 'players available for delayed review')
  const firstProfile = await summary(page, 'a-0025').innerText()
  assert.match(firstProfile, /8\/9 · 1 unassessed · Decision open.*Reading 5\/6 · Listening 3\/3/)
  assert.ok(await submit(meanings).isDisabled())
  await exchange.getByRole('checkbox', { name: 'No observable evidence available' }).check()
  await submit(exchange).click()
  assert.match(await summary(page, 'a-0026').innerText(), /Unassessed/)
  assert.equal(await exchange.locator('.lesson-rubric[open]').count(), 2)
  assert.equal(await page.locator('#b-0076').count(), 0)
  const sample = 'Nora\nspørsmål\nJeg skriver.'
  await writing.getByRole('textbox').fill(sample)
  await writing.getByLabel('Typing assistance').selectOption({ label: 'I received help' })

  await page.goto(url + '#/courses/nb/practice')
  await page.locator('.level-group > summary').first().click()
  await page.locator('.unit-group > summary').first().click()
  const row = page.locator('.library-module').filter({ hasText: module.meta.originalTitle })
  await row.locator(':scope > summary').click()
  await row.getByText(module.studySets[4].title, { exact: true }).click()
  await row.getByRole('link', { name: 'Assessment', exact: true }).click()
  await writing.waitFor()
  assert.equal(await writing.getByRole('textbox').inputValue(), sample)
  assert.equal(await summary(page, 'a-0025').innerText(), firstProfile)
  assert.ok(await submit(exchange).isDisabled())
  assert.equal(await page.locator('#b-0076').count(), 0)
  await submit(writing).click()
  assert.ok(await writing.getByLabel('Typing assistance').isDisabled())
  await page.locator('#b-0075').waitFor()
  const fresh = page.locator('#b-0076')
  assert.equal(await fresh.locator('.lesson-model, .lesson-answer').count(), 0)
  assert.equal(await page.locator('fieldset').count(), 23)
  for (const question of retry) await decide(page, question, { wrong: question.id === 'q-0186' })
  await submit(fresh).click()
  assert.match(await summary(page, 'a-0028').innerText(), /9\/10 · Threshold reached.*Reading 5\/6 · Listening 4\/4/)
  assert.equal(await summary(page, 'a-0025').innerText(), firstProfile)
  assert.ok(await submit(fresh).isDisabled())
  const partner = page.locator('#b-0077')
  await partner.getByRole('checkbox', { name: /I attempted/ }).check()
  await submit(partner).click()
  assert.match(await summary(page, 'a-0029').innerText(), /observer/)
  assert.equal(await partner.locator('.lesson-rubric[open]').count(), 2)
  await page.goto(url + session)
  await fresh.waitFor()
  assert.ok(await submit(fresh).isDisabled())
  assert.equal(await page.locator('.lesson-answer').count(), 23)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
})

test('listening practice still requires an attempt and allows a new response after playback', async t => {
  const options = await temporaryPublication(t, { authentic: true })
  await publish(options)
  const { browser, url } = await browserSetup(t, options)
  const { module } = await readInitialPackage()
  const question = module.activities.find(({ id }) => id === 'a-0019').questions[0]
  const page = await browser.newPage()
  await page.goto(url + `#/courses/nb/modules/${initialId}?section=set-0004&work=practice&block=b-0065`)
  const card = field(page, question.id)
  const check = card.getByRole('button', { name: 'Check answer' })
  await check.click()
  assert.equal(await card.locator('.lesson-model').count(), 0)
  const correct = question.choices.find(choice => question.solution.keys.includes(choice.id))
  await card.getByRole('radio', { name: correct.label.value, exact: true }).check()
  await check.click()
  assert.equal(await card.locator('.lesson-answer-status').textContent(), 'Unassessed')
  assert.ok((await card.innerText()).includes(question.feedback.revisit))
  await card.locator('audio').evaluate(player => player.play())
  await card.getByText(/A response without audio stays unassessed/).waitFor({ state: 'detached' })
  await check.click()
  assert.match(await card.locator('.lesson-answer-status').textContent(), /Correct · 1\/1/)
  assert.ok(await check.isEnabled())
})

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { prepareAnkiExport, serializeAnki } from '../src/anki-export.js'
import { validate } from '../src/authored/nb-PRE_A1_U01_L01/index.js'
import { planLesson } from '../src/learning.js'
import { browserSetup } from './support/browser.js'
import {
  initialId, publish, readInitialPackage, repository, temporaryPublication,
} from './support/content-fixtures.js'

const route = `#/courses/nb/modules/${initialId}`
const session = number => `${route}?section=set-000${number}`
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const panel = (page, kind) => page.locator(`[data-explore="${kind}"]`)
const pilot = async t => {
  const options = await temporaryPublication(t, { authentic: true })
  options.lessonsRoot = join(repository, 'lessons')
  const catalogue = await publish(options)
  return { ...await browserSetup(t, options), catalogue, options }
}

test('encounter bindings reject detached audio, changed speaker roles and missing readings', async () => {
  const { module } = await readInitialPackage()
  validate(module)
  for (const change of [
    source => { source.examples.find(item => item.id === 'ex-0054').speaker = 'A' },
    source => { source.inventory.forms[58].resourceIds = ['r-0201'] },
    source => { source.studySets[0].blockIds.shift() },
    source => { source.studySets[0].blockIds.pop() },
    source => { source.inventory.forms[64].resourceIds = ['r-0202'] },
    source => { source.blocks.find(item => item.id === 'b-0024').data.nodes.reverse() },
  ]) {
    const altered = structuredClone(module)
    change(altered)
    assert.throws(() => validate(altered))
  }
})

test('instructional pages preserve the source text, examples, question prompts, dependencies and deck order', {
  timeout: 90_000,
}, async t => {
  const { browser, url } = await pilot(t)
  const { module } = await readInitialPackage()
  const page = await browser.newPage()
  page.setDefaultTimeout(10_000)
  const plan = planLesson(module)
  const words = value => value.replaceAll('**', '').replace(/^- /gm, '').replace(/\s+/g, ' ').trim()
  const blocks = new Map(module.blocks.map(block => [block.id, block]))
  const activities = new Map(module.activities.map(item => [item.id, item]))
  const seen = new Set()
  for (const section of module.sections.slice(0, 4)) {
    await page.goto(url + route + '?section=' + section.id)
    const root = page.locator('#' + section.id)
    await button(root, 'Expand all').click()
    const topics = root.locator('.reading-topics > [data-block]')
    assert.deepEqual(await topics.evaluateAll(nodes => nodes.map(node => node.dataset.block)), section.blockIds)
    for (const id of section.blockIds) {
      seen.add(id)
      const block = blocks.get(id)
      const topic = root.locator('#' + id)
      if (block.type === 'text') {
        const body = await topic.locator('.lesson-prose').innerText()
        assert.equal(words(body), words(block.data.markdown.value), id)
      }
      if (block.type === 'examples') {
        const records = await topic.locator('.lesson-example').evaluateAll(nodes => nodes.map(node => [
          node.dataset.exampleId, node.querySelector('.lesson-example-target').textContent,
          node.querySelector('.lesson-example-translation').textContent, node.querySelector('.lesson-note').textContent,
          node.querySelector('.lesson-speaker')?.textContent,
        ]))
        assert.deepEqual(records, block.data.exampleIds.map(key => {
          const example = module.examples.find(record => record.id === key)
          return [key, example.target.value, example.english, example.context, example.speaker]
        }))
      }
    }
  }
  let cardCount = 0
  for (const { sessionId, kind, entries } of plan.destinations.values()) {
    await page.goto(url + route + `?section=${sessionId}&work=${kind}`)
    const work = page.locator('.lesson-work')
    await work.waitFor()
    assert.deepEqual(await work.locator(':scope > article[id]').evaluateAll(nodes => nodes.map(node => node.id)),
      entries.filter(entry => !entry.requires.length).map(entry => entry.blockId))
    for (const entry of entries) {
      seen.add(entry.blockId)
      if (entry.requires.length) continue // tests/assessment.test.js reaches these through submission.
      const block = blocks.get(entry.blockId)
      const root = work.locator('#' + block.id)
      for (const id of entry.activityIds ?? []) {
        const prompts = await root.locator(`[data-activity-id="${id}"] fieldset`).evaluateAll(nodes =>
          nodes.map(node => [node.dataset.questionId, node.querySelector('legend').textContent]))
        assert.deepEqual(prompts, activities.get(id).questions.map(q => [q.id, q.prompt.value]))
      }
      if (block.type !== 'flashcards') continue
      // Drive the same controls as the learner, including the recall gate on every card.
      const cards = await root.evaluate(node => {
        const list = []
        const find = text => [...node.querySelectorAll('button')].find(button => button.textContent === text)
        do {
          const reveal = find('Reveal answer')
          if (!reveal.disabled || node.querySelector('.lesson-flashcard-answer')) throw Error('Answer exposed')
          node.querySelector('input[type=checkbox]').click()
          reveal.click()
          list.push([node.querySelector('.lesson-flashcard-cue').textContent,
            node.querySelector('.lesson-flashcard-answer .lesson-target').textContent])
          if (find('Next card').disabled) break
          find('Next card').click()
        } while (list.length < 200)
        return list
      })
      assert.deepEqual(cards, block.data.cards.map(card => [card.front.value, card.back.value]))
      cardCount += cards.length
    }
  }
  assert.equal(cardCount, 130)
  assert.deepEqual(seen, new Set(blocks.keys()))
})

test('interactive study, draft retention, role changes and playback work across phone and desktop sizes', {
  timeout: 90_000,
}, async t => {
  const { browser, url } = await pilot(t)
  const { module } = await readInitialPackage()
  for (const width of [360, 414, 1440]) {
    const errors = []
    const page = await browser.newPage({
      viewport: { width, height: 860 }, hasTouch: width < 500, isMobile: width < 500, reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(8_000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('response', response => { if (response.status() >= 400) errors.push(response.url()) })
    const open = async (number, block, kind) => {
      const topic = page.locator(`#set-000${number}-b-${block}`)
      if (width < 500) await topic.locator('summary').first().tap()
      else await topic.locator('summary').first().press('Enter')
      const demo = panel(page, kind)
      await demo.waitFor()
      assert.ok(await demo.evaluate(node => document.documentElement.scrollWidth <= innerWidth &&
        [...node.querySelectorAll('button')].every(item => item.hidden || item.getBoundingClientRect().height >= 44)))
      return demo
    }
    await page.goto(url)
    await page.getByText(/Pre-A1\s+\/\s+1 lesson$/).waitFor()
    await page.getByRole('link', { name: 'Open Norwegian course' }).click()
    await page.locator('.module-link').click()
    await page.getByText('Start studying', { exact: true }).click()
    await page.locator('#set-0001').waitFor()
    if (width === 360) await page.addStyleTag({ content: 'html { font-size:125% }' })
    const roles = await open(1, '0004', 'roles')
    const roleWords = roles.locator('.nb-person .nb-word')
    assert.deepEqual(await roleWords.allTextContents(), ['jeg', 'du'])
    await button(roles, 'Switch speaker').press('Space')
    assert.deepEqual(await roleWords.allTextContents(), ['du', 'jeg'])
    await page.locator('.inventory-link').click()
    await page.getByRole('link', { name: 'Back to session' }).first().click()
    await roles.waitFor()
    assert.deepEqual(await roleWords.allTextContents(), ['du', 'jeg'])
    const vowels = await open(1, '0025', 'vowels')
    for (const [letter, id] of [['y', '0259'], ['u', '0202'], ['ø', '0228']]) {
      await vowels.getByRole('button', { name: new RegExp('^' + letter + ',') }).click()
      const audio = vowels.locator('audio')
      assert.ok((await audio.getAttribute('src')).endsWith(`/r-${id}.wav`))
      assert.equal(await audio.getAttribute('preload'), 'none')
      await audio.evaluate(player => player.play())
      await page.waitForFunction(player => player.currentTime > 0, await audio.elementHandle())
    }
    await page.locator('#set-0001-b-0025 > summary').click()
    await page.waitForFunction(() => document.querySelector('[data-explore=vowels] audio').paused)
    await page.goto(url + session(2))
    const verb = await open(2, '0024', 'negation')
    await button(verb, 'Add ikke').click()
    assert.equal(await verb.locator('.nb-word').textContent(), 'Jeg forstår ikke.')
    await button(verb, 'Hun er klar').click()
    await button(verb, 'Add ikke').click()
    assert.equal(await verb.locator('.nb-word').textContent(), 'Hun er ikke klar.')
    assert.equal(await verb.locator('mark').textContent(), 'er')
    await button(verb, 'Remove ikke').click()
    assert.equal(await verb.locator('.nb-word').textContent(), 'Hun er klar.')
    await page.goto(url + session(3))
    const nouns = await open(3, '0017', 'nouns')
    assert.deepEqual(await nouns.locator('.nb-word').allTextContents(), ['et ord', 'ordet'])
    await button(nouns, 'person').click()
    assert.deepEqual(await nouns.locator('.nb-word').allTextContents(), ['en person', 'personen'])
    await button(nouns, 'betydning').click()
    assert.deepEqual(await nouns.locator('.nb-word').allTextContents(),
      ['en betydning', 'betydningen', 'ei betydning', 'betydninga'])
    await page.goto(url + session(4))
    const scene = await open(4, '0031', 'rehearsal')
    for (let i = 0; i < 7; ++i) {
      const turn = module.examples.find(example => example.id === 'ex-005' + (i + 1))
      if (turn.speaker === 'B') {
        assert.equal(await scene.locator(`[data-turn="${turn.id}"]`).count(), 0)
        await scene.getByRole('textbox').fill('My response')
        await button(scene, 'Show model').click()
      }
      const line = scene.locator(`[data-turn="${turn.id}"]`)
      assert.equal(await line.locator('.nb-word').innerText(), turn.target.value)
      await line.locator('.nb-translation summary').click()
      assert.ok((await line.innerText()).includes(turn.english))
      if (turn.id === 'ex-0054') {
        await scene.locator('.nb-alternate > summary').click()
        assert.equal(await scene.locator('[data-turn="ex-0058"] .nb-word').innerText(), 'Si det igjen, er du snill.')
        assert.deepEqual(await scene.locator('audio').evaluateAll(players => players.map(p => p.src.split('/').at(-1))),
          ['r-0268.wav', 'r-0267.wav', 'r-0266.wav'])
      }
      if (i < 6) await button(scene, 'Next turn').click()
    }
    await button(scene, 'Previous turn').click()
    assert.equal(await scene.getByRole('textbox').inputValue(), 'My response')
    await button(scene, 'Start over').click()
    await button(scene, 'Next turn').click()
    assert.equal(await scene.getByRole('textbox').inputValue(), '')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.reload()
    await page.locator('#set-0004').waitFor()
    assert.deepEqual(errors, [])
    await page.close()
  }
})

test('stale course entries and resume records cannot reopen pending packages or affect the 21 Anki downloads', {
  timeout: 90_000,
}, async t => {
  const { browser, url, catalogue, options } = await pilot(t)
  const { module } = await readInitialPackage()
  const page = await browser.newPage()
  page.setDefaultTimeout(8_000)
  const requests = []
  page.on('request', request => requests.push(request.url()))
  const language = catalogue.languages[0]
  const level = language.levels[0]
  const unit = level.units[0]
  assert.deepEqual(unit.modules.map(item => item.id), [initialId])
  const published = JSON.parse(await readFile(join(options.output, unit.modules[0].modulePath), 'utf8'))
  assert.deepEqual(published, module)
  const stale = structuredClone(catalogue)
  const pendingIds = ['nb-PRE_A1_U01_L02', 'nb-PRE_A1_U01_L03']
  for (const id of pendingIds) {
    stale.languages[0].levels[0].units[0].modules.push({ ...unit.modules[0], id, title: 'Stale lesson', modulePath: id + '.json' })
  }
  await page.route('**/content/catalogue.json', intercepted => intercepted.fulfill({ json: stale }))
  await page.addInitScript(ids => {
    for (const id of ids) localStorage.setItem('relinguapp.resume.v1:nb:' + id + ':1', JSON.stringify({ sectionId: 'set-0002' }))
  }, pendingIds)
  for (const id of pendingIds) {
    await page.goto(`${url}#/courses/nb/modules/${id}?section=set-0002&resume=1&work=practice`)
    await page.getByRole('heading', { name: 'Lesson unavailable' }).waitFor()
    await page.getByRole('link', { name: 'Back to course' }).click()
    await page.locator('.module-link').waitFor()
    assert.equal(await page.locator('.module-link').count(), 1)
  }
  for (const tool of ['practice', 'vocabulary']) {
    await page.goto(url + '#/courses/nb/' + tool)
    await page.locator('.library-module').waitFor({ state: 'attached' })
    assert.deepEqual(await page.locator('.library-module').evaluateAll(rows => rows.map(row => row.dataset.moduleId)), [initialId])
  }
  await page.goto(url + route)
  await page.getByText('Start studying', { exact: true }).waitFor()
  assert.equal(await page.locator('.module-navigation').count(), 0)
  await page.goto(url + '#/courses/nb')
  const categories = ['words', 'expressions', 'examples']
  const totals = { words: 60, expressions: 5, examples: 167 }
  for (let mask = 1; mask < 8; mask++) {
    const types = categories.filter((_, index) => (1 << index) & mask)
    const expected = await prepareAnkiExport({
      language, scope: 'lesson', levelId: level.id, unitId: unit.id, moduleId: initialId, types,
      loadModule: async () => module,
    })
    assert.equal(expected.rows.length, types.reduce((sum, type) => sum + totals[type], 0))
    assert.equal(expected.decks.length, types.length)
    for (const scope of ['lesson', 'unit', 'course']) {
      await button(page, 'Export').click()
      const dialog = page.getByRole('dialog')
      for (const type of types) await dialog.locator(`input[value="${type}"]`).check()
      await dialog.locator(`input[value="${scope}"]`).check()
      if (scope !== 'course') {
        await dialog.locator('select[name=level]').selectOption(level.id)
        await dialog.locator('select[name=unit]').selectOption(unit.id)
        if (scope === 'lesson') {
          const select = dialog.locator('select[name=lesson]')
          assert.equal(await select.locator('option').count(), 2, 'only the placeholder and Lesson 01')
          await select.selectOption(initialId)
        }
      }
      await dialog.getByLabel('Anki note type', { exact: true }).fill('Basic')
      const downloading = page.waitForEvent('download')
      await button(dialog, 'Download .txt').click()
      const file = await downloading
      assert.equal(await readFile(await file.path(), 'utf8'), serializeAnki(expected, 'Basic'), scope + '/' + types)
      await dialog.waitFor({ state: 'hidden' })
    }
  }
  assert.ok(!requests.some(path => pendingIds.some(id => path.includes(id)) || path.endsWith('.wav')))
})

test('all forms, supporting explanations, examples, prompts and media resolve on learner paths', async () => {
  const { module, files } = await readInitialPackage()
  const { forms, words, expressions, support } = module.inventory
  const records = [...words, ...expressions]
  const formMap = new Map(forms.map(form => [form.id, form]))
  const targets = records.flatMap(record => record.realizations.map(entry => entry.formId))
  const grammar = module.blocks.find(block => block.id === 'b-0022').data.markdown.value
  for (const entry of support) {
    const labels = entry.formIds.map(id => formMap.get(id).representation.value)
    assert.ok(grammar.includes(labels.join(', ')), entry.id)
  }
  assert.deepEqual(new Set([...targets, ...support.flatMap(item => item.formIds)]), new Set(formMap.keys()))
  const data = module.blocks.map(block => block.data)
  const references = data.flatMap(item => item.exampleIds ?? [])
  assert.equal(references.length, 201)
  assert.deepEqual(new Set(references), new Set(module.examples.map(item => item.id)))
  const questions = module.activities.flatMap(item => item.questions)
  const reachable = new Set([...references, ...questions.map(item => item.id), ...module.blocks.map(item => item.id)])
  assert.deepEqual(module.coverage.map(item => item.itemId).sort(), records.map(item => item.id).sort())
  for (const { itemId, ...links } of module.coverage) {
    for (const id of Object.values(links).flat()) assert.ok(reachable.has(id), itemId + ' → ' + id)
  }
  const resources = [...forms, ...module.examples, ...data, ...questions]
    .flatMap(item => [...item.resourceIds ?? [], ...item.modelResourceIds ?? []])
  assert.equal(new Set(resources).size, 98)
  assert.deepEqual(new Set(resources), new Set(module.resources.map(item => item.id)))
  for (const item of module.resources) {
    assert.equal(item.format, 'audio/wav')
    assert.ok(files.has(item.path), item.id)
  }
})

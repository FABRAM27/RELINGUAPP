import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { exportCurriculum, prepareAnkiExport, serializeAnki, validateNoteType } from '../src/anki-export.js'
import { teachingRecords } from '../src/teaching-records.js'
import { originalLessonPresent, readInitialPackage } from './support/content-fixtures.js'

const catalogueEntry = (id, unitLessonNumber, options = {}) => ({
  id: `nb-${id}`, universalId: id, unitLessonNumber, title: `Authored title for ${id}`,
  type: 'lesson', revision: 1, ...options,
})
const firstEntry = catalogueEntry('PRE_A1_U01_L01', 1)
const secondEntry = catalogueEntry('PRE_A1_U01_L02', 2)
const laterEntry = catalogueEntry('A1_U01_L103', 103)
const checkpoint = catalogueEntry('PRE_A1_U01_CHECK', null, { type: 'unitCheckpoint' })
const oldLesson = catalogueEntry('PRE_A1_U01_L01_SUP', null, { type: 'supplement' })
const course = {
  id: 'nb', name: 'Norwegian', levels: [
    { id: 'PRE_A1', units: [{ id: 'PRE_A1_U01', title: 'First communicative actions', modules: [firstEntry, secondEntry, checkpoint, oldLesson] }] },
    { id: 'A1', units: [{ id: 'A1_U01', title: 'A1 sample unit', modules: [laterEntry] }] },
  ],
}

function example(id, english, target, extra = {}) {
  return { id, target: { value: target, lang: 'nb' }, english, context: 'Learning context', resourceIds: [], ...extra }
}

function fixture(entry) {
  const [, level, number] = /^nb-(.*)_U(\d+)_L\d+$/.exec(entry.id)
  const firstExample = example('ex-1', 'Hello.', 'Hei!', { speaker: 'First speaker', resourceIds: ['r-001'] })
  const secondExample = example('ex-2', 'Are you coming?', 'Kommer du?', { speaker: 'Second speaker' })
  return {
    meta: { moduleId: entry.id, languageTag: 'nb', moduleType: 'lesson', level, unitId: `${level}_U${number}`, revision: entry.revision },
    sections: [
      { role: 'examples', title: 'First examples', blockIds: ['b-1', 'b-2', 'b-3'] },
      { role: 'practice', title: 'Practice', blockIds: ['b-4'] },
    ],
    blocks: [
      { id: 'b-2', type: 'examples', subject: 'example', title: 'Other translations', data: { exampleIds: ['ex-2', 'ex-4', 'ex-3'] } },
      { id: 'b-1', type: 'examples', subject: 'dialogue', title: 'Conversations', data: { exampleIds: ['ex-1', 'ex-2'] } },
      { id: 'b-3', type: 'examples', subject: 'assessment', title: 'Answer', data: { exampleIds: ['ex-5'] } },
      { id: 'b-4', type: 'examples', subject: 'example', title: 'Restricted practice', data: { exampleIds: ['ex-6'] } },
    ],
    examples: [
      example('ex-6', 'Restricted exercise.', 'Skjult øvelse.'),
      example('ex-5', 'Restricted answer.', 'Skjult svar.'),
      example('ex-4', 'Are you coming?', 'Kommer dere?'),
      { ...secondExample, id: 'ex-3', context: 'Different learning context' },
      secondExample,
      firstExample,
    ],
    studySets: [{ id: 'set-1', blockIds: ['b-2', 'b-3', 'b-1'] }],
    inventory: {
      words: [
        { id: 'W1', headword: 'you', meaning: 'Exclude definition', realizations: [{ formId: 'f-2' }, { formId: 'f-1' }, { formId: 'f-3' }] },
        { id: 'W2', headword: 'name', meaning: 'Exclude meaning', realizations: [{ formId: 'f-4' }] },
      ],
      expressions: [
        { id: 'E1', referenceExpression: 'Hello.', function: 'Exclude function', realizations: [{ formId: 'f-5' }] },
      ],
      reviewed: [{ id: 'W1', headword: 'Exclude reviewed', formIds: ['f-5'] }],
      forms: [
        { id: 'f-1', representation: { value: 'dere' } },
        { id: 'f-2', representation: { value: 'du' } },
        { id: 'f-3', representation: { value: 'du' } },
        { id: 'f-4', representation: { value: 'et navn' } },
        { id: 'f-5', representation: { value: 'Hei!' } },
        { id: 'f-6', representation: { value: 'Do not export unlinked forms' } },
      ],
    },
  }
}

const typesAndRows = {
  words: ['Vocabulary', 'vocabulary', [['you', 'du, dere'], ['name', 'et navn']]],
  expressions: ['Expressions', 'expressions', [['Hello.', 'Hei!']]],
  examples: ['Example Sentences', 'examples', [['Hello.', 'Hei!'], ['Are you coming?', 'Kommer du?'], ['Are you coming?', 'Kommer dere?']]],
}
const allTypes = Object.keys(typesAndRows)
const combinations = [
  ['words'], ['expressions'], ['examples'],
  ['words', 'expressions'], ['words', 'examples'], ['expressions', 'examples'], allTypes,
]
const scopes = [
  { scope: 'lesson', scopeId: 'PRE_A1_U01_L01', modules: [[firstEntry, 'Pre-A1', '01']] },
  { scope: 'unit', scopeId: 'PRE_A1_U01', modules: [[firstEntry, 'Pre-A1', '01'], [secondEntry, 'Pre-A1', '02']] },
  { scope: 'course', scopeId: 'course', modules: [[firstEntry, 'Pre-A1', '01'], [secondEntry, 'Pre-A1', '02'], [laterEntry, 'A1', '103']] },
]
const defaultSelection = {
  language: course, scope: 'lesson', levelId: 'PRE_A1', unitId: 'PRE_A1_U01', moduleId: firstEntry.id,
  types: allTypes, loadModule: async module => fixture(module),
}
const headers = [
  '#separator:pipe', '#html:false', '#notetype column:1', '#deck column:2', '#tags column:5',
]

// Walk logical records without splitting on a delimiter that may be in quotes.
function parseAnki(text) {
  const headerLength = headers.join('\n').length + 1
  assert.deepEqual(text.slice(0, headerLength).split('\n'), [...headers, ''])
  const field = /(?:"((?:[^"]|"")*)"|([^|"\r\n]*))([|\n])/y
  field.lastIndex = headerLength
  const result = []
  let row = []
  while (field.lastIndex < text.length) {
    const match = field.exec(text)
    assert.ok(match, 'each field must be followed by its delimiter')
    row.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'))
    if (match[3] === '\n') {
      assert.equal(row.length, 5)
      assert.equal(row[4], '')
      result.push(row)
      row = []
    }
  }
  assert.equal(row.length, 0, 'a complete file ends on a record boundary')
  return result
}

test('all 21 type and scope combinations export exact ordered pairs, deck paths and filenames', async t => {
  for (const { scope, scopeId, modules } of scopes) {
    for (const types of combinations) {
      await t.test(`${scope} with ${types.join(', ')}`, async () => {
        const loaded = []
        const result = await prepareAnkiExport({
          ...defaultSelection, scope, types: [...types].reverse(),
          loadModule: async entry => { loaded.push(entry.id); return fixture(entry) },
        })
        assert.deepEqual(loaded, modules.map(([entry]) => entry.id))
        const expected = modules.flatMap(([, level, number]) => types.flatMap(category => {
          const [deckLabel, , pairs] = typesAndRows[category]
          const deck = `Relinguapp::Norwegian (nb)::${deckLabel}::${level} Unit 01::Lesson ${number}`
          return pairs.map(([english, target]) => ({ deck, english, target, category }))
        }))
        const suffix = types.length === 3 ? 'all' : types.map(type => typesAndRows[type][1]).join('-')

        assert.deepEqual(result.rows, expected)
        assert.deepEqual(result.decks, [...new Set(expected.map(row => row.deck))])
        assert.equal(result.lessons, modules.length)
        assert.equal(result.filename, `Relinguapp_nb_${scopeId}_${suffix}.txt`)
        assert.deepEqual(result.categories.map(({ id, count, omitted, sourceCount, preview }) =>
          [id, count, omitted, sourceCount, preview]), types.map(id => {
          const count = modules.length * typesAndRows[id][2].length
          const duplicates = id === 'examples' ? modules.length : 0
          return [id, count, duplicates, count + duplicates, expected.find(row => row.category === id)]
        }))
        assert.deepEqual(parseAnki(serializeAnki(result, 'Basic')), expected.map(({ deck, english, target }) =>
          ['Basic', deck, english, target, '']))
        assert.equal(result.withinDeckEnglishCollisions, types.includes('examples') ? modules.length : 0)
        assert.equal(result.crossDeckEnglishCollisions, new Set(expected.filter(row =>
          expected.some(other => other.english === row.english && other.deck !== row.deck)).map(row => row.english)).size)
      })
    }
  }
})

test('teaching records retain ordered groups, speaker, and distinct IDs for repeated examples', () => {
  const { exampleGroups, exampleCount } = teachingRecords(fixture(firstEntry))
  assert.equal(exampleCount, 4)
  assert.deepEqual(exampleGroups.map(({ blockId, title, records }) =>
    [blockId, title, records.map(record => record.id)]), [
    ['b-1', 'Conversations', ['ex-1', 'ex-2']],
    ['b-2', 'Other translations', ['ex-4', 'ex-3']],
  ])
  const first = exampleGroups[0].records[0]
  assert.equal(first.speaker, 'First speaker')
  assert.deepEqual(first.resourceIds, ['r-001'])
  assert.equal(exampleGroups[1].records[1].context, 'Different learning context')
})

test('the authentic revision preserves source order and exact note counts', async t => {
  if (!(await originalLessonPresent())) return t.skip('The original lesson 1 archive is unavailable')
  const { module: lesson } = await readInitialPackage()
  const { exampleCount, exampleGroups } = teachingRecords(lesson)
  assert.equal(exampleCount, 201)
  assert.equal(exampleGroups.length, 12)
  const dialogues = exampleGroups.filter(({ block }) => block.subject === 'dialogue')
  assert.equal(dialogues.length, 2)
  assert.ok(dialogues.some(({ records }) => records.some(record => record.speaker)))
  const result = await prepareAnkiExport({ ...defaultSelection, loadModule: async () => lesson })
  assert.equal(result.rows.length, 232)
  assert.deepEqual(result.categories.map(({ sourceCount, omitted, count }) => [sourceCount, omitted, count]),
    [[60, 0, 60], [5, 0, 5], [201, 34, 167]])
  assert.deepEqual(result.rows.slice(0, 2).map(({ english, target }) => [english, target]),
    [['I', 'jeg'], ['you', 'du, dere']])
  assert.ok(result.rows.some(({ english, target }) => english === 'be' && target === 'å være'))
  for (const english of ['Please say that again.', 'I do not understand.']) {
    assert.deepEqual(result.rows.filter(row => row.english === english).map(row => row.category),
      ['expressions', 'examples'])
  }
  assert.deepEqual(result.rows.find(row => row.category === 'examples'), {
    category: 'examples', english: 'I am Jefferson.', target: 'Jeg er Jefferson.',
    deck: 'Relinguapp::Norwegian (nb)::Example Sentences::Pre-A1 Unit 01::Lesson 01',
  })
})

test('UTF-8, exact note type, quote escaping, empty tags and record endings round-trip', () => {
  const deck = 'Relinguapp::العربية (ar)::Example Sentences::A1 Unit 01::Lesson 01'
  const english = 'Say "yes" | "no"\nNow?\r\nPlease.'
  const target = '明日は？ | نعم، هذا صحيح.'
  const prepared = { rows: [{ english, target, deck }] }
  for (const noteType of ['Custom  日本語', '# My "special" | note']) {
    const text = serializeAnki(prepared, noteType)
    const bytes = new TextEncoder().encode(text)
    assert.deepEqual([...bytes.slice(0, 3)], [35, 115, 101], 'UTF-8 without a byte order mark')
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    assert.ok(decoded.includes('"Say ""yes"" | ""no""'))
    assert.ok(decoded.endsWith('|\n'))
    assert.ok(!decoded.includes('[sound:'))
    assert.deepEqual(parseAnki(decoded), [[noteType, deck, english, target, '']])
  }
  assert.match(serializeAnki(prepared, '# prefix'), /\n"# prefix"\|/)
  for (const noteType of ['', '   ', 'line\nfeed', 'return\r', 'tab\t', 'bell\u0007', 'next\u2028line', undefined]) {
    assert.throws(() => validateNoteType(noteType), /note type/i)
  }
})

test('scope ignores hidden inputs, omits non-lesson modules, and isolates language and deck identity', async () => {
  const groups = exportCurriculum(course)
  assert.deepEqual(groups.flatMap(level => level.units.flatMap(unit => unit.modules.map(entry => entry.id))),
    [firstEntry.id, secondEntry.id, laterEntry.id])
  const select = { ...defaultSelection, types: ['examples'] }
  const exact = await prepareAnkiExport(select)
  const unit = await prepareAnkiExport({ ...select, scope: 'unit', moduleId: 'old' })
  const whole = await prepareAnkiExport({ ...select, scope: 'course', levelId: 'old', unitId: 'old', moduleId: 'old' })
  assert.deepEqual(unit.rows.filter(row => exact.decks.includes(row.deck)), exact.rows)
  assert.deepEqual(whole.rows.filter(row => unit.decks.includes(row.deck)), unit.rows)
  const otherEntry = { ...firstEntry, id: 'sv-PRE_A1_U01_L01', unitLessonNumber: null }
  const swedish = { ...course, id: 'sv', name: 'Swedish', levels: [{ id: 'PRE_A1', units: [{ id: 'PRE_A1_U01', modules: [otherEntry] }] }] }
  const other = await prepareAnkiExport({
    ...select, language: swedish, scope: 'course',
    loadModule: async entry => {
      assert.equal(entry, otherEntry)
      const lesson = fixture(firstEntry)
      Object.assign(lesson.meta, { languageTag: 'sv', moduleId: entry.id })
      return lesson
    },
  })
  assert.deepEqual(other.decks, ['Relinguapp::Swedish (sv)::Example Sentences::Pre-A1 Unit 01::Lesson 01'])
})

test('unselected data is ignored; incomplete selected pairs or a stale revision reject the whole export', async () => {
  let loads = 0
  await assert.rejects(prepareAnkiExport({
    ...defaultSelection, scope: 'course', types: [], loadModule: () => { loads++ },
  }), /select at least one/i)
  assert.equal(loads, 0)
  const loader = async entry => {
    const lesson = fixture(entry)
    if (entry.id === secondEntry.id) lesson.inventory.forms = []
    return lesson
  }
  const good = await prepareAnkiExport({
    ...defaultSelection, scope: 'course', types: ['examples'], loadModule: loader,
  })
  assert.equal(good.rows.length, 9)
  await assert.rejects(prepareAnkiExport({ ...defaultSelection, scope: 'course', loadModule: loader }),
    /PRE_A1_U01_L02.*missing form/)
  await assert.rejects(prepareAnkiExport({
    ...defaultSelection, types: ['examples'], loadModule: async entry => {
      const lesson = fixture(entry)
      lesson.examples.find(record => record.id === 'ex-2').english = ' '
      return lesson
    },
  }), /PRE_A1_U01_L01.*translation of example ex-2/)
  await assert.rejects(prepareAnkiExport({
    ...defaultSelection, scope: 'course', loadModule: async entry => {
      const lesson = fixture(entry)
      if (entry === secondEntry) lesson.meta.revision++
      return lesson
    },
  }), /PRE_A1_U01_L02.*active catalogue/)
  await assert.rejects(prepareAnkiExport({
    ...defaultSelection, types: ['examples'], loadModule: async entry => {
      const lesson = fixture(entry)
      lesson.examples.length = 0
      return lesson
    },
  }), /PRE_A1_U01_L01.*Example ex-1 is missing/)
  const empty = await prepareAnkiExport({
    ...defaultSelection, types: ['examples'], loadModule: async entry => {
      const lesson = fixture(entry)
      lesson.sections = []
      return lesson
    },
  })
  assert.deepEqual(empty.rows, [])
  assert.deepEqual(empty.decks, [])
  assert.equal(empty.categories[0].count, 0)
  assert.equal(empty.lessons, 0)
})

test('deck segment validation and distinct lesson collision detection prevent merging decks', async () => {
  for (const name of [' ', 'Norwegian::Unofficial', 'Norwegian\n', 'Norwegian\t']) {
    await assert.rejects(prepareAnkiExport({
      ...defaultSelection, language: { ...course, name },
    }), /language name cannot be used in an Anki deck path/)
  }
  const module = { ...secondEntry, unitLessonNumber: 1 }
  const unit = { ...course.levels[0].units[0], modules: [firstEntry, module] }
  const language = { ...course, levels: [{ ...course.levels[0], units: [unit] }] }
  await assert.rejects(prepareAnkiExport({ ...defaultSelection, language, scope: 'unit' }), /resolve to the same Anki deck/)
})

test('concurrent export loads stay bounded, preserve authored order, and can be aborted', async () => {
  const modules = Array.from({ length: 9 }, (_, index) =>
    catalogueEntry(`PRE_A1_U01_L${String(index + 1).padStart(2, '0')}`, index + 1))
  const unit = { ...course.levels[0].units[0], modules }
  const language = { ...course, levels: [{ ...course.levels[0], units: [unit] }] }
  let inFlight = 0
  let peak = 0
  const progress = []
  const loadModule = async (entry, { signal }) => {
    try {
      peak = Math.max(peak, ++inFlight)
      await delay((10 - entry.unitLessonNumber) * 2, undefined, { signal })
      return fixture(entry)
    } finally {
      inFlight--
    }
  }
  const input = { ...defaultSelection, language, scope: 'course', types: ['examples'], loadModule }
  const result = await prepareAnkiExport({
    ...input, onProgress: (completed, total) => progress.push([completed, total]),
  })
  assert.ok(peak > 1 && peak <= 4)
  assert.deepEqual(progress, Array.from({ length: 10 }, (_, index) => [index, 9]))
  assert.deepEqual(result.decks.map(deck => deck.split('::').at(-1)),
    modules.map(module => `Lesson ${String(module.unitLessonNumber).padStart(2, '0')}`))
  const controller = new AbortController()
  const stale = prepareAnkiExport({ ...input, signal: controller.signal })
  controller.abort()
  await assert.rejects(stale, { name: 'AbortError' })
  const latest = await prepareAnkiExport({ ...defaultSelection, types: ['expressions'] })
  assert.deepEqual(latest.rows.map(row => row.category), ['expressions'])
})

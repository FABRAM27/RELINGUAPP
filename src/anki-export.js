import { teachingRecords } from './teaching-records.js'

export const exportCategories = [
  { id: 'words', label: 'Vocabulary', deckLabel: 'Vocabulary', suffix: 'vocabulary' },
  { id: 'expressions', label: 'Expressions', deckLabel: 'Expressions', suffix: 'expressions' },
  { id: 'examples', label: 'Example sentences', deckLabel: 'Example Sentences', suffix: 'examples' },
]

const headers = [
  '#separator:pipe',
  '#html:false',
  '#notetype column:1',
  '#deck column:2',
  '#tags column:5',
]
const invalidMetadata = /[\p{Cc}\u2028\u2029]/u
const parallelLessons = 4

export function exportCurriculum(language) {
  return (language.levels ?? []).map(level => ({
    ...level,
    units: (level.units ?? []).map(unit => ({
      ...unit,
      modules: unit.modules.filter(module => module.type === 'lesson'),
    })).filter(unit => unit.modules.length),
  })).filter(level => level.units.length)
}

function levelLabel(id) {
  return id === 'PRE_A1' ? 'Pre-A1' : id
}

function resolveScope(language, scope, levelId, unitId, moduleId) {
  const levels = exportCurriculum(language)
  if (scope === 'course') {
    return {
      selections: levels.flatMap(level => level.units.flatMap(unit =>
        unit.modules.map(module => ({ level, unit, module })))),
      scopeLabel: `Entire course · ${language.name}`,
      scopeId: 'course',
    }
  }
  if (scope !== 'lesson' && scope !== 'unit') throw new Error('Select an export scope.')
  const level = levels.find(candidate => candidate.id === levelId)
  if (!level) throw new Error('Select a level with published lessons.')
  const unit = level.units.find(candidate => candidate.id === unitId)
  if (!unit) throw new Error('Select a unit in the chosen level.')
  const unitLabel = `${levelLabel(level.id)} · ${unit.title}`
  if (scope === 'unit') {
    return {
      selections: unit.modules.map(module => ({ level, unit, module })),
      scopeLabel: unitLabel,
      scopeId: unit.id,
    }
  }
  const module = unit.modules.find(candidate => candidate.id === moduleId)
  if (!module) throw new Error('Select a lesson in the chosen unit.')
  return {
    selections: [{ level, unit, module }],
    scopeLabel: `${unitLabel} · ${module.title}`,
    scopeId: module.universalId || `${unit.id}_L${lessonNumber(module, unit.id)}`,
  }
}

function segment(value, label) {
  if (typeof value !== 'string' || !value.trim() || invalidMetadata.test(value) ||
      value.includes('::') || value.startsWith(':') || value.endsWith(':')) {
    throw new Error(`The ${label} cannot be used in an Anki deck path.`)
  }
  return value
}

function paddedNumber(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`The ${label} number is invalid.`)
  return String(value).padStart(2, '0')
}

function lessonNumber(module, unitId) {
  const fallback = module.universalId?.startsWith(`${unitId}_L`) && module.universalId.slice(unitId.length + 2)
  const number = module.unitLessonNumber ?? (/^\d+$/.test(fallback) ? Number(fallback) : null)
  return paddedNumber(number, 'unit-local lesson')
}

function deckPath(language, { level, unit, module }, category) {
  const name = segment(language.name, 'language name')
  const tag = segment(language.id, 'language tag')
  const unitNumber = paddedNumber(Number(/_U(\d+)$/.exec(unit.id)?.[1]), 'unit')
  return [
    'Relinguapp',
    `${name} (${tag})`,
    category.deckLabel,
    `${segment(levelLabel(level.id), 'level label')} Unit ${unitNumber}`,
    `Lesson ${lessonNumber(module, unit.id)}`,
  ].join('::')
}

function filenamePart(value) {
  return value.replace(/[^\w-]+/g, '_')
}

function exportFilename(language, scopeId, categories) {
  const suffix = categories.length === exportCategories.length ? 'all' : categories.map(type => type.suffix).join('-')
  return `Relinguapp_${filenamePart(language.id)}_${filenamePart(scopeId)}_${suffix}.txt`
}

function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must contain text.`)
  return value
}

function inventoryPairs(entries, forms, englishField) {
  return entries.map(entry => {
    const english = requiredText(entry[englishField], `The English reference in ${entry.id}`)
    if (!entry.realizations?.length) throw new Error(`${entry.id} has no target-language realizations.`)
    const alternatives = new Set()
    for (const { formId } of entry.realizations) {
      const form = forms.get(formId)
      if (!form) throw new Error(`${entry.id} refers to missing form ${formId}.`)
      alternatives.add(requiredText(form.representation?.value, `The target-language form ${formId}`))
    }
    return { english, target: [...alternatives].join(', ') }
  })
}

function textPairs(records, category) {
  if (category === 'words') return inventoryPairs(records.words, records.forms, 'headword')
  if (category === 'expressions') return inventoryPairs(records.expressions, records.forms, 'referenceExpression')
  return records.exampleGroups.flatMap(group => group.records.map(record => ({
    english: requiredText(record.english, `The English translation of example ${record.id}`),
    target: requiredText(record.target?.value, `The target text of example ${record.id}`),
  })))
}

async function loadSelected(selections, categories, language, loadModule, signal, onProgress) {
  const controller = new AbortController()
  const loadSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  const prepared = new Array(selections.length)
  const types = categories.map(category => category.id)
  let cursor = 0
  let completed = 0

  async function loadNext() {
    while (cursor < selections.length) {
      loadSignal.throwIfAborted()
      const index = cursor++
      const selection = selections[index]
      const { module } = selection
      try {
        const lesson = await loadModule(module, { signal: loadSignal })
        loadSignal.throwIfAborted()
        const { meta } = lesson
        if (meta?.moduleId !== module.id || meta.revision !== module.revision ||
            meta.languageTag !== language.id || meta.level !== selection.level.id ||
            meta.unitId !== selection.unit.id || meta.moduleType !== 'lesson') {
          throw new Error('The published lesson does not match the active catalogue.')
        }
        const records = teachingRecords(lesson, types)
        prepared[index] = categories.map(category => ({
          category: category.id,
          deck: deckPath(language, selection, category),
          pairs: textPairs(records, category.id),
        }))
      } catch (error) {
        loadSignal.throwIfAborted()
        throw new Error(`Could not prepare "${module.title}". ${error.message}`, { cause: error })
      }
      onProgress?.(++completed, selections.length)
    }
  }

  try {
    onProgress?.(0, selections.length)
    await Promise.all(Array.from({ length: Math.min(parallelLessons, selections.length) }, loadNext))
    loadSignal.throwIfAborted()
    return prepared
  } finally {
    controller.abort()
  }
}

export async function prepareAnkiExport({
  language, scope, levelId, unitId, moduleId, types, loadModule, signal, onProgress,
}) {
  const categories = exportCategories.filter(category => types.includes(category.id))
  if (!categories.length) throw new Error('Select at least one type of content.')
  const { selections, scopeLabel, scopeId } = resolveScope(language, scope, levelId, unitId, moduleId)
  const lessonRows = await loadSelected(selections, categories, language, loadModule, signal, onProgress)
  const summaries = categories.map(({ id, label }) => ({
    id, label, sourceCount: 0, omitted: 0, count: 0, preview: null,
  }))
  const byCategory = new Map(summaries.map(summary => [summary.id, summary]))
  const rows = []
  const deckOwners = new Map()
  const decks = new Set()
  const deckMatches = new Map()
  let lessons = 0
  let withinDeckEnglishCollisions = 0

  for (const [index, groups] of lessonRows.entries()) {
    if (groups.some(group => group.pairs.length)) lessons++
    for (const { category, deck, pairs } of groups) {
      const owner = selections[index].module.title
      if (deckOwners.has(deck)) {
        throw new Error(`"${owner}" and "${deckOwners.get(deck)}" resolve to the same Anki deck "${deck}".`)
      }
      deckOwners.set(deck, owner)
      const summary = byCategory.get(category)
      const targetByEnglish = new Map()
      summary.sourceCount += pairs.length
      for (const { english, target } of pairs) {
        if (!targetByEnglish.has(english)) targetByEnglish.set(english, new Set())
        const equivalents = targetByEnglish.get(english)
        if (equivalents.has(target)) {
          summary.omitted++
          continue
        }
        if (equivalents.size === 1) withinDeckEnglishCollisions++
        equivalents.add(target)
        const row = { category, deck, english, target }
        summary.preview ??= row
        summary.count++
        decks.add(deck)
        rows.push(row)
      }
      for (const english of targetByEnglish.keys()) {
        deckMatches.set(english, (deckMatches.get(english) ?? 0) + 1)
      }
    }
  }

  return {
    rows, categories: summaries, decks: [...decks], lessons, scopeLabel,
    filename: exportFilename(language, scopeId, categories),
    withinDeckEnglishCollisions,
    crossDeckEnglishCollisions: [...deckMatches.values()].filter(count => count > 1).length,
  }
}

export function validateNoteType(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Enter the name of an Anki note type.')
  if (invalidMetadata.test(value)) throw new Error('The note type name contains a line break or control character.')
  return value
}

function escapeField(value, first = false) {
  return /[|"\r\n]/.test(value) || (first && /^\s*#/.test(value))
    ? `"${value.replaceAll('"', '""')}"`
    : value
}

export function serializeAnki(prepared, noteType) {
  const type = escapeField(validateNoteType(noteType), true)
  const lines = prepared.rows.map(({ deck, english, target }) =>
    [type, escapeField(deck), escapeField(english), escapeField(target), ''].join('|'))
  return [...headers, ...lines].join('\n') + '\n'
}

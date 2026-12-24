// Work and review sections can contain assessment prompts or gated feedback.
// A public example reused there remains eligible via its instructional section.
const workRoles = new Set(['practice', 'assessment', 'review'])

function uniqueEntries(entries, label) {
  if (!Array.isArray(entries)) throw new Error(`The ${label} inventory is unavailable.`)
  const entriesById = new Map()
  for (const entry of entries) {
    if (typeof entry?.id !== 'string' || !entry.id.trim()) {
      throw new Error(`An entry in the ${label} inventory has no identifier.`)
    }
    if (!entriesById.has(entry.id)) entriesById.set(entry.id, entry)
  }
  return [...entriesById.values()]
}

function instructionalExamples(lesson) {
  if (!Array.isArray(lesson.sections) || !Array.isArray(lesson.blocks) || !Array.isArray(lesson.examples)) {
    throw new Error('The sections, blocks or example bank are unavailable.')
  }
  const blocks = new Map(lesson.blocks.map(block => [block.id, block]))
  const examples = new Map(lesson.examples.map(example => [example.id, example]))
  const seen = new Set()
  const exampleGroups = []

  for (const section of lesson.sections) {
    if (workRoles.has(section.role)) continue
    for (const blockId of section.blockIds) {
      const block = blocks.get(blockId)
      if (!block) throw new Error(`Section "${section.title}" refers to missing block ${blockId}.`)
      if (block.type !== 'examples' || block.subject === 'assessment') continue

      const records = []
      for (const id of block.data.exampleIds) {
        if (seen.has(id)) continue
        const record = examples.get(id)
        if (!record) throw new Error(`Example ${id} is missing from "${block.title || section.title}".`)
        seen.add(id)
        records.push(record)
      }
      if (records.length) exampleGroups.push({ block, blockId, title: block.title || section.title, records })
    }
  }
  return { exampleGroups, exampleCount: seen.size }
}

// A lesson owns its inventory and example bank. Study sets and exercises
// reference parts of those records without adding more records to the collection.
export function teachingRecords(lesson, types = ['words', 'expressions', 'examples']) {
  const words = types.includes('words') ? uniqueEntries(lesson.inventory?.words, 'word') : []
  const expressions = types.includes('expressions') ? uniqueEntries(lesson.inventory?.expressions, 'expression') : []
  if ((words.length || expressions.length) && !Array.isArray(lesson.inventory?.forms)) {
    throw new Error('The target-language forms are unavailable.')
  }
  const forms = new Map((words.length || expressions.length ? lesson.inventory.forms : []).map(form => [form.id, form]))
  const examples = types.includes('examples') ? instructionalExamples(lesson) : { exampleGroups: [], exampleCount: 0 }
  return { words, expressions, forms, ...examples }
}

import { button, element, note } from './lesson-elements.js'
import { createLessonContext, renderBlock, renderInventory } from './render.js'
import { teachingRecords } from './teaching-records.js'

const collections = { words: 'Words', expressions: 'Expressions', reviewed: 'Previously introduced' }
export const workLabels = { practice: 'Practice', assessment: 'Assessment' }

function group(title, className, heading) {
  const details = element('details', className)
  const label = element(heading, '', title)
  label.dir = 'auto'
  details.append(element('summary', '', label))
  return details
}

// Avoid creating media controls or large tables until this topic is requested.
const pendingTopics = new WeakMap()

function topic(title, body, heading = 'h2') {
  const details = group(title, 'lesson-topic', heading)
  const mount = () => {
    if (!details.open) return
    pendingTopics.delete(details)
    details.removeEventListener('toggle', mount)
    details.append(body(details))
  }
  pendingTopics.set(details, mount)
  details.addEventListener('toggle', mount)
  return details
}

function setTopicOpen(details, open) {
  details.open = open
  if (open) pendingTopics.get(details)?.()
}

export function renderVocabulary(lesson, assetBase) {
  const context = createLessonContext(lesson, { assetBase })
  const node = element('div', 'collection-list')
  const ordinaryLesson = lesson.meta.moduleType === 'lesson'
  const records = teachingRecords(lesson, ordinaryLesson ? undefined : ['words', 'expressions'])
  for (const collection of ['words', 'expressions']) {
    const title = collections[collection]
    const entries = records[collection]
    if (entries.length || ordinaryLesson) {
      node.append(countedTopic(title, entries.length, () => entries.length
        ? renderInventory(context, collection, title, entries)
        : note(`No ${title.toLowerCase()} in this module.`)))
    }
  }
  if (ordinaryLesson) {
    node.append(countedTopic('Examples', records.exampleCount,
      () => vocabularyExamples(context, records.exampleGroups)))
  }
  const { reviewed } = lesson.inventory
  if (reviewed.length) {
    node.append(countedTopic(collections.reviewed, reviewed.length, () => renderInventory(context, 'reviewed')))
  }
  if (!node.childElementCount) node.append(note('No vocabulary in this module.'))
  return node
}

function countedTopic(title, count, body) {
  const entry = topic(title, body)
  entry.firstChild.append(element('span', 'collection-count', count))
  return entry
}

function vocabularyExamples(context, groups) {
  if (!groups.length) return note('No example sentences in this module.')
  const list = element('div', 'vocabulary-examples')
  for (const { blockId, title, records } of groups) {
    const heading = title || 'Teaching examples'
    const group = readingTopic(heading, () =>
      renderBlock(context, blockId, { exampleRecords: records, showTitle: false, anchor: null }), 'h3')
    group.dataset.block = blockId
    const { language } = context.blocks.get(blockId)
    if (language) group.querySelector('h3').lang = language
    list.append(group)
  }
  return list
}

function action(label, href, className = 'button') {
  const anchor = element('a', className, label)
  anchor.href = href
  return anchor
}

function workLinks(destinations, path, from) {
  const links = element('div', 'learning-actions')
  for (const { sessionId, sectionId, kind } of destinations) {
    const href = path(sessionId ?? sectionId, { work: kind, ...(from && { from }) })
    links.append(action(workLabels[kind], href))
  }
  return links
}

export function renderPracticeList(plan, path) {
  const node = element('div', 'collection-list')
  for (const { title, destinations } of [...plan.sessions, ...plan.extras]) {
    if (!destinations.length) continue
    const entry = group(title, 'lesson-topic', 'h2')
    entry.append(workLinks(destinations, path, 'practice'))
    node.append(entry)
  }
  if (!node.childElementCount) node.append(note('No activities in this module.'))
  return node
}

export function directWork(session) {
  return session && !session.reading.length && session.destinations.length === 1
    ? session.destinations[0] : null
}

function readingTopic(title, body, headingLevel) {
  const details = topic(title, (group) => {
    const summary = group.firstElementChild
    const collapse = button('Collapse topic', () => {
      group.open = false
      summary.focus({ preventScroll: true })
      summary.scrollIntoView({ block: 'start' })
    }, 'lesson-button collapse-topic')
    const footer = element('div', 'topic-footer', collapse)
    const fragment = document.createDocumentFragment()
    fragment.append(body(), footer)
    return fragment
  }, headingLevel)
  details.classList.add('reading-topic')
  // Tab can focus a control just behind the sticky summary without scrolling it.
  details.addEventListener('focusin', ({ target }) => {
    const heading = details.firstElementChild
    if (heading.contains(target)) return
    requestAnimationFrame(() => {
      if (document.activeElement !== target) return
      const bounds = heading.getBoundingClientRect()
      const item = target.getBoundingClientRect()
      if (item.top < bounds.bottom && item.bottom >= bounds.top && bounds.bottom < innerHeight) {
        window.scrollBy({ top: item.top - bounds.bottom - 8 })
      }
    })
  })
  return details
}

function sectionWorkList(destinations, path, sectionId) {
  const list = element('div', 'section-work-list')
  const groups = new Map()
  for (const destination of destinations) {
    const id = destination.sessionId ?? destination.sectionId
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(destination)
  }
  for (const [id, group] of groups) {
    const row = element('div', 'section-work')
    if (id !== sectionId) {
      const heading = element('h2', 'section-work-title', group[0].title)
      heading.dir = 'auto'
      row.append(heading)
    }
    row.append(workLinks(group, path, sectionId))
    list.append(row)
  }
  return list
}

export function createReader(lesson, plan, path, assetBase, sectionId) {
  const context = createLessonContext(lesson, { assetBase })
  const node = element('div', 'reading-content')
  node.id = sectionId
  const session = plan.sessions.find(({ id }) => id === sectionId)
  const section = lesson.sections.find(({ id }) => id === sectionId)
  const targets = new Map()
  const topics = []
  const content = element('div', 'reading-topics')

  function add(id, { heading = 'h2', display, label } = {}) {
    const block = context.blocks.get(id)
    const collection = block?.type === 'inventoryTable' && block.data.collection
    const inventory = session && collection && lesson.sections.find(({ blockIds }) => blockIds.includes(id))
    let entry
    if (inventory) {
      entry = action(collection === 'words' ? 'View words' : 'View expressions',
        path(inventory.id, { block: id, back: session.id }), 'inventory-link')
    } else {
      const title = block?.title || collections[collection]
      if (title && block.type !== 'disclosure') {
        const original = () => renderBlock(context, id, { showTitle: false, anchor: null })
        entry = readingTopic(title, () => display ? display(context, block, original) : original(), heading)
        if (label) entry.firstElementChild.append(element('span', 'topic-action', label))
        if (block.language) entry.firstElementChild.firstElementChild.lang = block.language
        topics.push(entry)
      } else {
        entry = renderBlock(context, id)
      }
    }
    entry.id = session ? `${session.id}-${id}` : id
    entry.dataset.block = id
    targets.set(id, entry)
    content.append(entry)
  }

  function finish() {
    if (section?.role === 'newInventory' && context.inventory.reviewed.length) {
      const reviewed = readingTopic(collections.reviewed, () => renderInventory(context, 'reviewed'))
      content.append(reviewed)
      topics.push(reviewed)
    }
    if (topics.length > 1) {
      const controls = element('div', 'reading-controls')
      controls.append(
        button('Expand all', () => topics.forEach(details => setTopicOpen(details, true))),
        button('Collapse all', () => topics.forEach(details => setTopicOpen(details, false))),
      )
      node.append(controls)
    }
    if (content.childElementCount) node.append(content)

    const destinations = session?.destinations ?? plan.sectionDestinations.get(sectionId) ?? []
    if (session && destinations.length) {
      const actions = workLinks(destinations, path)
      actions.classList.add('session-actions')
      node.append(actions)
    } else if (destinations.length) {
      node.append(sectionWorkList(destinations, path, sectionId))
    }
    return { node, select }
  }

  function select(blockId) {
    const entry = targets.get(blockId)
    if (!entry) return null
    if (entry.matches('details')) {
      setTopicOpen(entry, true)
      return entry.firstElementChild
    }
    if (!entry.matches('a')) entry.tabIndex = -1
    return entry
  }
  return { node, content, add, finish }
}

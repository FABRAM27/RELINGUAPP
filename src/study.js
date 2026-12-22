import { element, note } from './lesson-elements.js'
import { createLessonContext, renderBlock, renderInventory } from './render.js'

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
function topic(title, body, heading = 'h3') {
  const details = group(title, 'lesson-topic', heading)
  details.addEventListener('toggle', function mount() {
    if (!details.open) return
    details.removeEventListener('toggle', mount)
    details.append(body())
  })
  return details
}

export function renderVocabulary(lesson, assetBase) {
  const context = createLessonContext(lesson, { assetBase })
  const node = element('div', 'collection-list')
  for (const [collection, title] of Object.entries(collections)) {
    const count = lesson.inventory[collection].length
    if (!count) continue
    const entry = topic(title, () => renderInventory(context, collection, title), 'h2')
    entry.firstChild.append(element('span', 'collection-count', count))
    node.append(entry)
  }
  if (!node.childElementCount) node.append(note('No vocabulary in this module.'))
  return node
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

export function renderStudy(lesson, plan, path, assetBase) {
  const context = createLessonContext(lesson, { assetBase })
  const node = element('div', 'lesson-sections')
  const targets = new Map()
  const tables = new Map()
  const inventorySection = lesson.sections.find(section => section.role === 'newInventory')

  function readingBlock(id, sessionId) {
    const block = context.blocks.get(id)
    const collection = block?.type === 'inventoryTable' && block.data.collection
    if (sessionId && collection && tables.has(id)) {
      const link = action(collection === 'words' ? 'View words' : 'View expressions',
        path(tables.get(id), { block: id, back: sessionId }), 'inventory-link')
      link.dataset.block = id
      return link
    }
    const title = block?.title || collections[collection]
    const anchor = sessionId ? `${sessionId}-${id}` : id
    const entry = title
      ? topic(title, () => renderBlock(context, id, { showTitle: false, anchor: null }), sessionId ? 'h4' : 'h3')
      : renderBlock(context, id)
    entry.dataset.block = id
    entry.id = anchor
    if (title && block.language) entry.firstChild.firstChild.lang = block.language
    return entry
  }

  for (const section of lesson.sections) {
    const region = group(section.title, 'lesson-section', 'h2')
    region.id = section.id
    targets.set(section.id, region)
    for (const id of plan.sectionReadings.get(section.id)) {
      const entry = readingBlock(id)
      region.append(entry)
      const block = context.blocks.get(id)
      if (block?.type === 'inventoryTable') {
        tables.set(id, region.id)
      }
    }
    if (section === inventorySection && lesson.inventory.reviewed.length) {
      region.append(topic(collections.reviewed, () => renderInventory(context, 'reviewed')))
    }
    for (const destination of plan.sectionDestinations.get(section.id)) {
      const row = element('div', 'section-work')
      if (destination.sessionId) row.append(element('span', '', destination.title))
      row.append(workLinks([destination], path, section.id))
      region.append(row)
    }
    node.append(region)
  }

  const sessions = group('Study sessions', 'lesson-section study-sessions', 'h2')
  for (const session of plan.sessions) {
    const direct = directWork(session)
    if (direct) {
      const link = action(session.title, path(session.id), 'session-direct')
      link.append(element('span', 'button', workLabels[direct.kind]))
      sessions.append(link)
      continue
    }
    const region = group(session.title, 'lesson-section session', 'h3')
    region.id = session.id
    targets.set(session.id, region)
    for (const id of session.reading) region.append(readingBlock(id, session.id))
    if (session.destinations.length) region.append(workLinks(session.destinations, path))
    sessions.append(region)
  }
  if (plan.sessions.length) node.append(sessions)

  let lookup
  function select({ sectionId, blockId, back }) {
    if (lookup) {
      lookup.link.remove()
      for (const group of lookup.opened) group.open = false
      lookup = null
    }
    const section = targets.get(sectionId)
    if (!section) return null
    const entry = [...section.children].find(child => child.dataset.block === blockId)
    const opened = [section]
    if (section.parentElement === sessions) opened.unshift(sessions)
    if (entry?.matches('details')) opened.push(entry)

    if (tables.has(blockId) && entry?.matches('details') && targets.has(back)) {
      const link = action('Back to session', path(back), 'inventory-return')
      link.dataset.return = ''
      entry.firstChild.after(link)
      lookup = { link, opened: opened.filter(group => !group.open) }
    }
    for (const group of opened) group.open = true
    if (!entry || entry.matches('details')) return (entry || section).firstElementChild
    if (!entry.matches('a')) entry.tabIndex = -1
    return entry
  }
  return { node, select }
}

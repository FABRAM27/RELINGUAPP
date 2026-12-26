import { element, list } from './lesson-elements.js'

const reviewRoles = new Set(['examples', 'practice', 'assessment', 'review'])

const iconPaths = {
  objectives: 'M20.5 11.5a8.5 8.5 0 1 1-8-8 M17 12a5 5 0 1 1-5-5 M12 12l5.5-5.5 M17.5 6.5V3.8L20.3 1l.4 2.3 2.3.4-2.8 2.8z',
  module: 'M12 5.5c-3-2-6-2.4-10-1v14c4-1.4 7-1 10 1 3-2 6-2.4 10-1v-14c-4-1.4-7-1-10 1v14',
  sessions: 'm12 2 10 5-10 5L2 7z M2 11l10 5 10-5 M2 15l10 5 10-5',
  examples: 'M2 3h14v9H8l-3 3v-3H2z M7 15v2h8l4 4v-4h3V8h-3 M5.5 7.5h7',
  practice: 'M9 4H5v17h14V4h-4 M9 2h6v5H9z M8.5 14l2.3 2.3 4.7-5',
}

function icon(type) {
  const xmlns = 'http://www.w3.org/2000/svg'
  const image = document.createElementNS(xmlns, 'svg')
  image.classList.add('lesson-menu-icon')
  image.setAttribute('viewBox', '0 0 24 24')
  image.setAttribute('fill', 'none')
  image.setAttribute('stroke', 'currentColor')
  image.setAttribute('stroke-width', '1.6')
  image.setAttribute('stroke-linecap', 'round')
  image.setAttribute('stroke-linejoin', 'round')
  image.setAttribute('aria-hidden', 'true')
  const shape = document.createElementNS(xmlns, 'path')
  shape.setAttribute('d', iconPaths[type])
  image.append(shape)
  return image
}

function arrow() {
  const mark = element('span', 'lesson-menu-arrow', '→')
  mark.setAttribute('aria-hidden', 'true')
  return mark
}

function link(label, href, className) {
  const node = element('a', className, label)
  node.href = href
  return node
}

export function sectionLabel(section) {
  if (section.role === 'examples') return 'Examples and dialogues'
  if (section.role === 'practice') return 'Guided practice and review'
  return section.title
}

export function sessionLabel(authoredTitle, index) {
  // The schema has one title field. Split only an explicit number or time separated
  // from the title, and retain the full authored label for links and direct pages.
  const numbered = /^(?:session\s+)?(\d+)\s+·\s+(.+)$/i.exec(authoredTitle)
  const remaining = numbered?.[2] ?? authoredTitle
  const timed = /^(.+)\s+·\s+((?:about\s+|approximately\s+|~\s*)?\d+(?:\s*[–-]\s*\d+)?\s*(?:min\.?|minutes?|hours?|h))$/i.exec(remaining)
  return {
    number: numbered?.[1] ?? index + 1,
    title: timed?.[1] ?? remaining,
    duration: timed?.[2],
  }
}

function countLabel(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function detailsGroup(label, kind, content) {
  const group = element('details', 'lesson-menu-group')
  const summary = element('summary', 'lesson-menu-summary')
  summary.append(icon(kind), element('span', '', label))
  group.append(summary, content)
  return group
}

function objectiveList(lesson, prerequisitePath) {
  const { objectives, outcomes, prerequisites } = lesson.alignment
  const group = element('div', 'lesson-menu-objectives')
  const items = element('ul')
  for (const objective of objectives) items.append(element('li', '', objective.statement))
  if (items.childElementCount) group.append(items)

  if (outcomes.length) {
    const outcomesList = element('ul')
    for (const outcome of outcomes) outcomesList.append(element('li', '', outcome))
    group.append(element('h2', '', 'Outcomes'), outcomesList)
  }

  const available = prerequisites.map(id => prerequisitePath?.(id)).filter(Boolean)
  if (available.length) {
    const prerequisiteList = element('ul')
    for (const { href, label } of available) prerequisiteList.append(element('li', '', link(label, href)))
    group.append(element('h2', '', 'Prerequisites'), prerequisiteList)
  }
  return group.childElementCount ? group : null
}

function sectionLink(section, path, { label = section.title, kind, helper } = {}) {
  const item = link(undefined, path(section.id), 'lesson-menu-row')
  if (kind) item.append(icon(kind))
  const text = element('span', 'lesson-menu-row-text', element('span', '', label))
  if (helper) text.append(element('span', 'lesson-menu-secondary', helper))
  item.append(text, arrow())
  return item
}

function sessionLink(session, index, path) {
  const { number, title, duration } = sessionLabel(session.title, index)
  const item = link(undefined, path(session.id), 'lesson-menu-row')
  const numberLabel = `Session ${number}`
  const text = element('span', 'lesson-menu-row-text')
  text.append(element('span', 'lesson-menu-secondary', numberLabel), element('span', '', title))
  if (duration) text.append(element('span', 'lesson-menu-secondary', duration))
  item.append(text, arrow())
  item.setAttribute('aria-label', session.title)
  return item
}

function completionCheck(lesson, plan, section) {
  const assessmentWork = plan.sectionDestinations.get(section.id)?.some(destination => destination.kind === 'assessment')
  if (!assessmentWork) return false
  const blocks = new Set(section.blockIds)
  return lesson.alignment.requirements.some(requirement => (
    requirement.kind === 'completion' && requirement.blockIds.some(id => blocks.has(id))
  ))
}

function lessonDetails(lesson, module) {
  const { inventory } = lesson
  const details = element('details', 'lesson-details')
  const counts = element('dl')
  const rows = [
    ['Revision', module.revision],
    ['New canonical words', inventory.words.length],
    ['New canonical expressions', inventory.expressions.length],
    ['Target-language forms documented', inventory.forms.length],
  ]
  if (inventory.targetLexicalCount) {
    rows.push(
      ['New target-language lexical entries', inventory.targetLexicalCount.newEntries.length],
      ['Cumulative target-language lexical entries', inventory.targetLexicalCount.total],
    )
  }
  for (const [label, value] of rows) {
    counts.append(element('dt', '', label), element('dd', '', String(value)))
  }
  details.append(element('summary', '', 'Lesson details'), counts)
  if (lesson.limitations?.length) {
    details.append(element('h2', '', 'Using the lesson materials'), list(lesson.limitations))
  }
  return details
}

export function renderLessonMenu({ lesson, entry, plan, path, levelLabel, moduleLabel, prerequisitePath }) {
  const { module, unit } = entry
  const node = element('div', 'lesson-menu')
  const header = element('header', 'page-heading lesson-menu-heading')
  const unitNumber = /_U(\d+)$/.exec(unit?.id ?? '')
  const unitLabel = unitNumber ? `Unit ${Number(unitNumber[1])}` : unit?.title
  const lessonNumber = module.unitLessonNumber ?? module.lessonNumber
  const kindLabel = module.type === 'lesson' && lessonNumber ? `Lesson ${lessonNumber}` : moduleLabel
  const context = [levelLabel, unitLabel, kindLabel].filter(Boolean)
  const primary = link(undefined, path(), 'button start-studying')
  const primaryText = element('span')
  primary.append(primaryText, arrow())

  const title = element('h1', '', module.title)
  title.dir = 'auto'
  header.append(element('p', 'module-kicker', context.join(' · ')), title)
  if (lesson.alignment.purpose) header.append(element('p', 'page-description', lesson.alignment.purpose))

  const counts = [
    [lesson.inventory.words.length, 'word'],
    [lesson.inventory.expressions.length, 'expression'],
    [plan.sessions.length, 'session'],
  ].filter(([count]) => count)
  if (counts.length) header.append(element('p', 'lesson-menu-meta', counts.map(([count, noun]) => countLabel(count, noun)).join(' · ')))
  header.append(primary)
  node.append(header)

  const sections = element('div', 'lesson-menu-sections')
  const objectives = objectiveList(lesson, prerequisitePath)
  if (objectives) sections.append(detailsGroup('Learning objectives', 'objectives', objectives))

  const unique = [...new Map(lesson.sections.map(section => [section.id, section])).values()]
  const foundation = unique.filter(section => !reviewRoles.has(section.role))
  const review = unique.filter(section => reviewRoles.has(section.role))
  if (foundation.length) {
    const links = element('ul', 'lesson-menu-links')
    for (const section of foundation) links.append(element('li', '', sectionLink(section, path)))
    sections.append(detailsGroup('In this module', 'module', links))
  }

  if (plan.sessions.length) {
    const links = element('ol', 'lesson-menu-links')
    plan.sessions.forEach((session, index) => links.append(element('li', '', sessionLink(session, index, path))))
    sections.append(detailsGroup('Study sessions', 'sessions', links))
  }
  if (sections.childElementCount) node.append(sections)

  if (review.length) {
    const links = element('ul', 'lesson-review-links')
    for (const section of review) {
      const hasAlias = review.filter(other => sectionLabel(other) === sectionLabel(section)).length === 1
      const isExample = section.role === 'examples'
      const helper = completionCheck(lesson, plan, section) ? 'Includes the lesson completion check' : undefined
      links.append(element('li', '', sectionLink(section, path, {
        label: hasAlias ? sectionLabel(section) : section.title,
        kind: isExample ? 'examples' : 'practice',
        helper,
      })))
    }
    const reviewNav = element('nav', 'lesson-review')
    reviewNav.setAttribute('aria-label', 'Review')
    reviewNav.append(element('h2', '', 'Review'), links)
    node.append(reviewNav)
  }

  node.append(lessonDetails(lesson, module))

  function updateResume(resume) {
    const index = plan.sessions.findIndex(session => session.id === resume?.sectionId)
    if (index >= 0) {
      const { id, title } = plan.sessions[index]
      primaryText.textContent = `Continue session ${sessionLabel(title, index).number}`
      primary.href = path(id, { resume: '1' })
    } else if (plan.sessions.length) {
      primaryText.textContent = 'Start studying'
      primary.href = path(plan.sessions[0].id)
    } else {
      const section = foundation[0] ?? review[0]
      if (!section) {
        primary.hidden = true
        return
      }
      const destination = plan.sectionDestinations.get(section.id)?.[0]
      if (destination && !plan.sectionReadings.get(section.id)?.length &&
          plan.sectionDestinations.get(section.id).length === 1) {
        primaryText.textContent = destination.kind === 'assessment' ? 'Open assessment' : 'Start practice'
        primary.href = path(section.id, { work: destination.kind, from: 'menu' })
      } else {
        primaryText.textContent = `Open ${sectionLabel(section)}`
        primary.href = path(section.id)
      }
    }
  }

  updateResume()
  return { node, updateResume }
}

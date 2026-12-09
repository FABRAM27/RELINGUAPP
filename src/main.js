import './styles.css'
import './lesson.css'
import { renderLesson } from './render.js'

const LEVEL_NAMES = { PRE_A1: 'Pre-A1', A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2', C1: 'C1' }
const MODULE_NAMES = {
  lesson: 'Lesson',
  unitCheckpoint: 'Unit checkpoint',
  levelExit: 'Level exit assessment',
  review: 'Review',
  supplement: 'Supplement',
}
const HOME = '#/'
const main = document.querySelector('main')
const catalogueUrl = new URL('content/catalogue.json', new URL(import.meta.env.BASE_URL, location.href))

let catalogue
let catalogueRequest
let recentModule
let navigation = 0

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function link(text, href, className) {
  const anchor = element('a', className, text)
  anchor.href = href
  return anchor
}

function button(text, onClick) {
  const control = element('button', 'button secondary', text)
  control.type = 'button'
  control.addEventListener('click', onClick)
  return control
}

function levelName(levelId) {
  return LEVEL_NAMES[levelId] ?? levelId
}

function moduleName(module) {
  if (module.type === 'lesson' && module.lessonNumber) return `Lesson ${module.lessonNumber}`
  return MODULE_NAMES[module.type] ?? module.type
}

function coursePath(language) {
  return `#/courses/${encodeURIComponent(language.id)}`
}

function lessonPath(language, module, section) {
  const path = `${coursePath(language)}/modules/${encodeURIComponent(module.id)}`
  return section ? `${path}?section=${encodeURIComponent(section)}` : path
}

function parseRoute(hash) {
  if (!hash || hash === HOME) return { page: 'home' }
  const [path, search] = hash.split('?', 2)
  const match = /^#\/courses\/([^/]+)(?:\/modules\/([^/]+))?$/.exec(path)
  if (!match) return { page: 'invalid' }
  try {
    const languageId = decodeURIComponent(match[1])
    if (!match[2]) return { page: 'course', languageId }
    return {
      page: 'lesson',
      languageId,
      moduleId: decodeURIComponent(match[2]),
      sectionId: new URLSearchParams(search).get('section'),
    }
  } catch {
    return { page: 'invalid' }
  }
}

async function getJson(url, options) {
  const response = await fetch(url, options)
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return response.json()
}

function contentUrl(path) {
  if (typeof path !== 'string' || !path) throw new Error('Missing content path')
  const url = new URL(path, catalogueUrl)
  if (url.origin !== catalogueUrl.origin || !url.pathname.startsWith(new URL('.', catalogueUrl).pathname)) {
    throw new Error('Invalid content path')
  }
  return url
}

function loadCatalogue() {
  if (catalogue) return Promise.resolve(catalogue)
  catalogueRequest ??= getJson(catalogueUrl, { cache: 'no-cache' })
    .then((data) => {
      if (data.formatVersion !== 1 || !Array.isArray(data.languages)) {
        throw new Error('Unsupported catalogue format')
      }
      catalogue = data
      return catalogue
    })
    .finally(() => {
      catalogueRequest = undefined
    })
  return catalogueRequest
}

function loadModule(entry) {
  if (recentModule?.path === entry.modulePath) return recentModule.request
  const request = getJson(contentUrl(entry.modulePath)).then((data) => {
    if (data.meta?.moduleId !== entry.id || !Array.isArray(data.sections) || !data.sections.length) {
      throw new Error('The selected module is invalid')
    }
    return data
  }).catch((error) => {
    if (recentModule?.request === request) recentModule = undefined
    throw error
  })
  recentModule = { path: entry.modulePath, request }
  return request
}

function levelEntries(level) {
  const entries = (level.units ?? []).flatMap((unit) =>
    unit.modules.map((module) => ({ module, level, unit })),
  )
  entries.push(...(level.modules ?? []).map((module) => ({ module, level, unit: null })))
  return entries
}

function orderedEntries(language) {
  const entries = language.levels.flatMap(levelEntries)
  const ids = new Set(entries.map(({ module }) => module.id))
  const children = new Map()
  for (const entry of entries) {
    const parentId = entry.module.parentId
    if (!parentId || !ids.has(parentId)) continue
    if (!children.has(parentId)) children.set(parentId, [])
    children.get(parentId).push(entry)
  }
  const ordered = []
  const visited = new Set()
  function add(entry) {
    if (visited.has(entry.module.id)) return
    visited.add(entry.module.id)
    ordered.push(entry)
    for (const child of children.get(entry.module.id) ?? []) add(child)
  }
  for (const entry of entries) {
    if (!ids.has(entry.module.parentId)) add(entry)
  }
  // A missing or circular parent must leave the entry reachable.
  entries.forEach(add)
  return ordered
}

function courseVarieties(language) {
  return (language.varieties ?? []).join(' · ')
}

function crumb(items) {
  const nav = element('nav', 'breadcrumbs')
  nav.setAttribute('aria-label', 'Breadcrumb')
  const list = element('ol')
  for (const { label, href, current } of items) {
    const item = element('li')
    if (href) item.append(link(label, href))
    else {
      item.textContent = label
      if (current) item.setAttribute('aria-current', 'page')
    }
    list.append(item)
  }
  nav.append(list)
  return nav
}

function pageHeading(title, description, variant) {
  const header = element('header', `page-heading ${variant ?? ''}`.trim())
  const heading = element('h1', '', title)
  heading.dir = 'auto'
  header.append(heading)
  if (description) header.append(element('p', 'page-description', description))
  return header
}

function state(title, description, action, failure = false) {
  const view = element('section', 'container state')
  if (failure) view.setAttribute('role', 'alert')
  view.append(element('h1', '', title))
  if (description) view.append(element('p', '', description))
  if (action) view.append(action)
  return view
}

function loading(text) {
  const node = element('div', 'container state', text)
  node.setAttribute('role', 'status')
  return node
}

function display(node, title = 'Relinguapp') {
  main.replaceChildren(node)
  document.title = title === 'Relinguapp' ? title : `${title} · Relinguapp`
}

function homeView(data) {
  const view = element('div', 'container home-page')
  const hero = pageHeading('Language courses', 'Study with structured lessons in vocabulary, pronunciation and everyday communication.', 'home-heading')
  view.append(hero)

  const library = element('section', 'course-library')
  const heading = element('h2', '', 'Available courses')
  heading.id = 'course-library-heading'
  library.setAttribute('aria-labelledby', heading.id)
  library.append(heading)
  if (!data.languages.length) {
    const empty = element('div', 'empty-card')
    empty.append(element('p', '', 'No courses are published yet.'))
    library.append(empty)
  } else {
    const courses = element('ul', 'course-list')
    for (const language of data.languages) {
      const item = element('li', 'course-card')
      const icon = element('span', 'language-tile', language.id.split('-')[0])
      icon.setAttribute('aria-hidden', 'true')
      const facts = element('div', 'course-card-facts')
      const title = element('h3', '', language.name)
      title.dir = 'auto'
      facts.append(title)
      const variety = courseVarieties(language)
      if (variety) facts.append(element('p', 'course-variety', variety))
      const lessons = orderedEntries(language).filter(({ module }) => module.type === 'lesson').length
      const levels = language.levels.map(({ id }) => levelName(id)).join(' · ')
      const metrics = [levels, lessons ? `${lessons} ${lessons === 1 ? 'lesson' : 'lessons'}` : null].filter(Boolean)
      if (metrics.length) facts.append(element('p', 'course-card-levels', metrics.join('  /  ')))
      const open = link('Open course', coursePath(language), 'button')
      open.setAttribute('aria-label', `Open ${language.name} course`)
      const arrow = element('span', 'arrow', '→')
      arrow.setAttribute('aria-hidden', 'true')
      open.append(arrow)
      item.append(icon, facts, open)
      courses.append(item)
    }
    library.append(courses)
  }
  view.append(library)
  return view
}

function accordion(title, className, open = true) {
  const details = element('details', className)
  details.open = open
  details.append(element('summary', '', title))
  return details
}

function moduleList(language, modules, level, unit) {
  const list = element('ul', 'module-list')
  const titles = new Map(levelEntries(level).map(({ module }) => [module.id, module.title]))
  for (const module of modules) {
    const row = element('li', 'module-row')
    const open = link('', lessonPath(language, module), 'module-link')
    open.setAttribute('aria-label', module.title)
    open.append(element('span', 'module-kind', moduleName(module)))
    const title = element('span', 'module-title', module.title)
    title.dir = 'auto'
    open.append(title)
    const arrow = element('span', 'arrow', '→')
    arrow.setAttribute('aria-hidden', 'true')
    open.append(arrow)
    row.append(open)
    const parentTitle = module.parentId && titles.get(module.parentId)
    if (parentTitle) row.append(element('p', 'module-parent', `Supplement to ${parentTitle}`))
    list.append(row)
  }
  if (!list.childElementCount) {
    list.append(element('li', 'module-empty', unit ? 'No modules are available in this unit.' : 'No modules are available at this level.'))
  }
  return list
}

function courseView(language) {
  const view = element('div', 'container inner-page')
  view.append(
    crumb([{ label: 'Courses', href: HOME }, { label: language.name, current: true }]),
    pageHeading(language.name, courseVarieties(language)),
  )
  const groups = element('section', 'course-levels')
  const heading = element('h2', '', 'Curriculum')
  heading.id = 'curriculum-heading'
  groups.setAttribute('aria-labelledby', heading.id)
  groups.append(heading)
  for (const level of language.levels) {
    const group = accordion(levelName(level.id), 'level-group')
    for (const unit of level.units ?? []) {
      const title = unit.title || unit.id
      const unitGroup = accordion(title, 'unit-group')
      unitGroup.append(moduleList(language, unit.modules, level, unit))
      group.append(unitGroup)
    }
    if (level.modules?.length || !level.units?.length) {
      group.append(moduleList(language, level.modules ?? [], level))
    }
    groups.append(group)
  }
  view.append(groups)
  return view
}

function outline(language, entry, lesson, selected) {
  const wrapper = accordion('In this module', 'reader-outline', matchMedia('(min-width: 800px)').matches)
  const nav = element('nav', 'outline-nav')
  nav.setAttribute('aria-label', 'Lesson sections')
  const sections = element('ol', 'outline-links')
  for (const section of lesson.sections) {
    const item = element('li')
    const anchor = link(section.title, lessonPath(language, entry.module, section.id))
    if (section.id === selected.id) anchor.setAttribute('aria-current', 'location')
    item.append(anchor)
    sections.append(item)
  }
  nav.append(sections)
  if (lesson.studySets?.length) {
    const sessions = accordion('Study sessions', 'study-sets', lesson.studySets.some(({ id }) => id === selected.id))
    const links = element('ol', 'outline-links')
    for (const session of lesson.studySets) {
      const item = element('li')
      const anchor = link(session.title, lessonPath(language, entry.module, session.id))
      if (session.id === selected.id) anchor.setAttribute('aria-current', 'location')
      item.append(anchor)
      links.append(item)
    }
    sessions.append(links)
    nav.append(sessions)
  }
  wrapper.append(nav)
  return wrapper
}

function appendPrerequisite(list, id, language, entries) {
  const linked = entries.find(({ module }) => module.universalId === id || module.id === id)
  const item = element('li')
  if (linked) item.append(link(linked.module.title, lessonPath(language, linked.module)))
  else item.textContent = id
  list.append(item)
}

function moduleDetails(language, entry, lesson, entries) {
  const { objectives, prerequisites } = lesson.alignment ?? {}
  const prerequisiteIds = prerequisites ?? entry.module.prerequisites ?? []
  const label = prerequisiteIds.length
    ? 'Learning objectives and prerequisites'
    : 'Learning objectives'
  const details = accordion(label, 'module-details', matchMedia('(min-width: 800px)').matches)
  const objectivesList = element('ul')
  for (const objective of objectives ?? []) {
    const statement = typeof objective === 'string' ? objective : objective.statement
    if (statement) objectivesList.append(element('li', '', statement))
  }
  if (objectivesList.childElementCount) {
    if (prerequisiteIds.length) details.append(element('h2', '', 'Learning objectives'))
    details.append(objectivesList)
  }
  const requirements = element('ul')
  for (const prerequisite of prerequisiteIds) {
    appendPrerequisite(requirements, prerequisite, language, entries)
  }
  if (requirements.childElementCount) details.append(element('h2', '', 'Prerequisites'), requirements)
  return details.childElementCount > 1 ? details : null
}

function moduleNavigation(language, entries, entry) {
  const current = entries.findIndex(({ module }) => module.id === entry.module.id)
  const nav = element('nav', 'module-navigation')
  nav.setAttribute('aria-label', 'Module navigation')
  for (const [index, label, className] of [[current - 1, 'Previous module', 'previous'], [current + 1, 'Next module', 'next']]) {
    const target = entries[index]
    if (!target) continue
    const anchor = link('', lessonPath(language, target.module), `module-navigation-link ${className}`)
    anchor.append(element('span', 'navigation-label', label), element('span', 'navigation-title', target.module.title))
    nav.append(anchor)
  }
  return nav.childElementCount ? nav : null
}

function lessonView(language, entry, lesson, sectionId, entries) {
  const selections = [...lesson.sections, ...(lesson.studySets ?? [])]
  const selected = sectionId ? selections.find(({ id }) => id === sectionId) : selections[0]
  if (!selected) {
    return state('Section unavailable', 'This section is not part of the published module.', link('Back to module', lessonPath(language, entry.module), 'button'), true)
  }

  const view = element('div', 'container inner-page reader-page')
  const { module, level, unit } = entry
  view.append(crumb([
    { label: 'Courses', href: HOME },
    { label: language.name, href: coursePath(language) },
    { label: unit?.title || unit?.id || moduleName(module) },
  ]))

  const header = pageHeading(module.title, lesson.alignment?.purpose, 'reader-heading')
  header.prepend(element('p', 'module-kicker', [moduleName(module), levelName(level.id), language.name].join(' · ')))
  const counts = element('ul', 'inventory-counts')
  if (module.wordCount) counts.append(element('li', '', `${module.wordCount} canonical words`))
  if (module.expressionCount) counts.append(element('li', '', `${module.expressionCount} expressions`))
  if (module.revision) counts.append(element('li', '', `Revision ${module.revision}`))
  if (counts.childElementCount) header.append(counts)
  view.append(header)

  const grid = element('div', 'reader-layout')
  grid.append(outline(language, entry, lesson, selected))
  const reading = element('article', 'reader-main')
  const details = moduleDetails(language, entry, lesson, entries)
  if (details) reading.append(details)
  try {
    reading.append(renderLesson(lesson, {
      assetBase: contentUrl(module.assetBase).href,
      sectionId: selected.id,
      onSectionChange: (id) => { location.hash = lessonPath(language, module, id) },
    }))
  } catch {
    const error = element('p', 'inline-error', 'This section contains content that could not be displayed. You can open another section from the module outline.')
    error.setAttribute('role', 'alert')
    reading.append(error)
  }
  const nav = moduleNavigation(language, entries, entry)
  if (nav) reading.append(nav)
  grid.append(reading)
  view.append(grid)
  return view
}

async function navigate({ focus = true } = {}) {
  const requestId = ++navigation
  const route = parseRoute(location.hash)
  window.scrollTo(0, 0)
  if (focus) main.focus({ preventScroll: true })
  const current = () => requestId === navigation
  if (route.page === 'invalid') {
    display(state('Page unavailable', 'This address does not match a course or module.', link('Browse courses', HOME, 'button'), true), 'Page unavailable')
    return
  }

  if (!catalogue) display(loading('Loading courses…'))
  let data
  try {
    data = await loadCatalogue()
  } catch {
    if (current()) {
      display(state('Courses could not load', 'Check your connection and try loading the course catalogue again.', button('Try again', () => navigate()), true), 'Courses could not load')
    }
    return
  }
  if (!current()) return
  if (route.page === 'home') {
    display(homeView(data), 'Language courses')
    return
  }

  const language = data.languages.find(({ id }) => id === route.languageId)
  if (!language) {
    display(state('Course unavailable', 'This course is not in the current catalogue.', link('Browse courses', HOME, 'button'), true), 'Course unavailable')
    return
  }
  if (route.page === 'course') {
    display(courseView(language), language.name)
    return
  }

  const entries = orderedEntries(language)
  const entry = entries.find(({ module }) => module.id === route.moduleId)
  if (!entry) {
    display(state('Lesson unavailable', 'This module is not in the current course catalogue.', link('Back to course', coursePath(language), 'button'), true), 'Lesson unavailable')
    return
  }

  if (recentModule?.path !== entry.module.modulePath) display(loading('Loading lesson…'), entry.module.title)
  try {
    const lesson = await loadModule(entry.module)
    if (current()) display(lessonView(language, entry, lesson, route.sectionId, entries), entry.module.title)
  } catch {
    if (current()) {
      display(state('Lesson could not load', 'The lesson could not be retrieved. Try again or return to the course.', button('Try again', () => navigate()), true), 'Lesson could not load')
      main.querySelector('.state').append(link('Back to course', coursePath(language), 'state-link'))
    }
  }
}

document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault()
  main.focus()
})
window.addEventListener('hashchange', () => navigate())
navigate({ focus: false })

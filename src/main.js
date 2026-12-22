import './fonts.css'
import './styles.css'
import './lesson.css'
import { element } from './lesson-elements.js'
import { planLesson } from './learning.js'
import { directWork, renderPracticeList, renderStudy, renderVocabulary, workLabels } from './study.js'
import { renderWork } from './work.js'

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

let activeLesson
let activeLibrary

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

function lessonPath(language, module, section, params) {
  const path = `${coursePath(language)}/modules/${encodeURIComponent(module.id)}`
  return section ? `${path}?${new URLSearchParams({ section, ...params })}` : path
}

function parseRoute(hash) {
  if (!hash || hash === HOME) return { page: 'home' }
  const [path, search] = hash.split('?', 2)
  const match = /^#\/courses\/([^/]+)(?:\/(?:modules\/([^/]+)|(vocabulary|practice)))?$/.exec(path)
  if (!match) return { page: 'invalid' }
  try {
    const languageId = decodeURIComponent(match[1])
    if (!match[2]) return { page: 'course', languageId, tool: match[3] }
    const params = new URLSearchParams(search)
    return {
      page: 'lesson',
      languageId,
      moduleId: decodeURIComponent(match[2]),
      sectionId: params.get('section'),
      blockId: params.get('block'),
      back: params.get('back'),
      work: params.get('work'),
      from: params.get('from'),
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
  if (activeLesson?.modulePath === entry.modulePath) return Promise.resolve(activeLesson.lesson)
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

function libraryList(language, modules, tool) {
  const list = element('div', 'library-list')
  for (const module of modules) {
    const row = accordion('', 'library-module', false)
    const summary = row.firstChild
    summary.append(element('span', 'module-kind', moduleName(module)), element('span', 'module-title', module.title))
    summary.setAttribute('aria-label', module.title)
    const body = element('div', 'library-body')
    row.append(body)

    async function load() {
      const status = element('p', 'lesson-note', 'Loading…')
      status.setAttribute('role', 'status')
      body.replaceChildren(status)
      try {
        const lesson = await loadModule(module)
        const path = (section, params) => lessonPath(language, module, section, params)
        body.replaceChildren(tool === 'vocabulary'
          ? renderVocabulary(lesson, contentUrl(module.assetBase).href)
          : renderPracticeList(planLesson(lesson), path))
      } catch {
        const error = element('p', 'inline-error', 'This module could not load. ')
        error.setAttribute('role', 'alert')
        error.append(button('Try again', load))
        body.replaceChildren(error)
      }
    }
    row.addEventListener('toggle', () => {
      if (row.open && !body.hasChildNodes()) load()
    })
    list.append(row)
  }
  return list
}

const courseTools = { vocabulary: 'Vocabulary', practice: 'Practice' }

function courseView(language, tool) {
  const view = element('div', 'container inner-page')
  const trail = [{ label: 'Courses', href: HOME }]
  const groups = element('section', 'course-levels')
  if (tool) {
    trail.push({ label: language.name, href: coursePath(language) }, { label: courseTools[tool], current: true })
    view.append(crumb(trail), pageHeading(courseTools[tool]))
    groups.classList.add('course-library-view')
    groups.setAttribute('aria-label', language.name)
  } else {
    trail.push({ label: language.name, current: true })
    const nav = element('nav', 'learning-actions course-actions')
    nav.setAttribute('aria-label', 'Course resources')
    for (const [id, title] of Object.entries(courseTools)) {
      nav.append(link(title, `${coursePath(language)}/${id}`, 'button'))
    }
    view.append(crumb(trail), pageHeading(language.name, courseVarieties(language)), nav)
    const heading = element('h2', '', 'Curriculum')
    heading.id = 'curriculum-heading'
    groups.setAttribute('aria-labelledby', heading.id)
    groups.append(heading)
  }

  for (const level of language.levels) {
    const list = (modules, unit) => tool
      ? libraryList(language, modules, tool)
      : moduleList(language, modules, level, unit)
    const group = accordion(levelName(level.id), 'level-group', !tool)
    for (const unit of level.units ?? []) {
      const unitGroup = accordion(unit.title || unit.id, 'unit-group', !tool)
      unitGroup.append(list(unit.modules, unit))
      group.append(unitGroup)
    }
    if (level.modules?.length || !level.units?.length) group.append(list(level.modules ?? []))
    groups.append(group)
  }
  view.append(groups)
  return view
}

function outline(language, entry, lesson) {
  const wrapper = accordion('In this module', 'reader-outline', false)
  const nav = element('nav', 'outline-nav')
  nav.setAttribute('aria-label', 'Lesson sections')
  const sections = element('ol', 'outline-links')
  for (const section of lesson.sections) {
    const item = element('li')
    const anchor = link(section.title, lessonPath(language, entry.module, section.id))
    item.append(anchor)
    sections.append(item)
  }
  nav.append(sections)
  if (lesson.studySets?.length) {
    const sessions = accordion('Study sessions', 'study-sets', false)
    const links = element('ol', 'outline-links')
    for (const session of lesson.studySets) {
      const item = element('li')
      const anchor = link(session.title, lessonPath(language, entry.module, session.id))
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
  const details = accordion(label, 'module-details', false)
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

function lessonView(language, entry, entries, { lesson, plan, path, assetBase }) {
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
  const sidebar = outline(language, entry, lesson)
  grid.append(sidebar)
  const reading = element('article', 'reader-main')
  const details = moduleDetails(language, entry, lesson, entries)
  if (details) reading.append(details)
  const study = renderStudy(lesson, plan, path, assetBase)
  reading.append(study.node)
  const nav = moduleNavigation(language, entries, entry)
  if (nav) reading.append(nav)
  grid.append(reading)
  view.append(grid)

  function select(route) {
    for (const anchor of sidebar.querySelectorAll('a')) {
      if (route.sectionId && anchor.hash === path(route.sectionId)) {
        anchor.setAttribute('aria-current', 'location')
        const group = anchor.closest('.study-sets')
        if (group) group.open = true
      } else anchor.removeAttribute('aria-current')
    }
    return study.select(route)
  }
  return { view, select }
}

function workView(language, module, active, destination, from) {
  const { lesson, assetBase, path, plan, work } = active
  const title = workLabels[destination.kind]
  const view = element('div', 'container inner-page work-page')
  const session = plan.sessions.find(item => item.id === destination.sessionId)
  const origin = from === 'practice'
    ? ['Back to practice list', `${coursePath(language)}/practice`]
    : session && !directWork(session) && !plan.sectionReadings.has(from)
      ? ['Back to session', path(session.id)]
      : ['Back to module', path(plan.sectionReadings.has(from) ? from : destination.sectionId)]
  const back = link(...origin, 'work-return')
  back.dataset.return = ''
  const header = pageHeading(title, destination.title, 'reader-heading')
  header.prepend(element('p', 'module-kicker', module.title))
  header.append(back)
  view.append(crumb([
    { label: 'Courses', href: HOME },
    { label: language.name, href: coursePath(language) },
    { label: module.title, href: path() },
    { label: title, current: true },
  ]), header)
  if (!work.has(destination.id)) work.set(destination.id, renderWork(lesson, destination, { assetBase }))
  view.append(work.get(destination.id), back.cloneNode(true))
  return view
}

function showLesson(language, entry, entries, lesson, route) {
  const { module } = entry
  // Retain just the current module so both paths share the same attempts and open topics.
  if (activeLesson?.lesson !== lesson) {
    activeLesson = {
      lesson, modulePath: module.modulePath, plan: planLesson(lesson), work: new Map(),
      assetBase: contentUrl(module.assetBase).href,
      path: (section, params) => lessonPath(language, module, section, params),
    }
  }
  const { plan, path } = activeLesson
  const session = plan.sessions.find(({ id }) => id === route.sectionId)
  const destination = route.work
    ? plan.destinations.get(`${route.sectionId}-${route.work}`)
    : directWork(session)
  if (destination) {
    display(workView(language, module, activeLesson, destination, route.from),
      `${workLabels[destination.kind]} · ${module.title}`)
    return
  }
  if (route.work || (route.sectionId && !session && !plan.sectionReadings.has(route.sectionId))) {
    display(state('Section unavailable', 'This section is not part of the published module.',
      link('Back to module', path(), 'button'), true), module.title)
    return
  }
  activeLesson.reader ??= lessonView(language, entry, entries, activeLesson)
  const { view, select } = activeLesson.reader
  if (!view.isConnected) display(view, module.title)
  const target = select(route)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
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
    if (route.tool) {
      if (activeLibrary?.hash !== location.hash) {
        activeLibrary = { hash: location.hash, view: courseView(language, route.tool) }
      }
      display(activeLibrary.view, `${courseTools[route.tool]} · ${language.name}`)
    } else {
      activeLibrary = undefined
      display(courseView(language), language.name)
    }
    return
  }

  const entries = orderedEntries(language)
  const entry = entries.find(({ module }) => module.id === route.moduleId)
  if (!entry) {
    display(state('Lesson unavailable', 'This module is not in the current course catalogue.', link('Back to course', coursePath(language), 'button'), true), 'Lesson unavailable')
    return
  }

  if (recentModule?.path !== entry.module.modulePath && activeLesson?.modulePath !== entry.module.modulePath) {
    display(loading('Loading lesson…'), entry.module.title)
  }
  try {
    const lesson = await loadModule(entry.module)
    if (current()) showLesson(language, entry, entries, lesson, route)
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
// Store the invoking link's viewport position. An inventory opened above it can
// change the document height by thousands of pixels before the learner returns.
history.scrollRestoration = 'manual'
let pointId = 0
document.addEventListener('click', event => {
  const anchor = event.target.closest('a[href^="#/"]')
  if (!anchor || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
      event.shiftKey || event.altKey || anchor.target) return
  event.preventDefault()
  if (anchor.hasAttribute('data-return') && history.state?.fromLink) {
    history.back()
    return
  }
  if (activeLesson && anchor.matches('.module-link')) activeLesson.reader = undefined
  if (anchor.hash !== location.hash) {
    anchor.dataset.point ??= String(++pointId)
    const point = { id: anchor.dataset.point, top: anchor.getBoundingClientRect().top }
    history.replaceState({ ...history.state, point }, '')
    history.pushState({ fromLink: true }, '', anchor.hash)
  }
  navigate()
})

window.addEventListener('popstate', async event => {
  const { point } = event.state ?? {}
  const hash = location.hash
  await navigate()
  if (!point || location.hash !== hash) return
  const link = main.querySelector(`a[data-point="${point.id}"]`)
  if (!link?.getClientRects().length) return
  link.focus({ preventScroll: true })
  window.scrollBy(0, link.getBoundingClientRect().top - point.top)
})
navigate({ focus: false })

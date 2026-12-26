import './fonts.css'
import './styles.css'
import './lesson.css'
import './lesson-nav.css'
import './authored/nb-PRE_A1_U01_L01/explore.css'
import './authored/nb-PRE_A1_U01_L01/encounter.css'
import './authored/nb-PRE_A1_U01_L01/assessment.css'
import { element } from './lesson-elements.js'
import { planLesson } from './learning.js'
import { directWork, renderPracticeList, renderVocabulary, workLabels } from './study.js'
import { renderLessonMenu, sectionLabel, sessionLabel } from './lesson-menu.js'
import { lessonResume, restoreResume } from './resume.js'
import { registrations } from './registry.js'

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
let coursePages = new Map()
let displayed

const siteHeader = document.querySelector('.header-inner')

function contextualHeader(back) {
  siteHeader.querySelector('.lesson-context-link')?.remove()
  document.body.classList.toggle('has-lesson-header', Boolean(back))
  if (!back) return
  const anchor = returnLink(back, 'lesson-context-link')
  const arrow = element('span', '', '←')
  arrow.setAttribute('aria-hidden', 'true')
  anchor.prepend(arrow)
  siteHeader.prepend(anchor)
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
      resume: params.get('resume') === '1',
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

function implementationFor(entry) {
  return registrations.find(pin => pin.id === entry.id && pin.revision === entry.revision &&
    pin.hash === entry.hash)?.implementation
}

// During a rollout the browser can receive a cached catalogue from an older
// release. Apply the same edition pins before creating any course or export UI.
function availableCourses(data) {
  const languages = []
  for (const language of data.languages) {
    const levels = []
    for (const level of language.levels) {
      const units = level.units.map(unit => ({ ...unit, modules: unit.modules.filter(implementationFor) }))
        .filter(unit => unit.modules.length)
      const modules = level.modules.filter(implementationFor)
      if (units.length || modules.length) levels.push({ ...level, units, modules })
    }
    if (levels.length) languages.push({ ...language, levels })
  }
  return { ...data, languages }
}

function loadCatalogue() {
  if (catalogue) return Promise.resolve(catalogue)
  catalogueRequest ??= getJson(catalogueUrl, { cache: 'no-cache' })
    .then((data) => {
      if (data.formatVersion !== 1 || !Array.isArray(data.languages)) {
        throw new Error('Unsupported catalogue format')
      }
      catalogue = availableCourses(data)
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
  const request = fetchModule(entry).catch((error) => {
    if (recentModule?.request === request) recentModule = undefined
    throw error
  })
  recentModule = { path: entry.modulePath, request }
  return request
}

async function fetchModule(entry, options) {
  const data = await getJson(contentUrl(entry.modulePath), options)
  if (data.meta?.moduleId !== entry.id || data.meta.revision !== entry.revision ||
      !Array.isArray(data.sections) || !data.sections.length) {
    throw new Error('The published module does not match the catalogue')
  }
  if (await implementationFor(entry).validate(data) === false) throw new Error('Unsupported lesson edition')
  return data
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
  if (main.firstElementChild !== node) main.replaceChildren(node)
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

function libraryList(language, modules, tool, unit, level) {
  const list = element('div', 'library-list')
  for (const module of modules) {
    const row = accordion('', 'library-module', false)
    if (module.type === 'lesson' && unit) {
      row.dataset.moduleId = module.id
      row.dataset.levelId = level.id
      row.dataset.unitId = unit.id
    }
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

function ankiExportButton(language, view, tool) {
  const status = element('span', 'export-launch-status')
  status.setAttribute('role', 'status')
  let opening = false
  const trigger = button('Export', async () => {
    if (opening) return
    opening = true
    trigger.setAttribute('aria-busy', 'true')
    status.textContent = ''
    try {
      const { openAnkiDialog } = await import('./anki-dialog.js')
      if (!trigger.isConnected) return
      const opened = tool === 'vocabulary' ?
        [...view.querySelectorAll('.library-module[open][data-module-id]')]
          .filter(row => !row.parentElement.closest('details:not([open])')) : []
      const lessonContext = opened.length === 1 ? opened[0].dataset : undefined
      openAnkiDialog({ language, loadModule: fetchModule, levelName, trigger, lessonContext })
    } catch {
      status.textContent = 'Export could not open. Select Export to try again.'
    } finally {
      opening = false
      trigger.removeAttribute('aria-busy')
    }
  })
  trigger.classList.add('export-launch')
  const icon = element('span', 'export-launch-icon', '↓')
  icon.setAttribute('aria-hidden', 'true')
  trigger.prepend(icon)
  return [trigger, status]
}

function courseView(language, tool) {
  const view = element('div', 'container inner-page')
  const trail = [{ label: 'Courses', href: HOME }]
  const groups = element('section', 'course-levels')
  if (tool) {
    trail.push({ label: language.name, href: coursePath(language) }, { label: courseTools[tool], current: true })
    const header = pageHeading(courseTools[tool])
    if (tool === 'vocabulary') {
      header.classList.add('export-heading')
      header.append(...ankiExportButton(language, view, tool))
    }
    view.append(crumb(trail), header)
    groups.classList.add('course-library-view')
    groups.setAttribute('aria-label', language.name)
  } else {
    trail.push({ label: language.name, current: true })
    const nav = element('nav', 'learning-actions course-actions')
    nav.setAttribute('aria-label', 'Course resources')
    for (const [id, title] of Object.entries(courseTools)) {
      nav.append(link(title, `${coursePath(language)}/${id}`, 'button'))
    }
    nav.append(...ankiExportButton(language, view, tool))
    view.append(crumb(trail), pageHeading(language.name, courseVarieties(language)), nav)
    const heading = element('h2', '', 'Curriculum')
    heading.id = 'curriculum-heading'
    groups.setAttribute('aria-labelledby', heading.id)
    groups.append(heading)
  }

  for (const level of language.levels) {
    const list = (modules, unit) => tool
      ? libraryList(language, modules, tool, unit, level)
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

function returnLink({ label, href }, className) {
  const anchor = link(label, href, className)
  anchor.dataset.return = ''
  return anchor
}

function lessonTrail(language, module, path, title) {
  const trail = [
    { label: 'Courses', href: HOME },
    { label: language.name, href: coursePath(language) },
  ]
  if (title) trail.push({ label: module.title, href: path() }, { label: title, current: true })
  else trail.push({ label: module.title, current: true })
  return crumb(trail)
}

function adjacentPages(ordered, currentId, path) {
  const nav = element('nav', 'module-navigation')
  nav.setAttribute('aria-label', 'Lesson navigation')
  const index = ordered.findIndex(({ id }) => id === currentId)
  for (const [target, label, position] of [
    [ordered[index - 1], 'Previous', 'previous'], [ordered[index + 1], 'Next', 'next'],
  ]) {
    if (!target) continue
    const anchor = link('', path(target.id), `module-navigation-link ${position}`)
    anchor.append(element('span', 'navigation-label', label), element('span', 'navigation-title', target.title))
    nav.append(anchor)
  }
  return nav.childElementCount ? nav : null
}

function workPage(language, module, active, destination, route) {
  const { lesson, assetBase, path, plan, work } = active
  const title = workLabels[destination.kind]
  const view = element('div', 'container inner-page lesson-page work-page')
  const session = plan.sessions.find(item => item.id === destination.sessionId)
  const originSection = lesson.sections.find(item => item.id === route.from)
  let back = { label: 'Lesson menu', href: path() }
  if (route.from === 'practice') {
    back = { label: 'Back to practice list', href: `${coursePath(language)}/practice` }
  } else if (originSection) {
    back = { label: sectionLabel(originSection), href: path(originSection.id) }
  } else if (session && !directWork(session)) {
    back = { label: 'Back to session', href: path(session.id) }
  } else if (!session && destination.sectionId && route.from !== 'menu') {
    back = { label: 'Back to section', href: path(destination.sectionId) }
  }
  const subtitle = session ? session.title : destination.title
  const header = pageHeading(title, subtitle, 'reader-heading')
  header.prepend(element('p', 'module-kicker', module.title))
  view.append(lessonTrail(language, module, path, title), header)
  if (!work.has(destination.id)) work.set(destination.id, active.implementation.renderWork(lesson, destination, { assetBase }))
  const body = work.get(destination.id)
  view.append(body)
  const nav = session && adjacentPages(plan.sessions, session.id, path)
  if (nav) view.append(nav)
  view.append(returnLink(back, 'work-return'))
  return { view, title: `${title} · ${module.title}`, back,
    sessionId: !route.from && directWork(session) ? session.id : null,
    target: route.blockId ? Array.from(body.querySelectorAll('[id]')).find((node) => node.id === route.blockId) : null }
}

function showLesson(language, entry, entries, lesson, route) {
  const { module, level } = entry
  if (activeLesson?.lesson !== lesson) {
    activeLesson = {
      lesson, implementation: implementationFor(module), modulePath: module.modulePath, plan: planLesson(lesson),
      readings: new Map(), work: new Map(), resume: lessonResume(language.id, lesson),
      assetBase: contentUrl(module.assetBase).href,
      path: (section, params) => lessonPath(language, module, section, params),
    }
  }
  const { plan, path, assetBase, readings, resume } = activeLesson
  const session = plan.sessions.find(({ id }) => id === route.sectionId)
  const section = lesson.sections.find(({ id }) => id === route.sectionId)
  const orderedReading = session?.reading ?? plan.sectionReadings.get(section?.id)
  const legacyBlockDestination = route.blockId && !orderedReading?.includes(route.blockId)
    ? (session?.destinations ?? plan.sectionDestinations.get(section?.id))
        ?.find(({ blockIds }) => blockIds.includes(route.blockId))
    : null
  const destination = route.work
    ? plan.destinations.get(`${route.sectionId}-${route.work}`)
    : directWork(session) ?? legacyBlockDestination
  if (destination) return workPage(language, module, activeLesson, destination, {
    ...route, from: route.from ?? (legacyBlockDestination && section ? section.id : null),
  })

  if (!route.work && (section || session)) {
    const identity = session ?? section
    if (!readings.has(identity.id)) {
      const view = element('div', 'container inner-page lesson-page reading-page')
      const label = session && sessionLabel(session.title, plan.sessions.indexOf(session))
      const readingTitle = label ? `Session ${label.number} · ${label.title}` : identity.title
      const header = pageHeading(readingTitle, label?.duration, 'reader-heading')
      header.prepend(element('p', 'module-kicker', session ? module.title : `${moduleName(module)} · ${module.title}`))
      const reading = activeLesson.implementation.renderReading(lesson, plan, path, assetBase, identity.id)
      view.append(lessonTrail(language, module, path, identity.title), header, reading.node)
      const nav = adjacentPages(session ? plan.sessions : lesson.sections, identity.id, path)
      if (nav) view.append(nav)
      readings.set(identity.id, { view, reading })
    }
    const { view, reading } = readings.get(identity.id)
    let back = { label: 'Lesson menu', href: path() }
    if (section && plan.sessions.some(({ id }) => id === route.back)) {
      back = { label: 'Back to session', href: path(route.back) }
    }
    return { view, reading, back, title: identity.title, sessionId: session?.id, resume,
      blockId: route.blockId, resumeRequested: route.resume && session && resume.record?.sectionId === session.id }
  }

  if (!activeLesson.menu) {
    const view = element('div', 'container inner-page lesson-page lesson-menu-page')
    view.append(lessonTrail(language, module, path))
    const menu = renderLessonMenu({
      lesson, entry, plan, path, levelLabel: levelName(level.id), moduleLabel: moduleName(module),
      prerequisitePath(id) {
        const match = entries.find(({ module }) => module.universalId === id || module.id === id)
        return match ? { href: lessonPath(language, match.module), label: match.module.title } : null
      },
    })
    view.append(menu.node)
    const nav = moduleNavigation(language, entries, entry)
    if (nav) view.append(nav)
    activeLesson.menu = { view, updateResume: menu.updateResume }
  }
  const menu = activeLesson.menu
  menu.updateResume(resume.record)
  menu.view.querySelector('.lesson-route-notice')?.remove()
  if (route.sectionId || route.work) {
    const notice = element('p', 'lesson-route-notice', 'This destination is unavailable in the current lesson. Choose a page from the lesson menu.')
    notice.setAttribute('role', 'status')
    menu.view.prepend(notice)
  }
  return { view: menu.view, title: module.title, back: { label: language.name, href: coursePath(language) } }
}

// The current lesson and course views retain their DOM while a related page is
// open. History entries carry their own scroll and focus targets.
history.scrollRestoration = 'manual'
let key = 0
let pointId = 0
const positions = new Map()
const historyPrefix = Date.now().toString(36)

function historyEntry() {
  if (history.state?.relinguappKey) return history.state
  const entry = { relinguappKey: `${historyPrefix}-${++key}` }
  history.replaceState(entry, '')
  return entry
}

function remember(sessionId, reading) {
  if (sessionId) activeLesson.resume.save(sessionId, reading?.node)
}

function savePosition(anchor) {
  if (!displayed) return
  const { entry, page } = displayed
  remember(page.sessionId, page.reading)
  const focused = anchor ?? document.activeElement
  let point
  if (main.contains(focused) && focused !== main && focused.getClientRects().length) {
    focused.dataset.point ??= String(++pointId)
    point = { id: focused.dataset.point, top: focused.getBoundingClientRect().top }
  }
  positions.delete(entry.relinguappKey)
  positions.set(entry.relinguappKey, { x: window.scrollX, y: window.scrollY, point })
  if (positions.size > 80) positions.delete(positions.keys().next().value)
}

function headingsFocus(target) {
  if (!target) return
  if (!target.matches('a, button, summary, [tabindex]')) target.tabIndex = -1
  target.focus({ preventScroll: true })
}

function show(page, entry, { focus, restore }) {
  const previous = main.firstElementChild
  if (previous !== page.view) {
    previous?.querySelectorAll('audio, video').forEach((player) => player.pause())
  }
  contextualHeader(page.back)
  display(page.view, page.title)
  // A detached document can clamp scroll during replacement. Apply restoration
  // after the selected topic has synchronously mounted its contents.
  const target = page.blockId ? page.reading?.select(page.blockId) : page.target
  const saved = restore && positions.get(entry.relinguappKey)
  if (saved) {
    const anchor = saved.point && main.querySelector(`[data-point="${saved.point.id}"]`)
    if (anchor?.getClientRects().length) {
      window.scrollTo(saved.x, window.scrollY + anchor.getBoundingClientRect().top - saved.point.top)
      headingsFocus(anchor)
    } else {
      window.scrollTo(saved.x, saved.y)
      if (focus) main.focus({ preventScroll: true })
    }
  } else {
    window.scrollTo(0, 0)
    const resumed = page.resumeRequested ? restoreResume(page.reading, page.resume.record) : null
    if (!resumed && target) target.scrollIntoView({ block: 'start' })
    if (focus) headingsFocus(resumed ?? target ?? main.querySelector('h1') ?? main)
  }
  displayed = { entry, page }
  remember(page.sessionId, page.reading)
}

async function navigate({ focus = true, restore = false } = {}) {
  const requestId = ++navigation
  const route = parseRoute(location.hash)
  const entry = historyEntry()
  displayed = null
  const current = () => requestId === navigation
  const present = (page) => show(page, entry, { focus, restore })
  const failure = (title, description, action) =>
    present({ view: state(title, description, action, true), title })
  if (route.page === 'invalid') {
    failure('Page unavailable', 'This address does not match a course or module.', link('Browse courses', HOME, 'button'))
    return
  }

  if (!catalogue) display(loading('Loading courses…'))
  let data
  try {
    data = await loadCatalogue()
  } catch {
    if (current()) failure('Courses could not load', 'Check your connection and try loading the course catalogue again.',
      button('Try again', () => navigate()))
    return
  }
  if (!current()) return
  if (route.page === 'home') {
    present({ view: homeView(data), title: 'Language courses' })
    return
  }

  const language = data.languages.find(({ id }) => id === route.languageId)
  if (!language) {
    failure('Course unavailable', 'This course is not in the current catalogue.', link('Browse courses', HOME, 'button'))
    return
  }
  if (route.page === 'course') {
    const path = coursePath(language)
    const viewKey = route.tool ? `${path}/${route.tool}` : path
    if (!coursePages.has(viewKey)) coursePages.set(viewKey, courseView(language, route.tool))
    if (coursePages.size > 6) coursePages.delete(coursePages.keys().next().value)
    const back = route.tool ? { label: language.name, href: path } : null
    const title = route.tool ? `${courseTools[route.tool]} · ${language.name}` : language.name
    present({ view: coursePages.get(viewKey), title, back })
    return
  }

  const entries = orderedEntries(language)
  const selected = entries.find(({ module }) => module.id === route.moduleId)
  if (!selected) {
    failure('Lesson unavailable', 'This module is not in the current course catalogue.', link('Back to course', coursePath(language), 'button'))
    return
  }

  if (recentModule?.path !== selected.module.modulePath && activeLesson?.modulePath !== selected.module.modulePath) {
    display(loading('Loading lesson…'), selected.module.title)
  }
  try {
    const lesson = await loadModule(selected.module)
    if (current()) present(showLesson(language, selected, entries, lesson, route))
  } catch (error) {
    if (current()) {
      console.error('Unable to open lesson', error)
      failure('Lesson could not load', 'The lesson could not be retrieved. Try again or return to the course.',
        button('Try again', () => navigate()))
      main.querySelector('.state').append(link('Back to course', coursePath(language), 'state-link'))
    }
  }
}

function matchesParent(previousHash, targetHash) {
  if (previousHash === targetHash) return true
  if (!previousHash) return false
  const previous = parseRoute(previousHash)
  const target = parseRoute(targetHash)
  return previous.page === 'lesson' && target.page === 'lesson' &&
    previous.languageId === target.languageId && previous.moduleId === target.moduleId &&
    previous.sectionId === target.sectionId && previous.work === target.work
}

// Stop a sound when its topic is closed, or when another model starts.
main.addEventListener('toggle', ({ target }) => {
  if (target.matches('details:not([open])')) {
    target.querySelectorAll('audio, video').forEach(player => player.pause())
  }
}, true)
main.addEventListener('play', ({ target }) => {
  main.querySelectorAll('audio, video').forEach(player => {
    if (player !== target && !player.paused) player.pause()
  })
}, true)

document.querySelector('.skip-link').addEventListener('click', (event) => {
  event.preventDefault()
  main.focus()
})
document.addEventListener('click', (event) => {
  const anchor = event.target.closest('a[href^="#/"]')
  if (!anchor || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey ||
      event.shiftKey || event.altKey || anchor.target) return
  event.preventDefault()
  if (anchor.hasAttribute('data-return') && matchesParent(history.state?.parentHash, anchor.hash)) {
    history.back()
    return
  }
  savePosition(anchor)
  if (anchor.hash !== location.hash) {
    history.pushState({ relinguappKey: `${historyPrefix}-${++key}`, parentHash: location.hash }, '', anchor.hash)
  }
  navigate()
})

window.addEventListener('popstate', () => {
  savePosition()
  navigate({ restore: true })
})
window.addEventListener('pagehide', () => savePosition())
navigate({ focus: false })

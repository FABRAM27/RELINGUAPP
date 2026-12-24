import './anki-dialog.css'
import { button, element } from './lesson-elements.js'
import {
  exportCategories,
  exportCurriculum,
  prepareAnkiExport,
  serializeAnki,
  validateNoteType,
} from './anki-export.js'

let currentDialog

function choice(label, type, name, value) {
  const control = element('input')
  control.type = type
  control.name = name
  control.value = value
  const row = element('label', 'anki-choice')
  row.append(control, element('span', '', label))
  return { control, row }
}

function selectField(label) {
  const select = element('select')
  select.name = label.toLowerCase()
  const field = element('label', 'anki-field')
  field.append(element('span', '', label), select)
  return { field, select }
}

function fillSelect(select, placeholder, options, selected) {
  const empty = element('option', '', placeholder)
  empty.value = ''
  select.replaceChildren(empty, ...options.map(({ id, label }) => {
    const option = element('option', '', label)
    option.value = id
    return option
  }))
  const value = options.some(({ id }) => id === selected) ? selected : ''
  select.value = value
  select.disabled = options.length === 0
  return value
}

function detail(label, content) {
  const details = element('details', 'anki-disclosure')
  details.append(element('summary', '', label), content)
  return details
}

function count(value, noun) {
  return `${value} ${noun}${value === 1 ? '' : 's'}`
}

function categorySummary({ id, sourceCount, omitted, count: notes }) {
  if (!notes) return 'No eligible content in this selection.'
  const noun = { words: 'word', expressions: 'expression', examples: 'example' }[id]
  return [
    count(sourceCount, noun),
    omitted ? `${count(omitted, 'repeated pair')} omitted` : null,
    count(notes, 'note'),
  ].filter(Boolean).join(' · ')
}

function showPreview(container, prepared) {
  const summary = [
    prepared.scopeLabel,
    count(prepared.lessons, 'contributing lesson'),
    count(prepared.rows.length, 'note'),
    count(prepared.decks.length, 'deck'),
  ].join(' · ')
  const cards = element('div', 'anki-preview-categories')
  for (const category of prepared.categories) {
    const card = element('div', 'anki-preview-category')
    card.append(
      element('h4', '', category.label),
      element('p', 'anki-muted', categorySummary(category)),
    )
    if (category.preview) {
      const pair = element('p', 'anki-preview-pair')
      const english = element('span', '', category.preview.english)
      const target = element('span', '', category.preview.target)
      english.dir = target.dir = 'auto'
      pair.append(english, ' → ', target)
      card.append(pair)
    }
    cards.append(card)
  }
  const paths = element('ul', 'anki-detail-list')
  for (const path of prepared.decks) {
    const item = element('li', '', path)
    item.dir = 'auto'
    paths.append(item)
  }
  const information = element('div', 'anki-detail-copy')
  const repeated = prepared.categories.reduce((total, category) => total + category.omitted, 0)
  information.append(
    element('p', '', `${count(repeated, 'repeated pair')} omitted within their destination decks.`),
    element('p', '', 'The file contains text fields and Anki import metadata. Each note type’s templates determine how many cards Anki creates.'),
    element('p', '', 'In Anki, choose File → Import and open the .txt file. If the note type cannot be found, check its exact name under Tools → Manage Note Types.'),
  )
  if (prepared.rows.length) information.append(element('p', 'anki-export-filename', prepared.filename))

  container.replaceChildren(
    element('h3', '', 'Preview'),
    element('p', 'anki-preview-counts', summary),
    cards,
  )
  if (prepared.withinDeckEnglishCollisions) {
    container.append(element('p', 'anki-import-tip', 'Some English prompts have different answers within a deck. Review Anki’s duplicate settings before importing to keep the intended notes.'))
  }
  if (prepared.crossDeckEnglishCollisions) {
    container.append(element('p', 'anki-import-tip', 'Some English prompts appear in more than one deck. Review “Note type and deck” as the match scope to keep separate notes across decks.'))
  }
  if (prepared.decks.length) container.append(detail('View deck paths', paths))
  container.append(detail('Export details', information))
  container.hidden = false
}

export function openAnkiDialog({ language, loadModule, levelName, trigger, lessonContext }) {
  if (currentDialog?.open || !trigger.isConnected) return

  const curriculum = exportCurriculum(language)
  const origin = { x: window.scrollX, y: window.scrollY }
  const dialog = element('dialog', 'anki-dialog')
  dialog.setAttribute('aria-labelledby', 'anki-dialog-title')
  dialog.setAttribute('aria-describedby', 'anki-course-name')
  const heading = element('h2', '', 'Export to Anki')
  heading.id = 'anki-dialog-title'
  const courseName = element('p', 'anki-muted', language.name)
  courseName.id = 'anki-course-name'
  courseName.dir = 'auto'
  const form = element('form', 'anki-form')

  const types = element('fieldset', 'anki-fieldset')
  types.append(element('legend', '', 'What would you like to export?'))
  const typeChoices = exportCategories.map(({ id, label }) => {
    const { control, row } = choice(label, 'checkbox', 'category', id)
    types.append(row)
    return control
  })
  typeChoices[0].autofocus = true
  const toggle = button('Select all', () => {
    const selectAll = !typeChoices.every(input => input.checked)
    for (const input of typeChoices) input.checked = selectAll
    refresh()
  }, 'anki-inline-button')
  types.append(toggle)

  const instruction = element('p', 'anki-muted anki-selection-instruction', 'Select at least one content type.')
  const sources = element('fieldset', 'anki-fieldset anki-source-fieldset')
  sources.append(element('legend', '', 'Where should the content come from?'))
  const scopeChoices = [['lesson', 'Lesson'], ['unit', 'Unit'], ['course', 'Entire course']].map(([id, label]) => {
    const { control, row } = choice(label, 'radio', 'scope', id)
    sources.append(row)
    return control
  })
  const level = selectField('Level')
  const unit = selectField('Unit')
  const lesson = selectField('Lesson')
  const locationFields = element('div', 'anki-location-fields')
  locationFields.append(level.field, unit.field, lesson.field)
  sources.append(locationFields)

  const noteType = element('textarea')
  noteType.rows = 1
  noteType.required = true
  noteType.id = 'anki-note-type'
  noteType.name = 'noteType'
  noteType.placeholder = 'Basic'
  noteType.spellcheck = false
  noteType.autocomplete = 'off'
  noteType.setAttribute('aria-describedby', 'anki-note-help anki-note-error')
  const noteLabel = element('label', '', 'Anki note type')
  noteLabel.htmlFor = noteType.id
  const noteHelp = element('p', 'anki-muted', 'Enter the name exactly as it appears in Anki. The first two fields should be English and the language you’re learning. Your Anki template controls pronunciation and playback.')
  noteHelp.id = 'anki-note-help'
  const noteError = element('p', 'anki-note-error')
  noteError.id = 'anki-note-error'
  noteError.setAttribute('role', 'status')
  const noteField = element('div', 'anki-field anki-note-field')
  noteField.append(noteLabel, noteType, noteHelp, noteError)

  const preview = element('section', 'anki-preview')
  preview.hidden = true
  preview.setAttribute('aria-label', 'Export preview')
  const status = element('p', 'anki-export-status anki-muted')
  status.setAttribute('role', 'status')
  const retry = button('Try again', () => refresh(), 'button secondary')
  retry.hidden = true
  const cancel = button('Cancel', () => dialog.close(), 'button secondary')
  const download = element('button', 'button', 'Download .txt')
  download.type = 'submit'
  const actions = element('div', 'anki-actions')
  actions.append(cancel, download)
  form.append(types, instruction, sources, noteField, status, retry, preview, actions)
  dialog.append(heading, courseName, form)

  let activeRequest
  let prepared
  let noteTouched = false
  let downloading = false
  const loaded = new Map()

  function syncLocations({ levelId, unitId, moduleId } = {}) {
    fillSelect(level.select, 'Choose a level',
      curriculum.map(current => ({ id: current.id, label: levelName(current.id) })), levelId)
    const units = curriculum.find(current => current.id === level.select.value)?.units ?? []
    fillSelect(unit.select, units.length ? 'Choose a unit' : 'Choose a level first',
      units.map(current => ({ id: current.id, label: current.title || current.id })), unitId)
    const modules = units.find(current => current.id === unit.select.value)?.modules ?? []
    fillSelect(lesson.select, modules.length ? 'Choose a lesson' : 'Choose a unit first',
      modules.map(current => ({ id: current.id, label: current.title })), moduleId)
  }

  function readNoteType() {
    try {
      const valid = validateNoteType(noteType.value)
      noteError.textContent = ''
      noteType.removeAttribute('aria-invalid')
      return valid
    } catch (error) {
      if (noteTouched) {
        noteError.textContent = error.message
        noteType.setAttribute('aria-invalid', 'true')
      }
      return null
    }
  }

  function updateDownload() {
    const note = readNoteType()
    download.disabled = !prepared?.rows.length || !note || downloading
    return note
  }

  async function readLesson(entry, { signal }) {
    if (loaded.has(entry.modulePath)) return loaded.get(entry.modulePath)
    const data = await loadModule(entry, { signal })
    signal?.throwIfAborted()
    loaded.set(entry.modulePath, data)
    return data
  }

  async function refresh() {
    activeRequest?.abort()
    activeRequest = undefined
    prepared = undefined
    preview.replaceChildren()
    preview.hidden = true
    status.textContent = ''
    status.classList.remove('anki-error')
    retry.hidden = true
    updateDownload()

    const selected = typeChoices.filter(input => input.checked).map(input => input.value)
    const hasTypes = selected.length > 0
    toggle.textContent = selected.length === typeChoices.length ? 'Clear selection' : 'Select all'
    instruction.hidden = hasTypes
    sources.hidden = !hasTypes
    download.hidden = !hasTypes

    const scope = scopeChoices.find(input => input.checked)?.value
    noteField.hidden = !hasTypes || !scope
    if (!hasTypes) return

    locationFields.hidden = !scope || scope === 'course'
    lesson.field.hidden = scope !== 'lesson'
    const levelId = level.select.value
    const unitId = unit.select.value
    const moduleId = lesson.select.value
    if (!curriculum.length) {
      status.textContent = 'This course has no published lessons to export.'
      return
    }
    if (!scope) return
    if (scope !== 'course' && (!levelId || !unitId || (scope === 'lesson' && !moduleId))) return

    const controller = new AbortController()
    activeRequest = controller
    status.textContent = 'Preparing lessons…'
    try {
      const result = await prepareAnkiExport({
        language, scope, levelId, unitId, moduleId, types: selected,
        loadModule: readLesson,
        signal: controller.signal,
        onProgress(completed, total) {
          if (activeRequest === controller) status.textContent = `Preparing ${completed} of ${total} lessons`
        },
      })
      if (activeRequest !== controller) return
      showPreview(preview, result)
      prepared = result
      status.textContent = result.rows.length ? '' : 'No eligible notes to export.'
      updateDownload()
    } catch (error) {
      if (activeRequest !== controller) return
      // A retry re-reads the publication records, including a module that loaded
      // successfully but failed the export's record checks.
      loaded.clear()
      status.textContent = error.message || 'The selection could not be prepared.'
      status.classList.add('anki-error')
      retry.hidden = false
    } finally {
      if (activeRequest === controller) activeRequest = undefined
    }
  }

  types.addEventListener('change', refresh)
  for (const input of scopeChoices) input.addEventListener('change', refresh)
  for (const field of [level, unit, lesson]) {
    field.select.addEventListener('change', () => {
      if (field !== lesson) syncLocations({
        levelId: level.select.value, unitId: unit.select.value, moduleId: lesson.select.value,
      })
      refresh()
    })
  }
  noteType.addEventListener('input', () => {
    noteTouched = true
    updateDownload()
  })
  noteType.addEventListener('blur', () => {
    noteTouched = true
    updateDownload()
  })

  form.addEventListener('submit', event => {
    event.preventDefault()
    noteTouched = true
    const exactName = updateDownload()
    if (download.disabled || !exactName) return
    downloading = true
    updateDownload()
    const file = new Blob([serializeAnki(prepared, exactName)], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const anchor = element('a')
    anchor.href = url
    anchor.download = prepared.filename
    dialog.append(anchor)
    try {
      anchor.click()
      dialog.close()
    } finally {
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    }
  })

  const viewport = window.visualViewport
  function fitViewport() {
    if (!viewport) return
    dialog.style.setProperty('--anki-viewport-height', `${viewport.height}px`)
    const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
    dialog.style.setProperty('--anki-keyboard-inset', `${inset}px`)
  }
  const close = () => dialog.close()
  function cleanUp() {
    activeRequest?.abort()
    activeRequest = undefined
    loaded.clear()
    viewport?.removeEventListener('resize', fitViewport)
    viewport?.removeEventListener('scroll', fitViewport)
    window.removeEventListener('popstate', close)
    window.removeEventListener('hashchange', close)
    dialog.remove()
    if (currentDialog !== dialog) return
    currentDialog = undefined
    if (trigger.isConnected) {
      trigger.focus({ preventScroll: true })
      window.scrollTo(origin.x, origin.y)
    }
  }
  dialog.addEventListener('close', cleanUp, { once: true })
  viewport?.addEventListener('resize', fitViewport)
  viewport?.addEventListener('scroll', fitViewport)
  window.addEventListener('popstate', close)
  window.addEventListener('hashchange', close)

  syncLocations(lessonContext)
  scopeChoices[0].checked = Boolean(lesson.select.value)
  refresh()
  currentDialog = dialog
  document.body.append(dialog)
  fitViewport()
  dialog.showModal()
}

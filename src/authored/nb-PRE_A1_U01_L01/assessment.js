import { button, element, list, note } from '../../lesson-elements.js'
import { renderWork as sharedWork } from '../../work.js'

// b-0071 allows a first play and two replays. During the attempt there is
// no seek bar. Pausing and resuming a clip use the same play.
function listeningDecision(figure, controls) {
  const audio = figure.querySelector('audio')
  const choices = controls.querySelectorAll('input[type=radio]')
  for (const choice of choices) choice.disabled = true
  if (!audio) return

  const limit = 3
  let plays = 0
  let released = false
  const counter = note('Listen first to choose an answer.')
  counter.setAttribute('role', 'status')
  const play = button('Play clip', async () => {
    if (!audio.paused) {
      audio.pause()
      return
    }
    try {
      await audio.play()
    } catch (error) {
      if (error.name !== 'AbortError') {
        counter.textContent = 'If you can’t hear the clip, mark it unassessed.'
        play.disabled = Boolean(audio.error)
      }
    }
  })
  audio.controls = false
  const transport = element('div', 'nb-check-transport')
  transport.append(play, counter)
  figure.append(transport)
  audio.addEventListener('play', () => {
    play.textContent = 'Pause clip'
    counter.textContent = `Play ${plays + 1} of ${limit}`
  })
  audio.addEventListener('pause', () => {
    if (!audio.ended) play.textContent = 'Resume clip'
  })
  audio.addEventListener('ended', () => {
    if (released) return
    ++plays
    for (const choice of choices) choice.disabled = false
    play.disabled = plays >= limit
    play.textContent = play.disabled ? 'Play limit reached' : 'Replay clip'
    counter.textContent = `${plays} of ${limit} plays used`
  })

  return () => {
    released = true
    audio.pause()
    transport.remove()
    // The delayed transcript and ordinary player are now reading and review aids.
    audio.controls = true
  }
}

function prepareQuestion(question, controls, stimuli) {
  if (stimuli.length) return listeningDecision(stimuli[0], controls)
  if (question.id === 'q-0185') {
    controls.querySelector('textarea').rows = 4
    const label = element('label', 'lesson-pick', 'Typing assistance')
    const help = element('select')
    for (const option of ['Unrecorded', 'I typed independently', 'I received help']) {
      help.append(element('option', '', option))
    }
    label.append(help)
    controls.append(label)
  }
}

function receptionResult(profile, criterion) {
  const { correct, observed, unassessed, score, maximum } = profile
  const byMode = (listens) => {
    const mode = question => Boolean(question.resourceIds.length) === listens
    const total = observed.filter(mode).length
    return total ? `${correct.filter(mode).length}/${total}` : 'unassessed'
  }
  const judgement = unassessed ? `${unassessed} unassessed · Decision open`
    : correct.length >= criterion.minimumCorrect ? 'Threshold reached' : 'Review needed'
  return `${score}/${maximum} · ${judgement}. Reading ${byMode(false)} · Listening ${byMode(true)}`
}

function jump(node) {
  node.tabIndex = -1
  node.focus({ preventScroll: true })
  node.scrollIntoView({ block: 'start' })
}

const tasks = {
  'a-0025': ['Reading and listening', 'Ten decisions'],
  'a-0026': ['Partner exchange', 'Greeting, identity and repair'],
  'a-0027': ['Writing sample', 'Copy three labels'],
  'a-0028': ['Reading and listening', 'Ten new decisions'],
  'a-0029': ['Partner exchange', 'A changed encounter'],
}

export function renderWork(lesson, destination, { assetBase }) {
  if (destination.kind !== 'assessment') return sharedWork(lesson, destination, { assetBase })

  const { assessment } = lesson
  const summary = element('section', 'lesson-block nb-check-summary')
  summary.setAttribute('aria-label', 'Check summary')
  summary.append(
    element('h2', '', 'Initial check'),
    note('Read the conditions below before you start. Keep vocabulary and transcripts closed.'),
  )
  const rows = new Map()

  // Only released blocks reach this hook. The shared activity engine owns
  // all submission boundaries, answers and unlock conditions.
  function onBlock(entry, block) {
    if (entry.blockId === 'b-0071') block.append(list(assessment.limitations))
    if (entry.blockId === 'b-0075') {
      block.append(list(assessment.remediation))
      summary.append(element('h2', '', 'Optional retry'))
    }
    if (entry.blockId === 'b-0078') {
      const general = assessment.criteria.filter(item => !item.activityIds.length)
      block.append(list([...assessment.review, ...general.map(item => item.description)]))
    }
    for (const id of entry.activityIds ?? []) {
      const [title, instruction] = tasks[id]
      const status = element('span', 'nb-check-status', instruction)
      const row = button(title, () => jump(block), 'nb-check-row')
      const arrow = element('span', '', '→')
      arrow.setAttribute('aria-hidden', 'true')
      row.append(status, arrow)
      row.dataset.check = id
      summary.append(row)
      const back = button('Back to check summary', () => jump(summary))
      block.append(back)
      rows.set(id, { status, back })
    }
  }

  function onSubmitted(activity, profile) {
    const { status, back } = rows.get(activity.id)
    const criterion = assessment.criteria.find(item => item.activityIds.includes(activity.id))
    let result
    if (profile.observed) result = receptionResult(profile, criterion)
    else if (profile.unassessed) result = 'Unassessed · No observable evidence'
    else result = activity.requiresObservation ? 'Use the observer’s judgement' : 'Review the writing sample'
    status.textContent = result
    const review = element('p', 'nb-check-result', result)
    back.before(review)
    jump(review)
  }

  const assessmentView = { prepareQuestion, onBlock, onSubmitted }
  const node = sharedWork(lesson, destination, { assetBase, assessmentView })
  node.classList.add('nb-check')
  node.prepend(summary)
  return node
}

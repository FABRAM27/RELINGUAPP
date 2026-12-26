import { button, element, media, tagged } from '../../lesson-elements.js'

// ex-0058 is a different way through turn four, not an eighth turn. The
// remaining examples in b-0031 are independent models, some with other names.
const responseCues = {
  'ex-0052': 'Greet your partner and give your name.',
  'ex-0054': 'Your partner spoke too quickly. Signal the problem and ask for slower speech.',
  'ex-0056': 'You understood this time. Say so and explain that you are learning Norwegian.',
}
const alternate = 'ex-0058'
const phrases = {
  'ex-0054': ['nb_FORM_000068', 'nb_FORM_000067'],
  'ex-0057': ['nb_FORM_000065'],
  'ex-0058': ['nb_FORM_000066'],
}

export function validateRehearsal(context) {
  const ids = context.blocks.get('b-0031').data.exampleIds
  const turns = ids.slice(0, ids.indexOf(alternate)).map(id => context.examples.get(id))
  if (turns.map(turn => turn.speaker).join('') !== 'ABABABA' ||
      turns.filter(turn => turn.speaker === 'B').map(turn => turn.id).join() !== Object.keys(responseCues).join()) {
    throw new Error('The roles or sequence of the first meeting changed')
  }
  for (const [id, forms] of Object.entries(phrases)) {
    const spoken = forms.map(formId => {
      const form = context.forms.get(formId)
      const clip = context.resources.get(form.resourceIds[0])
      if (!clip?.accessibility.startsWith(`Transcript: ${form.representation.value} `)) {
        throw new Error(`Missing pronunciation model for ${formId}`)
      }
      return form.representation.value
    })
    if (spoken.join(' ') !== context.examples.get(id).target.value) throw new Error(`Check the phrases for ${id}`)
  }
}

export function rehearsal(context, heading) {
  const block = context.blocks.get('b-0031')
  const scene = element('section', 'nb-explore nb-rehearsal')
  scene.dataset.explore = 'rehearsal'
  const turns = block.data.exampleIds.slice(0, block.data.exampleIds.indexOf(alternate))
    .map(id => context.examples.get(id))
  const header = element('div', 'nb-turn-header')
  const counter = element('span', 'nb-label')
  counter.setAttribute('role', 'status')
  header.append(element(heading, '', 'You are Speaker B'), counter)
  const stage = element('div', 'nb-scene')
  const controls = element('div', 'nb-turn-controls')
  const previous = button('Previous turn', () => show(index - 1))
  const restart = button('Start over', () => {
    drafts.clear()
    show(0)
  })
  const next = button('Next turn', () => show(index + 1))
  controls.append(previous, next, restart)
  scene.append(header, element('p', '', 'Say or type your replies, then compare them with a model. This rehearsal is ungraded.'), stage, controls)

  let index = 0
  const drafts = new Map()
  function line(example, label) {
    const item = element('div', 'nb-model nb-line')
    item.dataset.turn = example.id
    item.append(element('strong', 'nb-speaker', label ?? `Speaker ${example.speaker}`),
      tagged(example.target, 'p', 'nb-word'))
    const translation = element('details', 'nb-translation')
    translation.append(element('summary', '', 'English and context'),
      element('p', '', example.english), element('p', 'lesson-note', example.context))
    item.append(translation)
    // These lines have no attached dialogue audio. Only offer exact phrase
    // models from the inventory. Listening stimuli stay inside their tasks.
    for (const id of phrases[example.id] ?? []) {
      const form = context.forms.get(id)
      for (const resourceId of form.resourceIds) {
        const recording = media(context, resourceId)
        recording.querySelector('figcaption').replaceChildren('Listen · ', tagged(form.representation))
        recording.querySelector('audio').setAttribute('aria-label', `Listen to ${form.representation.value}`)
        item.append(recording)
      }
    }
    return item
  }

  function show(position, focus = true) {
    index = position
    const example = turns[index]
    const cue = responseCues[example.id]
    stage.querySelectorAll('audio').forEach(player => player.pause())
    stage.replaceChildren()
    counter.textContent = `Turn ${index + 1} of ${turns.length}`
    previous.disabled = index === 0
    next.hidden = index === turns.length - 1
    const prompt = line(cue ? turns[index - 1] : example)
    stage.append(prompt)
    if (cue) {
      const response = element('div', 'nb-model nb-response')
      const input = element('textarea', 'lesson-response-field')
      input.rows = 2
      input.lang = 'nb'
      input.dir = 'auto'
      input.autocomplete = 'off'
      input.value = drafts.get(example.id) ?? ''
      input.addEventListener('input', () => drafts.set(example.id, input.value))
      const label = element('label', 'lesson-response')
      label.append(element('strong', 'nb-speaker', 'Your turn · B'), cue, input)
      input.placeholder = 'Optional written reply'
      const compare = button('Show model', () => {
        const model = line(example, 'Speaker B · Model')
        compare.replaceWith(model)
        if (example.id === 'ex-0054') {
          const alternative = element('details', 'nb-alternate')
          alternative.append(element('summary', '', 'What if you only heard part of it?'),
            line(context.examples.get(alternate), 'Speaker B · Ask for repetition'))
          response.append(alternative)
        }
        focusLine(model)
      })
      response.append(label, compare)
      stage.append(response)
    }
    if (focus) focusLine(prompt)
  }

  function focusLine(line) {
    line.tabIndex = -1
    line.focus({ preventScroll: true })
    line.scrollIntoView({ block: 'nearest' })
  }

  show(0, false)
  return scene
}

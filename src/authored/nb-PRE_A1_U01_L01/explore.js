import { button, element, media, tagged } from '../../lesson-elements.js'

const vowelForms = ['nb_FORM_000059', 'nb_FORM_000002', 'nb_FORM_000028']

// Each pair names a specific article + noun from b-0017 and the form ledger.
// An ending is never inferred from the spelling of another noun.
function nounPairs(context) {
  const form = id => context.forms.get(id).representation.value
  const meaning = id => context.inventory.words.find(item => item.id === id).headword
  return [
    { phrase: form('nb_FORM_000047'), ending: form('nb_FORM_000075'), meaning: meaning('W000044') },
    { phrase: form('nb_FORM_000045'), ending: form('nb_FORM_000073'), meaning: meaning('W000042') },
    {
      phrase: form('nb_FORM_000054'), ending: form('nb_FORM_000073'), meaning: meaning('W000051'),
      alternative: { article: form('nb_FORM_000071'), ending: form('nb_FORM_000074') },
    },
  ]
}

export function validateExplorations(context) {
  const rows = context.blocks.get('b-0025').data.rows
  if (rows.map(([letter]) => letter.value).join() !== 'y,u,ø') throw new Error('Check the vowel chart positions')
  for (const [index, [letter, , , example]] of rows.entries()) {
    const { representation, resourceIds } = context.forms.get(vowelForms[index])
    const clip = context.resources.get(resourceIds[0])
    if (!example.value.includes(letter.value) || representation.value.split(' ').at(-1) !== example.value ||
        clip?.type !== 'pronunciation' || !clip.accessibility.startsWith(`Transcript: ${representation.value} `)) {
      throw new Error(`Check the recording and vowel in ${example.value}`)
    }
  }
  const [speaker, listener] = ['nb_FORM_000001', 'nb_FORM_000002'].map(id => context.forms.get(id).representation.value)
  if (speaker !== 'jeg' || listener !== 'du') throw new Error('Check speaker and listener forms')
  const [subject, verb, negative] = context.blocks.get('b-0024').data.nodes.map(node => node.label.value)
  if (context.examples.get('ex-0131').target.value !== `${subject} ${verb}.` ||
      context.examples.get('ex-0102').target.value !== `${subject} ${verb} ${negative}.` ||
      context.examples.get('ex-0103').target.value !== `Hun er ${negative} klar.`) {
    throw new Error('Check the finite verb diagram against the examples')
  }
  const text = context.blocks.get('b-0017').data.markdown.value
  for (const { phrase, ending, alternative } of nounPairs(context)) {
    const noun = phrase.split(' ')[1]
    const pattern = `${phrase} → ${noun}${ending.slice(1)}`
    const matches = alternative
      ? context.forms.get('nb_FORM_000054').grammar.includes(`${phrase}, definite ${noun}${ending.slice(1)}`) &&
        text.includes(`${alternative.article} ${noun} → ${noun}${alternative.ending.slice(1)}`)
      : text.includes(pattern)
    if (!matches) throw new Error(`Check the accepted noun forms for ${noun}`)
  }
}

function panel(kind, heading, title, prompt) {
  const section = element('section', 'nb-explore')
  section.dataset.explore = kind
  section.append(element(heading, '', title))
  if (prompt) section.append(element('p', '', prompt))
  return section
}

function model() {
  const box = element('div', 'nb-model')
  box.setAttribute('role', 'status')
  box.setAttribute('aria-atomic', 'true')
  return box
}

function norwegian(value, tag = 'strong') {
  return tagged({ lang: 'nb', value }, tag)
}

function options(label, choices, choose) {
  const group = element('div', 'nb-choices')
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', label)
  function select(index) {
    for (const [i, item] of choices.entries()) item.setAttribute('aria-pressed', String(i === index))
    choose(index)
  }
  choices.forEach((item, i) => item.addEventListener('click', () => select(i)))
  group.append(...choices)
  select(0)
  return group
}

function arrow(direction) {
  const node = element('span', 'nb-arrow', direction)
  node.setAttribute('aria-hidden', 'true')
  return node
}

export function roles(context, heading = 'h3') {
  const section = panel('roles', heading, 'Ada and Bo take turns')
  const box = model()
  const people = element('div', 'nb-pair')
  const explanation = element('p')
  const speaker = context.forms.get('nb_FORM_000001').representation
  const listener = context.forms.get('nb_FORM_000002').representation
  let adaSpeaks = true

  function person(name, speaking) {
    const column = element('div', 'nb-person')
    column.append(element('strong', '', name), element('span', 'nb-label', speaking ? 'Speaker' : 'Listener'),
      tagged(speaking ? speaker : listener, 'span', 'nb-word'))
    return column
  }
  function show() {
    people.replaceChildren(person('Ada', adaSpeaks), arrow(adaSpeaks ? '→' : '←'), person('Bo', !adaSpeaks))
    explanation.replaceChildren(adaSpeaks ? 'Ada' : 'Bo', ' says ', tagged(speaker, 'strong'),
      adaSpeaks ? ' (“I”) for herself and ' : ' (“I”) for himself and ',
      tagged(listener, 'strong'), ' (“you”) for ', adaSpeaks ? 'Bo.' : 'Ada.')
  }
  show()
  box.append(people, explanation)
  section.append(box, button('Switch speaker', () => {
    adaSpeaks = !adaSpeaks
    show()
  }))
  return section
}

// The coordinates reproduce the distinctions in b-0025. Each clip is a whole
// word model, including the infinitive marker in the recording of å høre.
export function vowels(context, heading = 'h3') {
  const section = panel('vowels', heading, 'Compare the vowels', 'Choose a long vowel. Keep your lips rounded as you move your tongue.')
  const rows = context.blocks.get('b-0025').data.rows
  const positions = ['high and front', 'high and central', 'mid and front']
  const choices = rows.map(([letter, sound], index) => {
    const choice = button(tagged(letter, 'strong'))
    choice.append(tagged(sound, 'span'), element('span', 'nb-position', positions[index]))
    choice.setAttribute('aria-label', `${letter.value}, ${positions[index]}`)
    return choice
  })
  const guide = model()
  const recording = element('div')
  const chart = options('Tongue position', choices, index => {
    const [letter, , guidance] = rows[index]
    const { representation, formGuidance, resourceIds } = context.forms.get(vowelForms[index])
    const [start, end] = representation.value.split(letter.value)
    const word = tagged({ ...representation, value: start }, 'span', 'nb-word')
    word.append(element('mark', '', letter.value), end)
    guide.replaceChildren(word, element('span', 'nb-ipa', formGuidance), tagged(guidance, 'p'))
    recording.querySelector('audio')?.pause()
    const clip = media(context, resourceIds[0])
    clip.querySelector('audio')?.setAttribute('aria-label', `Listen to ${representation.value}`)
    recording.replaceChildren(clip)
  })
  chart.classList.add('nb-vowel-chart')
  function axis(text) {
    const label = element('span', 'nb-label', text)
    label.setAttribute('aria-hidden', 'true')
    return label
  }
  chart.prepend(axis('Tongue'), axis('Front'), axis('Center'), axis('High'))
  choices[2].before(axis('Mid'))
  const comparison = element('div', 'nb-vowels')
  comparison.append(chart, guide)
  section.append(comparison, recording)
  return section
}

export function negation(context, heading = 'h3') {
  const { nodes } = context.blocks.get('b-0024').data
  const [subject, verb, negative] = nodes.map(node => node.label.value)
  const title = document.createDocumentFragment()
  title.append('Where does ', norwegian(negative, 'span'), ' go?')
  const section = panel('negation', heading, title, 'Choose a statement and try making it negative.')
  const box = model()
  const examples = [
    { positive: `${subject} ${verb}`, english: context.examples.get('ex-0131').english, negative: context.examples.get('ex-0102') },
    { positive: 'Hun er klar', english: 'She is ready.', negative: context.examples.get('ex-0103') },
  ]
  let selected
  let added = false
  const toggle = button('', () => {
    added = !added
    show()
  })
  function show() {
    const text = added ? selected.negative.target.value : `${selected.positive}.`
    const [who, finite, ...rest] = text.slice(0, -1).split(' ')
    const sentence = norwegian(`${who} `, 'p')
    sentence.className = 'nb-word'
    sentence.append(element('mark', '', finite))
    if (added) sentence.append(' ', element('ins', '', rest.shift()))
    if (rest.length) sentence.append(' ', rest.join(' '))
    sentence.append('.')
    const hint = element('p', 'nb-caption', 'The finite verb ')
    hint.append(norwegian(finite), added ? ' stays second, with ' : ' stays second. Add ', norwegian(negative), ' right after it.')
    box.replaceChildren(sentence, element('p', '', added ? selected.negative.english : selected.english), hint)
    toggle.replaceChildren(added ? 'Remove ' : 'Add ', norwegian(negative))
  }
  const choices = options('Statement', examples.map(({ positive }) => button(norwegian(positive))), index => {
    selected = examples[index]
    added = false
    show()
  })
  section.append(choices, box, toggle)
  return section
}

export function nouns(context, heading = 'h3') {
  const section = panel('nouns', heading, 'From a word to the word', 'Choose a noun. Compare its article with its definite ending.')
  const box = model()
  const pairs = nounPairs(context)
  function pair(article, noun, ending, meaning) {
    const line = element('div', 'nb-pair')
    const indefinite = norwegian('', 'span')
    indefinite.append(element('mark', '', article), ' ', noun)
    const definite = norwegian(noun, 'span')
    definite.append(element('mark', '', ending.slice(1)))
    const column = (value, description) => {
      const cell = element('div')
      value.className = 'nb-word'
      cell.append(value, element('span', 'nb-label', description))
      return cell
    }
    line.append(column(indefinite, `a ${meaning}`), arrow('→'), column(definite, `the ${meaning}`))
    return line
  }
  const choices = pairs.map(({ phrase }) => button(norwegian(phrase.split(' ')[1])))
  section.append(options('Noun', choices, index => {
    const { phrase, ending, meaning, alternative } = pairs[index]
    const [article, noun] = phrase.split(' ')
    const hint = element('p')
    if (alternative) {
      hint.append('Both pairs are standard in Bokmål. This lesson uses ', norwegian(phrase), '.')
      box.replaceChildren(pair(article, noun, ending, meaning),
        pair(alternative.article, noun, alternative.ending, meaning), hint)
    } else {
      hint.append('Here the article ', norwegian(article), ' drops away. Add ', norwegian(ending),
        ' to ', norwegian(noun), ' to refer to a specific ', meaning, '.')
      box.replaceChildren(pair(article, noun, ending, meaning), hint)
    }
  }), box)
  return section
}

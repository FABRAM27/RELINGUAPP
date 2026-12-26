import { button, element, media, note, prose } from '../../lesson-elements.js'
import { roles, vowels, negation, nouns } from './explore.js'
import { rehearsal } from './rehearsal.js'

// Start a new paragraph at a change of idea and emphasize the forms under
// discussion. The words on both sides of each break come from the source.
const passages = {
  'b-0004': [['A referent', 'Number distinguishes', 'For a place'], ['jeg', 'du', 'vi', 'han', 'hun', 'den', 'det', 'de', 'her', 'der']],
  'b-0005': [['In Jeg leser', 'A complement', 'A zero copula'], ['Jeg leser teksten', 'Jeg er Jefferson', 'er']],
  'b-0006': [['Ja and nei', 'The words hvem', 'Jo is extra'], ['Ja', 'nei', 'Ikke', 'hvem', 'hva', 'hvor', 'Jo']],
  'b-0007': [['A verb expresses', 'A conjunction'], ['et ord', 'jeg', 'å lære', 'riktig', 'her', 'ikke', 'se på']],
  'b-0008': [['Stress is', 'In many stressed', 'Many Norwegian'], ['lære', 'lese', 'lytte', 'snakke', 'ikke']],
  'b-0009': [['A, E, I', 'On the message', 'Start using repair'], ['«Hei!»']],
  'b-0010': [['If a message', 'End with'], ['Hei!', 'Jeg er', 'Jeg forstår ikke', 'Si det igjen, er du snill', 'Saktere, er du snill', 'Ha det!']],
  'b-0011': [['For a Spanish', 'For /æː/', 'Compare jeg', 'Compare lese'], ['jeg', 'nei', 'hei', 'lese', 'lytte']],
  'b-0012': [['Du works', 'Spanish often', 'An already introduced'], ['Jeg lærer', 'Vi lærer', 'Du forstår', 'De skriver']],
  'b-0013': [['Often the written', 'Spanish changes', 'A finite verb'], ['snakker', 'leser', 'skriver', 'lærer', 'er', 'gjør', 'vet', 'spør']],
  'b-0014': [['Det er riktig'], ['Jeg er Jefferson', 'Jeg er klar', 'Hun er her', 'De er der', 'Det er riktig']],
  'b-0015': [['The finite verb', 'In a simple subject-first', 'Spanish No'], ['Jeg forstår ikke', 'Jeg forstår', 'Hun er ikke klar', 'Hun er klar', 'ikke']],
  'b-0016': [['You can answer', 'For an information', 'Hvem?', 'Some questions'], ['Forstår du?', 'Skriver hun?', 'Snakker de?', 'Hvem?', 'Hva?', 'Hvor?', 'Hvem snakker?']],
  'b-0017': [['Use en stemme', 'The indefinite form', 'Compare en person', 'The paired feminine'], ['en person', 'et ord', 'ei betydning', 'en betydning', 'personen', 'ordet', 'betydninga']],
  'b-0018': [['Imagine the speaker', 'In these noun phrases', 'In Jeg leser', 'A spoken stress'], ['dette ordet her', 'det ordet der', 'denne personen', 'disse ordene']],
  'b-0019': [['Høre is', 'Se means', 'Vite takes', 'For a written'], ['Si', 'Snakke', 'Høre', 'lytte', 'Se på', 'Se', 'Vite', 'kjenne', 'Spørre', 'svare']],
  'b-0020': [['Tydelig describes', 'Klar signals', 'Riktig means'], ['samme', 'forskjellig', 'Tydelig', 'Langsom', 'Klar', 'Grunnleggende', 'Riktig']],
  'b-0021': [['Use på', 'Use jo', 'In the supplied'], ['se på', 'lytte til', 'meg', 'jo', 'Lytt!', 'Si det igjen!']],
}

function readingText(block) {
  const [breaks, forms] = passages[block.id]
  const { markdown } = block.data
  let value = markdown.value
  for (const start of breaks) value = value.replace(' ' + start, '\n\n' + start)
  const targets = forms.map(form => form.replaceAll('?', '\\?')).join('|')
  value = value.replace(new RegExp(`(?<!\\p{L})(?:${targets})(?!\\p{L})`, 'gu'), '**$&**')
  const copy = prose({ ...markdown, value })
  for (const form of copy.querySelectorAll('strong')) form.lang = 'nb'
  return element('article', 'lesson-block lesson-block--text', copy)
}

function soundModels(context, block) {
  const article = element('article', 'lesson-block lesson-block--media')
  const clips = element('div', 'lesson-media-grid')
  const captions = ['Vowel length', 'Rounded vowels', 'Two readings of norsk', 'Writing and reading a name']
  block.data.resourceIds.forEach((id, index) => {
    const figure = media(context, id)
    figure.querySelector('figcaption').textContent = captions[index]
    figure.querySelector('audio').setAttribute('aria-label', captions[index])
    clips.append(figure)
  })
  article.append(note(block.purpose), clips, note(block.accessText))
  return article
}

function exampleStudy(article) {
  let hide = false
  const toggle = button('Hide English and context', () => {
    hide = !hide
    for (const item of article.querySelectorAll('.lesson-example')) {
      for (const child of item.querySelectorAll(':scope > :is(.lesson-example-translation, .lesson-note, ul)')) {
        child.hidden = hide
      }
    }
    toggle.textContent = hide ? 'Show English and context' : 'Hide English and context'
  })
  article.querySelector('ol').before(toggle)
  return article
}

const explorations = {
  'b-0004': ['Switch roles', roles],
  'b-0025': ['Listen', vowels],
  'b-0024': ['Try it', negation],
  'b-0017': ['Compare', nouns],
  'b-0031': ['Rehearse', rehearsal],
}

export function topicOptions(id, inSession) {
  const [label, explore] = explorations[id] ?? []
  return {
    heading: inSession ? 'h3' : 'h2',
    label: inSession && label,
    display(context, block, original) {
      if (id === 'b-0026') return soundModels(context, block)
      const reading = passages[id] ? readingText(block) : original()
      if (block.type === 'examples' && !explore && inSession) return exampleStudy(reading)
      if (!explore) return reading

      const panel = document.createDocumentFragment()
      panel.append(explore(context, inSession ? 'h4' : 'h3'))
      if (id === 'b-0031' && inSession) {
        const models = element('details', 'nb-models')
        models.append(element('summary', '', 'Full dialogue and listening examples'), reading)
        panel.append(models)
      } else {
        panel.append(reading)
      }
      return panel
    },
  }
}

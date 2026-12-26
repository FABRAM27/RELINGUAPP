import { planLesson } from '../../learning.js'
import { createReader } from '../../study.js'
import { element } from '../../lesson-elements.js'
import { createLessonContext } from '../../render.js'
import { validateExplorations } from './explore.js'
import { validateRehearsal } from './rehearsal.js'
import { topicOptions } from './reading.js'
export { renderWork } from './assessment.js'

// These group boundaries are instructional decisions. Block IDs are local
// to this edition. All titles, readings, examples and tasks stay in the source.
const pages = {
  'set-0001': [
    ['Getting started', 'b-0001', 'b-0079', 'b-0002'],
    ['Who is speaking?', 'b-0004', 'b-0009', 'b-0008'],
    ['Near and far', 'b-0018', 'b-0023'],
    ['Listen and compare', 'b-0025', 'b-0026', 'b-0027'],
    ['People and replies', 'b-0012', 'b-0028', 'b-0033', 'b-0034'],
  ],
  'set-0002': [
    ['Build a clause', 'b-0002', 'b-0005', 'b-0007'],
    ['Find the verb', 'b-0013', 'b-0014'],
    ['Change the message', 'b-0006', 'b-0015', 'b-0024'],
    ['Actions in context', 'b-0019', 'b-0029', 'b-0032', 'b-0035', 'b-0036'],
  ],
  'set-0003': [
    ['Introduce a noun', 'b-0002', 'b-0017'],
    ['Recognize the forms', 'b-0021', 'b-0022'],
    ['Describe and compare', 'b-0020', 'b-0030', 'b-0037', 'b-0038'],
  ],
  'set-0004': [
    ['Open the conversation', 'b-0003', 'b-0010'],
    ['Sound and word order', 'b-0011', 'b-0016'],
    ['Take a turn', 'b-0031', 'b-0039'],
  ],
  'set-0005': [], // The completion check goes straight to the assessment.
  'sec-0001': [[null, 'b-0001', 'b-0079', 'b-0002', 'b-0003']],
  'sec-0002': [
    [null, 'b-0004', 'b-0005', 'b-0006', 'b-0007', 'b-0008', 'b-0009', 'b-0022'],
    [null, 'b-0023', 'b-0025', 'b-0026', 'b-0027'],
  ],
  'sec-0003': [
    [null, 'b-0010', 'b-0011', 'b-0012', 'b-0013', 'b-0014', 'b-0015', 'b-0016'],
    [null, 'b-0017', 'b-0018', 'b-0019', 'b-0020', 'b-0021', 'b-0024'],
  ],
  'sec-0004': [
    [null, 'b-0028', 'b-0029', 'b-0030', 'b-0031', 'b-0032'],
    [null, 'b-0033', 'b-0034', 'b-0035', 'b-0036', 'b-0037', 'b-0038', 'b-0039'],
  ],
  'sec-0005': [], // Links to the same five destinations as the sessions.
}

export function validate(lesson) {
  if (lesson.meta.moduleId !== 'nb-PRE_A1_U01_L01' || lesson.meta.revision !== 1) {
    throw new Error('The encounter reader requires Norwegian Lesson 01, revision 1')
  }
  const context = createLessonContext(lesson)
  validateExplorations(context)
  validateRehearsal(context)
  const plan = planLesson(lesson)
  const routes = [...lesson.sections, ...lesson.studySets]
  if (routes.length !== Object.keys(pages).length) throw new Error('Check the encounter pages and study sessions')
  for (const { id, blockIds } of routes) {
    const reading = pages[id]?.flatMap(([, ...ids]) => ids)
    const session = plan.sessions.find(item => item.id === id)
    const expected = session?.reading ?? plan.sectionReadings.get(id)
    if (!reading || reading.join() !== expected.join()) throw new Error(`Incomplete reading sequence in ${id}`)
    const work = session?.destinations ?? plan.sectionDestinations.get(id)
    const available = new Set([...reading, ...work.flatMap(item => item.blockIds)])
    if (blockIds.some(key => !available.has(key))) throw new Error(`Missing activity or reading in ${id}`)
  }
  const taught = new Set(plan.sessions.flatMap(session => session.reading))
  const tasks = new Set()
  for (const destination of plan.sessions.flatMap(session => session.destinations)) {
    for (const id of destination.blockIds) taught.add(id)
    for (const id of destination.activityIds) tasks.add(id)
  }
  if (lesson.blocks.some(block => !taught.has(block.id)) || lesson.activities.some(task => !tasks.has(task.id))) {
    throw new Error('Every encounter block and activity must have a session destination')
  }
  const check = plan.destinations.get('set-0005-assessment')
  const initial = ['a-0025', 'a-0026', 'a-0027']
  if (check?.activityIds.join() !== lesson.assessment.activityIds.join() ||
      check.entries.slice(0, 4).some(entry => entry.requires.length) ||
      check.entries.slice(4).some(entry => entry.requires.join() !== initial.join())) {
    throw new Error('The check and its restricted review must stay in sequence')
  }
}

export function renderReading(lesson, plan, path, assetBase, sectionId) {
  const reader = createReader(lesson, plan, path, assetBase, sectionId)
  reader.node.classList.add('encounter')
  for (const [heading, ...ids] of pages[sectionId]) {
    if (heading) reader.content.append(element('h2', 'encounter-phase', heading))
    for (const id of ids) reader.add(id, topicOptions(id, Boolean(heading)))
  }
  return reader.finish()
}

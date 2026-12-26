// Only the isolated Appendix B marker fixtures use this tiny test reader.
import { createReader } from '../../src/study.js';
export { renderWork } from '../../src/work.js';

export function validate(module) {
  if (!module.meta.originalTitle.startsWith('Technical fixture · ') ||
      !module.examples.some(({ id }) => id === 'ex-0001') ||
      !module.blocks.some(({ id, type }) => id === 'b-0008' && type === 'activity')) {
    throw new Error('Expected the Appendix B marker fixture');
  }
}

export function renderReading(lesson, plan, path, assetBase, sectionId) {
  const reader = createReader(lesson, plan, path, assetBase, sectionId);
  const session = plan.sessions.find(item => item.id === sectionId);
  for (const id of session?.reading ?? plan.sectionReadings.get(sectionId)) reader.add(id);
  return reader.finish();
}

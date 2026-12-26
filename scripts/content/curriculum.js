import outline from './outline-v1.json' with { type: 'json' };

export const LEVELS = ['PRE_A1', 'A1', 'A2', 'B1', 'B2', 'C1'];

export function unitTitle(unitId) {
  return outline.units[unitId] ?? `Unit ${Number(unitId.split('_U').at(-1))}`;
}

function expectedIds([first, last]) {
  const ids = [];
  for (let number = Number(first.slice(1)); number <= Number(last.slice(1)); number++) {
    ids.push(first[0] + String(number).padStart(6, '0'));
  }
  return ids;
}

function equalMembers(actual, expected) {
  return actual.length === expected.length && expected.every(id => actual.includes(id));
}

export function verifyOutline({ meta, alignment }) {
  if (meta.outlineVersion !== outline.edition) {
    throw new Error(`Unsupported curriculum outline edition: ${meta.outlineVersion}`);
  }
  if (meta.unitId && !Object.hasOwn(outline.units, meta.unitId)) {
    throw new Error(`Unknown unit ${meta.unitId} in ${outline.edition}`);
  }
  const expected = outline.lessons[meta.universalModuleId];
  if (meta.moduleType === 'lesson') {
    if (!expected) throw new Error(`Lesson ${meta.universalModuleId} is not assigned in ${outline.edition}`);
    const fields = {
      originalTitle: expected.title,
      levelLessonNumber: expected.number,
      coursePosition: expected.position,
    };
    for (const [field, value] of Object.entries(fields)) {
      if (meta[field] !== value) throw new Error(`meta.${field} must match the outline: ${JSON.stringify(value)}`);
    }
    if (!equalMembers(alignment.prerequisites, expected.prerequisites)) {
      throw new Error(`alignment.prerequisites must match the outline: ${expected.prerequisites.join(', ') || 'none'}`);
    }
    for (const [field, range] of [['expectedWordIds', expected.words], ['expectedExpressionIds', expected.expressions]]) {
      if (!equalMembers(alignment[field], expectedIds(range))) {
        throw new Error(`alignment.${field} must match the outline allocation ${range.join('–')}`);
      }
    }
  }
  if (meta.moduleType === 'supplement' && expected && meta.originalTitle !== expected.title) {
    throw new Error(`meta.originalTitle must retain the parent's outline title: ${expected.title}`);
  }
}

function curriculumRank(meta) {
  const unit = meta.unitId ? Number(meta.unitId.split('_U').at(-1)) : 99;
  const suffix = meta.universalModuleId.split('_').at(-1);
  const place = suffix.startsWith('L') ? Number(suffix.slice(1))
    : suffix.startsWith('REVIEW') ? 100 + Number(suffix.slice(6)) : 100;
  return LEVELS.indexOf(meta.level) * 100000 + unit * 1000 + place;
}

export function compareModules(left, right) {
  const first = left.meta;
  const second = right.meta;
  return curriculumRank(first) - curriculumRank(second)
    || (first.moduleId < second.moduleId ? -1 : Number(first.moduleId > second.moduleId));
}

export function verifyDependencies(packages, { requireAll = false } = {}) {
  const byId = new Map(packages.map(item => [item.meta.moduleId, item]));
  const checking = new Set();
  const checked = new Set();
  function visit(item) {
    const { meta, prerequisites } = item;
    const id = meta.moduleId;
    if (checking.has(id)) throw new Error(`${item.source}: circular module dependency at ${id}`);
    if (checked.has(id)) return;
    checking.add(id);
    const dependencies = prerequisites.map(prerequisite => `${meta.languageTag}-${prerequisite}`);
    if (meta.parentModuleId) {
      if (!byId.has(meta.parentModuleId)) {
        throw new Error(`${item.source}: missing supplement parent ${meta.parentModuleId}`);
      }
      dependencies.unshift(meta.parentModuleId);
    }
    for (const dependency of dependencies) {
      const parent = byId.get(dependency);
      if (requireAll && !parent) throw new Error(`${id}: prerequisite ${dependency} is not materialized`);
      if (parent) visit(parent);
    }
    for (const dependency of dependencies) {
      const parent = byId.get(dependency);
      if (parent && dependency !== meta.parentModuleId && curriculumRank(parent.meta) >= curriculumRank(meta)) {
        throw new Error(`${item.source}: prerequisite ${dependency} must occur before ${id}`);
      }
    }
    checking.delete(id);
    checked.add(id);
  }
  for (const item of packages) visit(item);
}

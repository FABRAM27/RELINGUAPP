const ASSESSMENT_MODULES = new Set(["unitCheckpoint", "levelExit"]);
const WORK_SECTIONS = new Set(["practice", "assessment", "review"]);
const WORK_TYPES = new Set(["activity", "flashcards", "extension"]);

function classifyWork(block, section, moduleType, activities, assessed) {
  if (!block || !WORK_TYPES.has(block.type)) return [];
  const dedicated = section?.role === "assessment" ||
    (ASSESSMENT_MODULES.has(moduleType) && section?.role !== "review");
  if (block.type === "flashcards") {
    return [{ kind: dedicated || block.subject === "assessment" ? "assessment" : "practice" }];
  }

  const groups = new Map();
  for (const activityId of block.data.activityIds ?? []) {
    const activity = activities.get(activityId);
    if (!activity) continue;
    // A diagnostic drill may supply evidence while retaining immediate practice feedback.
    const partOfAssessment = assessed.has(activityId) &&
      (activity.policy.reveal === "afterSubmission" || activity.policy.reveal === "afterFinalAttempt");
    const kind = dedicated || block.subject === "assessment" || partOfAssessment ? "assessment" : "practice";
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(activityId);
  }
  return [...groups].map(([kind, activityIds]) => ({ kind, activityIds }));
}

function isRestricted(activity) {
  return activity.policy.retry !== "unlimited" && activity.policy.reveal !== "afterAttempt";
}

// The schema has no dedicated retry phase. In a work section, the summary
// after required checks separates them from optional, restricted retests.
function assessmentSequence(sections, blocks, activities, work) {
  const requirements = new Map();
  const retryActivities = new Set();
  for (const section of sections) {
    const initial = [];
    let reviewStarted = false;
    for (const id of section.blockIds) {
      const block = blocks.get(id);
      if (block?.subject === "summary" && initial.length && WORK_SECTIONS.has(section.role)) {
        reviewStarted = true;
        requirements.set(id, [...initial]);
      }
      const assessment = work.get(id)?.find(({ kind }) => kind === "assessment");
      for (const activityId of assessment?.activityIds ?? []) {
        const activity = activities.get(activityId);
        if (reviewStarted && !activity.required && isRestricted(activity)) {
          requirements.set(activityId, [...initial]);
          retryActivities.add(activityId);
        } else if (activity.required && isRestricted(activity)) {
          initial.push(activityId);
        }
      }
    }
  }
  return { requirements, retryActivities };
}

function supportingKind(id, ids, index, blocks, sections, work) {
  const block = blocks.get(id);
  if (!block || WORK_TYPES.has(block.type) || block.type === "inventoryTable") return null;
  if (block.subject === "assessment") return "assessment";
  if (!WORK_SECTIONS.has(sections.get(id)?.role)) return null;

  const earlier = ids.slice(0, index).flatMap((key) => work.get(key) ?? []);
  const later = ids.slice(index + 1).flatMap((key) => work.get(key) ?? []);
  if (block.subject === "summary" && earlier.some(({ kind }) => kind === "assessment")) return "assessment";
  return later[0]?.kind ?? earlier.at(-1)?.kind ?? null;
}

function planGroup(group, indexes) {
  const { blocks, sections, work, requirements, retryActivities } = indexes;
  const kinds = new Map();
  const reading = [];
  const ordered = group.blockIds;
  const contents = ordered.map((id, index) => {
    const tasks = work.get(id);
    if (tasks?.length) {
      for (const { kind } of tasks) if (!kinds.has(kind)) kinds.set(kind, []);
      return tasks;
    }
    const kind = supportingKind(id, ordered, index, blocks, sections, work);
    return kind ? [{ kind }] : [];
  });

  const placed = new Map([...kinds.keys()].map((kind) => [kind, new Set()]));
  function addDependencies(id, kind, ancestors = new Set()) {
    if (ancestors.has(id)) return;
    ancestors.add(id);
    for (const dependency of blocks.get(id)?.dependsOn ?? []) {
      const block = blocks.get(dependency);
      const positions = placed.get(kind);
      if (!block || positions.has(dependency) || WORK_TYPES.has(block.type) || block.type === "inventoryTable") continue;
      addDependencies(dependency, kind, ancestors);
      positions.add(dependency);
      kinds.get(kind).push({ blockId: dependency, requires: requirements.get(dependency) ?? [] });
    }
  }

  for (const [index, id] of ordered.entries()) {
    const available = contents[index].filter(({ kind }) => kinds.has(kind));
    if (!available.length) {
      reading.push(id);
      continue;
    }
    for (const { kind, activityIds } of available) {
      addDependencies(id, kind);
      const positions = placed.get(kind);
      if (positions.has(id)) continue;
      positions.add(id);
      const entries = kinds.get(kind);
      if (!activityIds) {
        entries.push({ blockId: id, requires: requirements.get(id) ?? [] });
        continue;
      }
      const first = activityIds.filter((activityId) => !retryActivities.has(activityId));
      const retest = activityIds.filter((activityId) => retryActivities.has(activityId));
      if (first.length) entries.push({ blockId: id, activityIds: first, requires: [] });
      if (retest.length) {
        entries.push({
          blockId: id,
          activityIds: retest,
          requires: [...new Set(retest.flatMap((activityId) => requirements.get(activityId)))],
          retry: true,
        });
      }
    }
  }

  return {
    id: group.id,
    title: group.title,
    reading,
    destinations: [...kinds].map(([kind, entries]) => ({
      id: `${group.id}-${kind}`,
      kind,
      title: group.title,
      ...(group.role ? { sectionId: group.id } : { sessionId: group.id }),
      blockIds: [...new Set(entries.map(({ blockId }) => blockId))],
      activityIds: [...new Set(entries.flatMap(({ activityIds }) => activityIds ?? []))],
      entries,
    })),
  };
}

export function planLesson(module) {
  const blocks = new Map(module.blocks.map((block) => [block.id, block]));
  const activities = new Map(module.activities.map((activity) => [activity.id, activity]));
  const assessed = new Set(module.assessment.activityIds);
  const sections = new Map(module.sections.flatMap((section) => section.blockIds.map((id) => [id, section])));
  const work = new Map(module.blocks.map((block) => [
    block.id,
    classifyWork(block, sections.get(block.id), module.meta.moduleType, activities, assessed),
  ]));
  const { requirements, retryActivities } = assessmentSequence(module.sections, blocks, activities, work);
  const indexes = { blocks, sections, work, requirements, retryActivities };
  const sets = module.studySets ?? [];
  const sessions = sets.map((session) => planGroup(session, indexes));
  const usedInSessions = new Set(sets.flatMap(({ blockIds }) => blockIds));
  const extras = module.sections.map((section) => planGroup({
    ...section,
    blockIds: section.blockIds.filter((id) => !usedInSessions.has(id)),
  }, indexes)).filter(({ destinations }) => destinations.length);
  const destinations = new Map([...sessions, ...extras]
    .flatMap((group) => group.destinations.map((destination) => [destination.id, destination])));
  const sectionDestinations = new Map(module.sections.map((section) => {
    const relevant = new Set();
    for (const id of section.blockIds) {
      if (!work.get(id)?.length) continue;
      for (const destination of destinations.values()) {
        if (destination.blockIds.includes(id)) relevant.add(destination);
      }
    }
    return [section.id, [...relevant]];
  }));
  // A session may omit an overview or other guidance from its primary section.
  // Move supporting material out of that section only if a destination includes it.
  const included = new Set([...destinations.values()].flatMap(({ blockIds }) => blockIds));
  const sectionReadings = new Map(module.sections.map(({ id, blockIds }) => [
    id,
    blockIds.filter((key, index) => !included.has(key) ||
      (!work.get(key)?.length && !supportingKind(key, blockIds, index, blocks, sections, work))),
  ]));
  return { sessions, extras, destinations, sectionDestinations, sectionReadings };
}

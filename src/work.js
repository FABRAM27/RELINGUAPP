import { element, list, note } from "./lesson-elements.js";
import { createLessonContext, renderBlock } from "./render.js";

const assessments = new WeakMap();

function assessmentProgress(module) {
  if (!assessments.has(module)) assessments.set(module, { completed: new Set(), listeners: new Set() });
  return assessments.get(module);
}

function assessmentConditions(module) {
  const conditions = module.assessment.conditions;
  if (!conditions.length) return null;
  const section = element("section", "lesson-block lesson-assessment-conditions");
  section.append(element("h3", "", "Assessment conditions"), list(conditions));
  return section;
}

export function renderWork(module, destination, { assetBase, assessmentView } = {}) {
  const node = element("div", "lesson-work");
  const context = createLessonContext(module, { assetBase });
  context.expandedWork = true;
  context.criteria = module.assessment.criteria;
  const state = assessmentProgress(module);
  const included = new Set(destination.activityIds);
  const supportContext = {
    ...context,
    supportAnswerResources: new Set(),
    supportStimuli: new Set(),
  };
  for (const activity of module.activities) {
    if (!included.has(activity.id)) continue;
    for (const question of activity.questions) {
      for (const id of question.modelResourceIds ?? []) supportContext.supportAnswerResources.add(id);
      for (const id of question.resourceIds) supportContext.supportStimuli.add(id);
    }
  }
  supportContext.renderFallback = (id) => renderBlock({ ...supportContext, inFallback: true }, id);
  const restricted = new Map();
  const released = element("div", "lesson-note");
  released.setAttribute("role", "status");
  const isAssessment = destination.kind === "assessment";
  if (isAssessment) {
    context.assessmentView = assessmentView;
    context.onActivityComplete = (activityId) => {
      if (state.completed.has(activityId)) return;
      state.completed.add(activityId);
      for (const refresh of state.listeners) refresh();
    };
    const conditions = assessmentConditions(module);
    if (conditions) node.append(conditions);
  }

  const shown = new Set();
  let firstRetry = true;
  function renderEntry(entry, marker, retryHeading) {
    if (retryHeading) marker.before(element("h3", "lesson-retry-heading", "Retry"));
    const block = renderBlock(entry.activityIds ? context : supportContext, entry.blockId, {
      activityIds: entry.activityIds,
    });
    if (shown.has(entry.blockId) && block.id) block.id = `${entry.blockId}-retry`;
    shown.add(entry.blockId);
    context.assessmentView?.onBlock(entry, block);
    marker.replaceWith(block);
  }

  const hasRetry = destination.entries.some(({ retry }) => retry);
  const locked = note(hasRetry
    ? "Submit the initial assessment to open the review and retry."
    : "Submit the assessment to open the review.");
  locked.hidden = true;
  node.append(locked);
  for (const entry of destination.entries) {
    const marker = document.createComment(entry.blockId);
    node.append(marker);
    const retryHeading = entry.retry && firstRetry;
    if (retryHeading) firstRetry = false;
    if (entry.requires.every((activityId) => state.completed.has(activityId))) {
      renderEntry(entry, marker, retryHeading);
    } else {
      restricted.set(marker, { entry, retryHeading });
      locked.hidden = false;
    }
  }

  function unlock() {
    let changed = false;
    for (const [marker, { entry, retryHeading }] of restricted) {
      if (!entry.requires.every((activityId) => state.completed.has(activityId))) continue;
      renderEntry(entry, marker, retryHeading);
      restricted.delete(marker);
      changed = true;
    }
    if (!changed) return;
    if (!restricted.size) {
      locked.hidden = true;
      state.listeners.delete(unlock);
      released.textContent = hasRetry ? "Review and retry are available." : "Review is available.";
    }
  }

  if (restricted.size) state.listeners.add(unlock);
  if (isAssessment) node.append(released);
  return node;
}

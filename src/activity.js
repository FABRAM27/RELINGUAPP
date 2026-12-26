import { caseFold } from "unicode-case-folding";
import { button, element, list, media, note, tagged } from "./lesson-elements.js";

function normalize(value, policy) {
  const nfc = value.normalize("NFC");
  if (policy === "exactNfc") return nfc;
  const trimmed = nfc.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
  return policy === "foldTrimNfc" ? caseFold(trimmed).normalize("NFC") : trimmed;
}

const sameSequence = (actual, expected) =>
  actual.length === expected.length && actual.every((value, index) => value === expected[index]);

let selectionGroup = 0;
const UNASSESSED = Symbol("unassessed");

export function matchesSolution(response, solution) {
  switch (solution.kind) {
    case "one":
    case "order":
      return sameSequence(response, solution.keys);
    case "set":
      return response.length === solution.keys.length && solution.keys.every((key) => response.includes(key));
    case "pairs":
      return response.size === solution.pairs.length &&
        solution.pairs.every(({ left, right }) => response.get(left) === right);
    case "text":
      return solution.answers.some(({ value }) =>
        normalize(response, solution.comparison) === normalize(value, solution.comparison));
    default:
      return false;
  }
}

function optionLabel(choice, context) {
  const label = tagged(choice.label);
  const anchor = choice.anchor;
  if (!anchor) return label;
  const data = context.blocks.get(anchor.blockId)?.data;
  const source = anchor.nodeId
    ? data?.nodes?.find(({ id }) => id === anchor.nodeId)?.label
    : data?.rows?.[anchor.row - 1]?.[anchor.column - 1];
  if (source && source.value !== choice.label.value) label.append(" · ", tagged(source));
  return label;
}

function selection(container, question, input, context) {
  const name = `${question.id}-${selectionGroup++}`;
  const controls = question.choices.map((choice) => {
    const control = element("input");
    control.type = input === "one" ? "radio" : "checkbox";
    control.name = name;
    const label = element("label", "lesson-choice");
    label.append(control, optionLabel(choice, context));
    return { control, choice, label };
  });
  if (controls.every(({ choice }) => choice.anchor)) context.anchoredChoices(container, controls);
  else container.append(...controls.map(({ label }) => label));
  return () => {
    const selected = controls.filter(({ control }) => control.checked).map(({ choice }) => choice.id);
    return selected.length ? selected : null;
  };
}

function pick(container, labelText, choices) {
  const label = element("label", "lesson-pick", labelText);
  const select = element("select");
  const placeholder = element("option", "", "Choose an option");
  placeholder.value = "";
  select.append(placeholder);
  for (const choice of choices) {
    const option = tagged(choice.label, "option");
    option.value = choice.id;
    select.append(option);
  }
  label.append(select);
  container.append(label);
  return select;
}

function arrangement(container, question, input) {
  if (input === "pairs") {
    const right = question.choices.filter(({ group }) => group === "right");
    const left = question.choices.filter(({ group }) => group === "left");
    const pairs = left.map((choice) => [choice.id, pick(container, tagged(choice.label), right)]);
    return () => pairs.every(([, control]) => control.value)
      ? new Map(pairs.map(([id, control]) => [id, control.value]))
      : null;
  }

  const positions = question.choices.map((_, index) => pick(container, `Position ${index + 1}`, question.choices));
  return () => {
    const ordered = positions.map(({ value }) => value);
    return !ordered.includes("") && new Set(ordered).size === ordered.length ? ordered : null;
  };
}

function freeResponse(container, question, activity) {
  const observable = activity.requiresObservation;
  const label = element("label", "lesson-response", observable ? "Rehearsal or evidence notes (optional)" : "Your response");
  const response = element(
    question.solution.kind === "text" ? "input" : "textarea",
    "lesson-response-field",
  );
  if (response instanceof HTMLTextAreaElement) response.rows = 2;
  label.append(response);
  container.append(label);
  if (!observable) return () => response.value.trim() ? response.value : null;

  const attempt = element("input");
  attempt.type = "checkbox";
  const confirmation = element("label", "lesson-choice");
  confirmation.append(attempt, activity.policy.reveal === "afterSubmission"
    ? "I attempted this task with an observer" : "I attempted this task");
  container.append(confirmation, note("Use the supplied rubric with an observer. This app records no performance assessment."));
  return () => attempt.checked ? response.value : null;
}

function rubricView(rubric, expanded) {
  const disclosure = element("details", "lesson-rubric");
  disclosure.open = Boolean(expanded);
  disclosure.append(
    element("summary", "", rubric.dimension),
    note(rubric.evidence),
    list(rubric.bands, ({ score, descriptor }) => `${score} · ${descriptor}`),
  );
  if (rubric.minimum !== undefined) disclosure.append(note(`Minimum score ${rubric.minimum}`));
  if (rubric.unobserved === "notAssessed") disclosure.append(note("Without observable evidence, leave this dimension unassessed."));
  return disclosure;
}

function answerView(context, activity, question, response) {
  const result = element("div", "lesson-answer");
  const automatic = activity.evaluation === "automatic";
  const assessed = response !== UNASSESSED;
  const correct = assessed && automatic && matchesSolution(response, question.solution);
  const points = activity.policy.scoring === "exact" && question.points > 0
    ? ` · ${correct ? question.points : 0}/${question.points}`
    : "";
  const status = automatic
    ? `${correct ? "Correct" : "Review the answer"}${points}`
    : "Compare your response with the supplied model";
  result.append(element("p", "lesson-answer-status", assessed ? status : "Unassessed"));
  if (question.model.value) {
    const model = element("p", "lesson-model");
    model.append(element("strong", "", "Model"), tagged(question.model));
    result.append(model);
  }
  if (question.alternatives.length) {
    result.append(note("Other models"), list(question.alternatives, (value) => tagged(value)));
  }
  if (!automatic && !question.feedback.revisit.includes(question.feedback.success)) {
    result.append(element("strong", "", "What to look for"), element("p", "", question.feedback.success));
  }
  // After release, unassessed items still need the delayed transcript or remediation.
  const feedback = automatic && correct ? question.feedback.success : question.feedback.revisit;
  result.append(element("p", "", feedback));
  if (question.feedback.variation) result.append(note(question.feedback.variation));
  if (automatic && Array.isArray(response)) {
    for (const choice of question.choices) {
      if (response.includes(choice.id) && choice.feedback) result.append(note(choice.feedback));
    }
  }
  for (const id of question.modelResourceIds ?? []) result.append(media(context, id));
  for (const id of question.resourceIds) {
    const resource = context.resources.get(id);
    if (resource?.delivery === "inline") continue;
    if (resource?.accessibility) {
      const details = element("details", "lesson-access");
      details.append(element("summary", "", "Stimulus description"), note(resource.accessibility));
      result.append(details);
    }
  }
  for (const id of question.solution.rubricIds ?? []) {
    const rubric = context.rubrics.get(id);
    if (rubric) result.append(rubricView(rubric, context.expandedWork));
  }
  return result;
}

// A practice attempt can open the delayed transcript without earning listening points.
function listeningPractice(controls, stimuli, read) {
  let unheard = stimuli.length;
  const guidance = note("Play the clip first. A response without audio stays unassessed.");
  controls.before(guidance);
  for (const figure of stimuli) {
    figure.querySelector("audio")?.addEventListener("ended", () => {
      if (--unheard === 0) guidance.remove();
    }, { once: true });
  }
  return () => {
    const value = read();
    return value !== null && unheard ? UNASSESSED : value;
  };
}

function withUnassessedOption(controls, observable, read) {
  const missing = element("input");
  missing.type = "checkbox";
  const label = element("label", "lesson-choice");
  label.append(missing, observable ? "No observable evidence available" : "Mark this stimulus unassessed");
  // Keep rehearsal notes, but never select a response and missing evidence together.
  const choices = controls.querySelectorAll("input[type=radio], input[type=checkbox]");
  missing.addEventListener("change", () => {
    if (missing.checked) for (const choice of choices) choice.checked = false;
  });
  for (const choice of choices) choice.addEventListener("change", () => { missing.checked = false; });
  controls.append(label);
  return () => missing.checked ? UNASSESSED : read();
}

function questionView(question, activity, context, onFeedback) {
  const item = element("fieldset", "lesson-question");
  item.dataset.questionId = question.id;
  const stimuli = question.resourceIds.map((id) => media(context, id, { concealed: true }));
  item.append(tagged(question.prompt, "legend"), note(question.action), ...stimuli);
  if (question.hints.length) {
    const hints = element("details", "lesson-access");
    hints.append(element("summary", "", "Hints"), list(question.hints, (value) => value, true));
    item.append(hints);
  }
  const controls = element("div", "lesson-question-controls");
  item.append(controls);
  let read;
  if (activity.input === "one" || activity.input === "many") {
    read = selection(controls, question, activity.input, context);
  } else if (activity.input === "pairs" || activity.input === "sequence") {
    read = arrangement(controls, question, activity.input);
  } else {
    read = freeResponse(controls, question, activity);
  }
  const onReveal = context.assessmentView?.prepareQuestion(question, controls, stimuli);
  if (activity.policy.reveal === "afterAttempt" && activity.evaluation === "automatic") {
    const listening = stimuli.filter((_, index) =>
      context.resources.get(question.resourceIds[index])?.type === "listeningPassage");
    if (listening.length) read = listeningPractice(controls, listening, read);
  }
  if (activity.policy.reveal === "afterSubmission" &&
      (activity.requiresObservation || (activity.evaluation === "automatic" && question.resourceIds.length))) {
    read = withUnassessedOption(controls, activity.requiresObservation, read);
  }
  const result = element("div", "lesson-question-result");
  result.setAttribute("aria-live", "polite");
  item.append(result);

  let attempts = 0;
  const { retry, maxAttempts, reveal } = activity.policy;
  const limit = retry === "none" ? 1 : (maxAttempts ?? Infinity);
  const commit = (response) => {
    attempts += 1;
    const final = attempts >= limit;
    const revealAnswer = reveal !== "afterFinalAttempt" || final;
    if (revealAnswer) onReveal?.();
    result.replaceChildren(revealAnswer
      ? answerView(context, activity, question, response)
      : note(`Attempt recorded · ${limit - attempts} left`));
    for (const control of controls.querySelectorAll("input, textarea, select")) control.disabled = final;
    return final;
  };

  if (reveal !== "afterSubmission") {
    const submit = button(activity.evaluation === "automatic" ? "Check answer" : "Review model", () => {
      const response = read();
      if (response === null) {
        result.replaceChildren(note("Complete a response before continuing."));
        return;
      }
      submit.disabled = commit(response);
      if (reveal !== "afterFinalAttempt" || submit.disabled) onFeedback(question.id);
    });
    controls.after(submit);
  }

  return { item, read, commit };
}

function submissionProfile(activity, responses) {
  const exact = activity.evaluation === "automatic" && activity.policy.scoring === "exact";
  const observed = activity.questions.filter((_, index) => responses[index] !== UNASSESSED);
  const unassessed = activity.questions.length - observed.length;
  if (!exact) return { unassessed };
  const correct = activity.questions.filter((question, index) =>
    responses[index] !== UNASSESSED && matchesSolution(responses[index], question.solution));
  const points = (questions) => questions.reduce((sum, question) => sum + question.points, 0);
  return { unassessed, observed, correct, score: points(correct), maximum: points(observed) };
}

export function renderActivity(context, id) {
  const activity = context.activities.get(id);
  if (!activity) return note("This activity is unavailable.");
  const node = element("div", "lesson-activity");
  node.dataset.activityId = id;
  node.append(element("p", "", activity.instructions));
  const questionResources = new Set(activity.questions.flatMap((question) =>
    [...question.resourceIds, ...(question.modelResourceIds ?? [])]));
  for (const resourceId of activity.resourceIds) {
    if (!questionResources.has(resourceId)) node.append(media(context, resourceId));
  }
  const answered = new Set();
  let completed = false;
  function complete() {
    if (completed) return;
    completed = true;
    for (const criterion of context.criteria ?? []) {
      if (criterion.activityIds.includes(activity.id)) node.append(note(criterion.description));
    }
    context.onActivityComplete?.(activity.id);
  }
  function onFeedback(questionId) {
    answered.add(questionId);
    if (answered.size === activity.questions.length) complete();
  }
  const questions = activity.questions.map((question) => questionView(question, activity, context, onFeedback));
  for (const { item } of questions) node.append(item);
  if (activity.policy.reveal === "afterSubmission") {
    const status = element("p", "lesson-note");
    status.setAttribute("role", "status");
    const submit = button("Submit responses", () => {
      const responses = questions.map(({ read }) => read());
      if (responses.includes(null)) {
        status.textContent = "Complete each response before submitting.";
        questions[responses.indexOf(null)].item.querySelector("button:enabled, input:enabled, textarea:enabled, select:enabled")?.focus();
        return;
      }
      const finalized = questions.map(({ commit }, index) => commit(responses[index]));
      submit.disabled = finalized.every(Boolean);
      const profile = submissionProfile(activity, responses);
      const { observed, score, maximum, unassessed } = profile;
      if (observed) {
        if (!observed.length) status.textContent = "No responses assessed.";
        else if (unassessed) status.textContent = `Observed score ${score}/${maximum} · ${unassessed} unassessed`;
        else status.textContent = `Score ${score}/${maximum}`;
      } else {
        status.textContent = unassessed
          ? "Submitted with unassessed evidence. Review the models and rubrics above."
          : "Responses submitted. Review the models and rubrics above.";
      }
      complete();
      context.assessmentView?.onSubmitted(activity, profile);
    });
    node.append(submit, status);
  }
  node.append(note(activity.policy.completion));
  return node;
}

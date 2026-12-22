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
  confirmation.append(attempt, "I attempted this task");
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
  const feedback = automatic && correct ? question.feedback.success : question.feedback.revisit;
  if (assessed) result.append(element("p", "", feedback));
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

function questionView(question, activity, context, onFeedback) {
  const item = element("fieldset", "lesson-question");
  item.append(tagged(question.prompt, "legend"), note(question.action));
  for (const id of question.resourceIds) {
    item.append(media(context, id, { concealed: true }));
  }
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
  if (activity.policy.reveal === "afterSubmission" &&
      (activity.requiresObservation || (activity.evaluation === "automatic" && question.resourceIds.length))) {
    const response = read;
    const missing = element("input");
    missing.type = "checkbox";
    const label = element("label", "lesson-choice");
    label.append(missing, activity.requiresObservation ? "No observable evidence available" : "Mark this stimulus unassessed");
    controls.append(label);
    read = () => missing.checked ? UNASSESSED : response();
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

export function renderActivity(context, id) {
  const activity = context.activities.get(id);
  if (!activity) return note("This activity is unavailable.");
  const node = element("div", "lesson-activity");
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
        questions[responses.indexOf(null)].item.querySelector("input, textarea, select")?.focus();
        return;
      }
      const finalized = questions.map(({ commit }, index) => commit(responses[index]));
      submit.disabled = finalized.every(Boolean);
      if (activity.evaluation === "automatic" && activity.policy.scoring === "exact") {
        const observed = activity.questions.filter((_, index) => responses[index] !== UNASSESSED);
        const score = activity.questions.reduce((total, question, index) =>
          total + (responses[index] !== UNASSESSED && matchesSolution(responses[index], question.solution)
            ? question.points : 0), 0);
        const maximum = observed.reduce((total, { points }) => total + points, 0);
        const unassessed = activity.questions.length - observed.length;
        if (!observed.length) status.textContent = "No responses assessed.";
        else if (unassessed) status.textContent = `Observed score ${score}/${maximum} · ${unassessed} unassessed`;
        else status.textContent = `Score ${score}/${maximum}`;
      } else {
        status.textContent = "Responses submitted. Review the models and rubrics above.";
      }
      complete();
    });
    node.append(submit, status);
  }
  node.append(note(activity.policy.completion));
  return node;
}

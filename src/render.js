import { renderActivity } from "./activity.js";
import { button, element, list, media, note, prose, tagged } from "./lesson-elements.js";

const indexById = (items) => new Map(items.map((item) => [item.id, item]));

function table(headers, rows, title) {
  const wrap = element("div", "lesson-table-scroll");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", title ?? "Learning table");
  const node = element("table", "lesson-table");
  const header = node.createTHead().insertRow();
  for (const cell of headers) {
    const field = element("th", "", cell);
    field.scope = "col";
    header.append(field);
  }
  const body = node.createTBody();
  for (const row of rows) {
    const record = body.insertRow();
    for (const [index, cell] of row.entries()) {
      const field = record.insertCell();
      if (typeof headers[index] === "string") field.dataset.label = headers[index];
      field.append(cell);
    }
  }
  wrap.append(node);
  return wrap;
}

function formView(context, id, condition) {
  const form = context.forms.get(id);
  if (!form) return note("This form is unavailable.");
  const node = element("div", "lesson-form");
  node.append(tagged(form.representation, "strong", "lesson-target"));
  for (const value of [form.transliteration, form.formGuidance, form.grammar, condition, form.usage]) {
    if (value) node.append(note(value));
  }
  for (const id of form.resourceIds) node.append(media(context, id));
  return node;
}

function inventoryView(context, collection, title, entries = context.inventory[collection]) {
  const expressions = collection === "expressions";
  const rows = entries.map((entry) => {
    const reference = element("div", "lesson-reference");
    reference.append(
      element("strong", "", expressions ? entry.referenceExpression : entry.headword),
      note(entry.id),
      element("p", "", expressions ? entry.function : entry.meaning),
    );
    const realization = element("div", "lesson-realizations");
    for (const { formId, condition } of entry.realizations) {
      realization.append(formView(context, formId, condition));
    }
    const details = element("div", "lesson-inventory-details");
    for (const value of [entry.referenceCategory, entry.senseRestriction, entry.mappingNote, entry.situation, entry.usage]) {
      if (value) details.append(element("p", "", value));
    }
    for (const slot of entry.slots ?? []) {
      const row = element("p", "", `${slot.name} · ${slot.constraint} `);
      row.append(tagged(slot.sample));
      details.append(row);
    }
    return [reference, realization, details];
  });
  return table(
    [expressions ? "Reference expression" : "Reference word", "Target language", "Usage and grammar"],
    rows,
    title,
  );
}

function reviewedInventory(context) {
  const rows = context.inventory.reviewed.map((entry) => {
    const forms = element("div");
    for (const id of entry.formIds) forms.append(formView(context, id));
    return [entry.id, entry.meaning, forms, entry.introducedIn];
  });
  return table(["ID", "Meaning", "Target language", "Introduced in"], rows, "Reviewed vocabulary and expressions");
}

export function renderInventory(context, collection, title, entries) {
  const node = element("div", "lesson-block lesson-block--inventoryTable");
  node.append(collection === "reviewed"
    ? reviewedInventory(context)
    : inventoryView(context, collection, title, entries));
  return node;
}

function examplesView(context, block, { exampleRecords = block.data.exampleIds.map(id => context.examples.get(id)) } = {}) {
  const node = element("ol", "lesson-examples");
  for (const example of exampleRecords) {
    if (!example) {
      node.append(element("li", "", "This example is unavailable."));
      continue;
    }
    const entry = element("li", "lesson-example");
    entry.dataset.exampleId = example.id;
    if (example.speaker) entry.append(element("p", "lesson-speaker", example.speaker));
    entry.append(
      tagged(example.target, "p", "lesson-example-target"),
      element("p", "lesson-example-translation", example.english),
      note(example.context),
    );
    if (example.annotations?.length) entry.append(list(example.annotations, (value) => tagged(value)));
    for (const resourceId of example.resourceIds) entry.append(media(context, resourceId));
    node.append(entry);
  }
  return node;
}

function diagramView(_, block) {
  const figure = element("figure", "lesson-diagram");
  const nodes = indexById(block.data.nodes);
  const relationships = block.data.edges.map((edge) => {
    const row = element("div", "lesson-diagram-edge");
    for (const [index, label] of [nodes.get(edge.from)?.label, nodes.get(edge.to)?.label].entries()) {
      if (index === 1) row.append(element("span", "lesson-diagram-relation", `→ ${edge.relation} →`));
      if (label) row.append(tagged(label, "span", "lesson-diagram-node"));
    }
    return row;
  });
  const linkedNodes = new Set(block.data.edges.flatMap(({ from, to }) => [from, to]));
  const standalone = block.data.nodes.filter(({ id }) => !linkedNodes.has(id));
  figure.append(...relationships);
  if (standalone.length) figure.append(list(standalone, ({ label }) => tagged(label)));
  figure.append(element("figcaption", "", block.accessText));
  return figure;
}

function anchoredChoices(context, container, controls) {
  const groups = new Map();
  for (const control of controls) {
    const { blockId } = control.choice.anchor;
    if (!groups.has(blockId)) groups.set(blockId, []);
    groups.get(blockId).push(control);
  }
  for (const [blockId, group] of groups) {
    const block = context.blocks.get(blockId);
    if (block?.type === "table") {
      const labelsByCell = new Map();
      for (const { choice: { anchor }, label } of group) {
        const position = `${anchor.row}:${anchor.column}`;
        if (!labelsByCell.has(position)) labelsByCell.set(position, element("div"));
        labelsByCell.get(position).append(label);
      }
      const rows = block.data.rows.map((row, rowIndex) => row.map((value, columnIndex) =>
        labelsByCell.get(`${rowIndex + 1}:${columnIndex + 1}`) ?? tagged(value)));
      container.append(table(block.data.headers.map((value) => tagged(value)), rows, block.title));
    } else {
      if (block?.type === "diagram") container.append(diagramView(context, block));
      container.append(...group.map(({ label }) => label));
    }
  }
}

function attemptConfirmation(labelText) {
  const label = element("label", "lesson-choice");
  const control = element("input");
  control.type = "checkbox";
  label.append(control, labelText);
  return { label, control };
}

function disclosureView(_, block) {
  const { data } = block;
  const node = element("div", "lesson-disclosure");
  const yes = data.initial === "expanded";
  const content = element("div");
  let expanded = yes;
  const toggle = button(tagged(data.label), () => show(!expanded));
  const show = (visible) => {
    expanded = visible;
    content.replaceChildren(...(visible ? [prose(data.content)] : []));
    toggle.setAttribute("aria-expanded", String(visible));
    toggle.disabled = visible && !data.reversible;
  };
  if (data.trigger === "afterAttempt") {
    const attempt = attemptConfirmation("I attempted the prompt");
    attempt.control.addEventListener("change", () => {
      if (!expanded) toggle.disabled = !attempt.control.checked;
    });
    node.append(attempt.label);
    toggle.disabled = true;
    toggle.setAttribute("aria-expanded", "false");
  } else {
    show(yes);
  }
  node.append(toggle, content);
  return node;
}

function flashcardsView(_, block) {
  const { cards } = block.data;
  const node = element("div", "lesson-flashcards");
  let cursor = 0;
  const face = element("div", "lesson-flashcard-face");
  const progress = note("");
  progress.setAttribute("aria-live", "polite");
  const attempt = attemptConfirmation("I attempted recall");
  const reveal = button("Reveal answer", () => {
    const card = cards[cursor];
    const answer = element("div", "lesson-flashcard-answer");
    answer.append(tagged(card.back, "p", "lesson-target"), element("p", "", card.explanation));
    face.append(answer);
    reveal.disabled = true;
    retry.hidden = false;
    attempt.control.disabled = true;
    progress.textContent = `Card ${cursor + 1} of ${cards.length} · Answer revealed`;
  });
  const retry = button("Try again", () => renderCard(cursor));
  const previous = button("Previous card", () => renderCard(cursor - 1));
  const next = button("Next card", () => renderCard(cursor + 1));
  attempt.control.addEventListener("change", () => {
    reveal.disabled = !attempt.control.checked;
  });
  const renderCard = (index) => {
    cursor = index;
    face.replaceChildren(tagged(cards[index].front, "p", "lesson-flashcard-cue"));
    attempt.control.checked = false;
    attempt.control.disabled = false;
    reveal.disabled = true;
    retry.hidden = true;
    previous.disabled = index === 0;
    next.disabled = index === cards.length - 1;
    progress.textContent = `Card ${index + 1} of ${cards.length}`;
  };
  renderCard(0);
  const navigation = element("div", "lesson-card-nav");
  navigation.append(previous, next);
  const actions = element("div", "lesson-card-actions");
  actions.append(reveal, retry);
  node.append(progress, face, attempt.label, actions, navigation);
  return node;
}

const renderers = {
  text: (_, block) => prose(block.data.markdown),
  inventoryTable: (context, block) => inventoryView(context, block.data.collection, block.title),
  table: (_, block) => table(
    block.data.headers.map((cell) => tagged(cell)),
    block.data.rows.map((row) => row.map((cell) => tagged(cell))),
    block.title,
  ),
  examples: examplesView,
  diagram: diagramView,
  media: (context, block) => {
    const group = element("div", "lesson-media-grid");
    for (const id of block.data.resourceIds) group.append(media(context, id));
    return group;
  },
  disclosure: disclosureView,
  flashcards: flashcardsView,
  activity: (context, block, { activityIds = block.data.activityIds }) => {
    const group = element("div");
    for (const id of activityIds) group.append(renderActivity(context, id));
    return group;
  },
  extension: (context, block, { activityIds = block.data.activityIds }) => {
    const fallback = element("div");
    fallback.append(note(`Interactive extension unavailable: ${block.data.extensionId}.`));
    fallback.append(element("p", "", block.accessText));
    for (const id of block.data.resourceIds) fallback.append(media(context, id));
    for (const id of activityIds) fallback.append(renderActivity(context, id));
    return fallback;
  },
};

export function renderBlock(context, id, { activityIds, exampleRecords, showTitle = true, anchor = id } = {}) {
  const block = context.blocks.get(id);
  if (!block) return note("This learning block is unavailable.");
  const article = element("article", `lesson-block lesson-block--${block.type}`);
  if (!context.inFallback && anchor) article.id = anchor;
  if (showTitle && block.title) {
    const heading = element("h3", "", block.title);
    heading.lang = block.language;
    heading.dir = "auto";
    article.append(heading);
  }
  if (block.purpose && block.type !== "text" && block.type !== "activity") {
    article.append(note(block.purpose));
  }
  const render = Object.hasOwn(renderers, block.type) && renderers[block.type];
  article.append(render ? render(context, block, { activityIds, exampleRecords }) : note("This learning component is unavailable."));
  if (block.type === "media" && !block.data.resourceIds.some((resourceId) =>
    context.supportAnswerResources?.has(resourceId) || context.supportStimuli?.has(resourceId))) {
    article.append(note(block.accessText));
  }
  return article;
}

export function createLessonContext(module, { assetBase } = {}) {
  const context = {
    assetBase,
    blocks: indexById(module.blocks),
    forms: indexById(module.inventory.forms),
    inventory: module.inventory,
    activities: indexById(module.activities),
    resources: indexById(module.resources),
    examples: indexById(module.examples),
    rubrics: indexById(module.assessment.rubrics),
    renderFallback: (id) => renderBlock({ ...context, inFallback: true }, id),
    anchoredChoices: (container, controls) => anchoredChoices(context, container, controls),
  };
  return context;
}

export function renderLesson(module, { assetBase, sectionId } = {}) {
  const context = createLessonContext(module, { assetBase });
  const node = element("div", "lesson-sections");
  const all = [...module.sections, ...module.studySets];
  const sections = sectionId ? all.filter(({ id }) => id === sectionId) : module.sections;
  for (const section of sections) {
    const region = element("section", "lesson-section");
    region.id = section.id;
    region.append(element("h2", "", section.title));
    for (const id of section.blockIds) region.append(renderBlock(context, id));
    if (section.role === "newInventory" && context.inventory.reviewed.length) {
      const reviewed = renderInventory(context, "reviewed");
      reviewed.prepend(element("h3", "", "Reviewed vocabulary and expressions"));
      region.append(reviewed);
    }
    node.append(region);
  }
  if (!sections.length) node.append(note("This lesson section is unavailable."));
  return node;
}

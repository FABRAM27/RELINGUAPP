const supportedLevels = "PRE_A1|A1|A2|B1|B2|C1";
const universalPattern = new RegExp(
  `^(${supportedLevels})(?:(_U[0-9]{2})_(?:L([0-9]{2})|CHECK|REVIEW([0-9]{2}))|_EXIT)$`,
);

function validateIdentity(meta, { language, stem }, fail) {
  if (meta.languageTag !== language) fail(`meta.languageTag: expected the source directory tag "${language}"`);
  if (meta.moduleId !== stem) fail(`meta.moduleId: expected the package stem "${stem}"`);
  if (meta.courseId !== `ULC-${language}`) fail(`meta.courseId: expected ULC-${language}`);
  if (!language.startsWith("x-")) {
    const [locale, privateUse] = language.split("-x-");
    let canonicalLocale;
    try {
      [canonicalLocale] = Intl.getCanonicalLocales(locale);
    } catch {
      fail(`meta.languageTag: unrecognized locale syntax "${language}"`);
    }
    if (canonicalLocale !== locale) {
      const preferred = privateUse ? `${canonicalLocale}-x-${privateUse}` : canonicalLocale;
      fail(`meta.languageTag: expected canonical tag "${preferred}"`);
    }
  }

  const [, level, unit, lessonNumber, reviewNumber] = universalPattern.exec(meta.universalModuleId) ?? [];
  if (meta.level !== level) fail("meta.level: disagrees with meta.universalModuleId");
  if (meta.unitId !== (unit && level + unit)) fail("meta.unitId: disagrees with meta.universalModuleId");
  if (unit === "_U00") fail("meta.unitId: unit numbering starts at 1");
  if (reviewNumber === "00") fail("meta.universalModuleId: review numbering starts at 1");
  if (!meta.levelDesignVersion.startsWith(`ULC-${meta.level}-`)) {
    fail("meta.levelDesignVersion: disagrees with meta.level");
  }

  const originalId = `${language}-${meta.universalModuleId}`;
  if (meta.moduleType === "supplement") {
    const suffix = meta.moduleId.slice(originalId.length);
    if (meta.parentModuleId !== originalId || !meta.moduleId.startsWith(originalId) ||
        !/^_SUP[0-9]{3,}$/u.test(suffix) || !/[1-9]/u.test(suffix)) {
      fail("meta.moduleId: supplement must extend its original language module ID with a nonzero _SUP suffix");
    }
  } else if (meta.moduleId !== originalId) {
    fail(`meta.moduleId: expected "${originalId}" from the universal ID and language tag`);
  }
  if (meta.moduleType === "lesson") {
    if (meta.unitLessonNumber !== Number(lessonNumber)) {
      fail("meta.unitLessonNumber: disagrees with the universal lesson ID suffix");
    }
    if (meta.levelLessonNumber < meta.unitLessonNumber || meta.coursePosition < meta.levelLessonNumber) {
      fail("meta.coursePosition: course, level, and unit lesson numbers are out of order");
    }
  }

  if (meta.history.length !== meta.revision) fail("meta.history: expected one change per revision");
  if (meta.history[0].date !== meta.createdOn || !meta.history[0].affected.includes(meta.moduleId)) {
    fail("meta.history[0]: creation must record meta.createdOn and the module ID");
  }
  for (const [index, entry] of meta.history.entries()) {
    if (entry.revision !== index + 1) fail(`meta.history[${index}].revision: revisions must be consecutive and ordered`);
    if (index > 0 && entry.date < meta.history[index - 1].date) {
      fail(`meta.history[${index}].date: revision dates must be chronological`);
    }
  }
  if (meta.revision > 1 && meta.history.at(-1).date !== meta.revisedOn) {
    fail("meta.revisedOn: does not match the most recent revision date");
  }
}

function indexById(records, path, fail) {
  const index = new Map();
  for (const record of records) {
    if (index.has(record.id)) fail(`${path}: duplicate ID "${record.id}"`);
    index.set(record.id, record);
  }
  return index;
}

function resolve(index, id, path, fail) {
  if (!index.has(id)) fail(`${path}: unresolved reference "${id}"`);
  return index.get(id);
}

function exactIds(records, expected, path, fail) {
  const actual = new Set(records.map(({ id }) => id));
  const missing = expected.filter(id => !actual.has(id));
  const expectedSet = new Set(expected);
  const extra = [...actual].filter(id => !expectedSet.has(id));
  if (missing.length || extra.length) {
    fail(`${path}: missing IDs [${missing.join(", ")}], unexpected IDs [${extra.join(", ")}]`);
  }
}

function validateGraph(nodes, edges, path, fail) {
  const ids = new Set(nodes.map(node => node.id));
  const paths = new Set();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      fail(`${path}: edge ${edge.from} → ${edge.to} references a node outside this graph`);
    }
    const signature = JSON.stringify([edge.from, edge.to, edge.relation]);
    if (paths.has(signature)) fail(`${path}: duplicate edge ${edge.from} → ${edge.to} (${edge.relation})`);
    paths.add(signature);
  }
}

function validateExtension(block, fail) {
  const { data } = block;
  const path = `blocks.${block.id}.data`;
  validateGraph(data.data, data.relationships, `${path}.relationships`, fail);
  const states = new Set(data.states);
  const transitions = new Set();
  if (!states.has(data.initialState)) fail(`${path}.initialState: state "${data.initialState}" is undeclared`);
  for (const transition of data.transitions) {
    const { from, to, control } = transition;
    const stateControl = JSON.stringify([from, control]);
    if (!states.has(from) || !states.has(to)) {
      fail(`${path}.transitions: undeclared state in ${from} → ${to}`);
    }
    if (transitions.has(stateControl)) fail(`${path}.transitions: duplicate control "${control}" in state "${from}"`);
    transitions.add(stateControl);
  }
  if (block.required) fail(`${path}.extensionId: required extension "${data.extensionId}" v${data.version} is unsupported`);
}

function checkMarkdown(span, path, fail) {
  const text = span.value.replace(/(`+)[^`\n]*?\1/gu, "");
  if (/<\/?[a-z][\w:-]*(?:\s[^<>]*?|\s*)\/?>|<!--|<!doctype|<\?/iu.test(text)) {
    fail(`${path}: raw HTML is outside the supported Markdown subset`);
  }
}

function validateQuestion(activity, question, blocks, fail) {
  const { id, solution, choices } = question;
  const path = `activities.${activity.id}.questions.${id}`;
  const ownedChoices = new Map(choices.map(choice => [choice.id, choice]));
  for (const key of solution.keys ?? []) {
    if (!ownedChoices.has(key)) fail(`${path}.solution.keys: choice "${key}" belongs to a different or unknown question`);
  }
  if (solution.kind === "order" && solution.keys.length !== choices.length) {
    fail(`${path}.solution.keys: ordering must cover every choice`);
  }
  if (activity.kind === "trueFalse" && choices.length !== 2) {
    fail(`${path}.choices: true/false requires two choices`);
  }
  if (solution.kind === "pairs") {
    const leftUsed = new Set();
    for (const { left, right } of solution.pairs) {
      if (ownedChoices.get(left)?.group !== "left" || ownedChoices.get(right)?.group !== "right") {
        fail(`${path}.solution.pairs: "${left}" and "${right}" must be this question's left and right choices`);
      }
      if (leftUsed.has(left)) fail(`${path}.solution.pairs: left choice "${left}" has multiple answers`);
      leftUsed.add(left);
    }
    if (leftUsed.size !== choices.filter(choice => choice.group === "left").length) {
      fail(`${path}.solution.pairs: matching must cover each left choice`);
    }
  }

  for (const { anchor, id: choiceId } of choices) {
    if (!anchor) continue;
    const anchorPath = `${path}.choices.${choiceId}.anchor`;
    const block = resolve(blocks, anchor.blockId, `${anchorPath}.blockId`, fail);
    if (anchor.nodeId) {
      if (block.type !== "diagram" || !block.data.nodes.some(node => node.id === anchor.nodeId)) {
        fail(`${anchorPath}.nodeId: "${anchor.nodeId}" is absent from diagram "${block.id}"`);
      }
    } else if (block.type !== "table" || !block.data.rows[anchor.row - 1]?.[anchor.column - 1]) {
      fail(`${anchorPath}: row ${anchor.row}, column ${anchor.column} is absent from table "${block.id}"`);
    }
  }
}

export function validateModuleSemantics(module, source, fail) {
  const { meta, alignment, inventory, blocks, sections, activities, examples, resources, coverage, studySets, assessment } = module;
  validateIdentity(meta, source, fail);

  const newItems = [...inventory.words, ...inventory.expressions];
  const questions = activities.flatMap(activity => activity.questions);
  const indexes = {
    source: indexById(meta.sources, "meta.sources", fail),
    objective: indexById(alignment.objectives, "alignment.objectives", fail),
    item: indexById([...newItems, ...inventory.reviewed], "inventory", fail),
    form: indexById(inventory.forms, "inventory.forms", fail),
    example: indexById(examples, "examples", fail),
    block: indexById(blocks, "blocks", fail),
    activity: indexById(activities, "activities", fail),
    question: indexById(questions, "activities.questions", fail),
    resource: indexById(resources, "resources", fail),
    rubric: indexById(assessment.rubrics, "assessment.rubrics", fail),
  };
  indexById(alignment.requirements, "alignment.requirements", fail);
  indexById(inventory.support, "inventory.support", fail);
  indexById(sections, "sections", fail);
  indexById(studySets, "studySets", fail);
  indexById(questions.flatMap(question => question.choices), "activities.questions.choices", fail);
  indexById(blocks.filter(block => block.type === "flashcards").flatMap(block => block.data.cards), "blocks.cards", fail);
  indexById(blocks.flatMap(block => {
    if (block.type === "diagram") return block.data.nodes;
    if (block.type === "extension") return block.data.data;
    return [];
  }), "blocks.nodes", fail);

  const referenceTypes = {
    sourceId: "source",
    objectiveIds: "objective",
    itemId: "item",
    itemIds: "item",
    formId: "form",
    formIds: "form",
    exampleIds: "example",
    blockIds: "block",
    dependsOn: "block",
    fallbackBlockId: "block",
    activityIds: "activity",
    questionIds: "question",
    resourceIds: "resource",
    modelResourceIds: "resource",
    rubricIds: "rubric",
    comprehension: "question",
    production: "question",
    promptedResponse: "question",
    mixedRetrieval: "question",
  };
  function validateReferences(value, path) {
    if (Array.isArray(value)) {
      value.forEach((record, index) => validateReferences(record, `${path}[${record?.id ?? index}]`));
    } else if (value && typeof value === "object") {
      for (const [key, entry] of Object.entries(value)) {
        const field = path ? `${path}.${key}` : key;
        const type = Object.hasOwn(referenceTypes, key) && referenceTypes[key];
        if (type) {
          for (const id of Array.isArray(entry) ? entry : [entry]) resolve(indexes[type], id, field, fail);
        } else {
          validateReferences(entry, field);
        }
      }
    }
  }
  validateReferences(module, "");

  exactIds(inventory.words, alignment.expectedWordIds, "inventory.words vs alignment.expectedWordIds", fail);
  exactIds(inventory.expressions, alignment.expectedExpressionIds, "inventory.expressions vs alignment.expectedExpressionIds", fail);
  if (inventory.cumulativeCoreCount !== inventory.priorCoreCount + inventory.words.length) {
    fail("inventory.cumulativeCoreCount: must equal priorCoreCount plus new words");
  }
  if (inventory.cumulativeExpressionCount !== inventory.priorExpressionCount + inventory.expressions.length) {
    fail("inventory.cumulativeExpressionCount: must equal priorExpressionCount plus new expressions");
  }
  const lexicalCount = inventory.targetLexicalCount;
  if (lexicalCount && lexicalCount.total !== lexicalCount.priorCount + lexicalCount.newEntries.length) {
    fail("inventory.targetLexicalCount.total: must equal priorCount plus new entries");
  }
  for (const form of inventory.forms) {
    if (!form.id.startsWith(`${meta.languageTag}_FORM_`)) fail(`inventory.forms.${form.id}: incorrect language namespace`);
  }
  for (const support of inventory.support) {
    if (!support.id.startsWith(`${meta.languageTag}_SUP_`)) fail(`inventory.support.${support.id}: incorrect language namespace`);
  }
  for (const expression of inventory.expressions) {
    const names = expression.slots.map(slot => slot.name);
    if (new Set(names).size !== names.length) fail(`inventory.expressions.${expression.id}.slots: duplicate slot name`);
  }

  const blockOrder = new Map();
  const activityOrder = new Map();
  const questionOrder = new Map();
  const reachableExamples = new Set();
  for (const section of sections) {
    for (const id of section.blockIds) {
      if (blockOrder.has(id)) fail(`sections.${section.id}.blockIds: "${id}" has more than one primary location`);
      blockOrder.set(id, blockOrder.size);
      const block = indexes.block.get(id);
      for (const exampleId of block.data.exampleIds ?? []) reachableExamples.add(exampleId);
      for (const dependency of block.dependsOn) {
        if (!blockOrder.has(dependency) || dependency === id) {
          fail(`blocks.${id}.dependsOn: "${dependency}" must precede the dependent block (forward or cyclic dependency)`);
        }
      }
      for (const activityId of block.data.activityIds ?? []) {
        if (activityOrder.has(activityId)) continue;
        activityOrder.set(activityId, activityOrder.size);
        for (const question of indexes.activity.get(activityId).questions) questionOrder.set(question.id, questionOrder.size);
      }
    }
  }

  for (const block of blocks) {
    if (!blockOrder.has(block.id)) fail(`blocks.${block.id}: no primary location in the section sequence`);
    const path = `blocks.${block.id}.data`;
    if (block.type === "text") checkMarkdown(block.data.markdown, `${path}.markdown`, fail);
    if (block.type === "disclosure") checkMarkdown(block.data.content, `${path}.content`, fail);
    if (block.type === "table") {
      for (const [index, row] of block.data.rows.entries()) {
        if (row.length !== block.data.headers.length) fail(`${path}.rows[${index}]: row width must match headers`);
      }
    }
    if (block.type === "diagram") validateGraph(block.data.nodes, block.data.edges, `${path}.edges`, fail);
    if (block.type === "extension") validateExtension(block, fail);
  }

  for (const activity of activities) {
    if (activity.required && !activityOrder.has(activity.id)) {
      fail(`activities.${activity.id}: required activity is unreachable from the section sequence`);
    }
    for (const question of activity.questions) validateQuestion(activity, question, indexes.block, fail);
  }

  const activityItems = new Map(activities.map(activity => [
    activity.id,
    new Set(activity.questions.flatMap(question => question.itemIds)),
  ]));
  for (const item of newItems) {
    for (const exampleId of item.exampleIds) {
      if (!indexes.example.get(exampleId).itemIds.includes(item.id)) {
        fail(`inventory.${item.id}.exampleIds: "${exampleId}" does not identify this item`);
      }
    }
    for (const activityId of item.activityIds) {
      if (!activityItems.get(activityId).has(item.id)) {
        fail(`inventory.${item.id}.activityIds: "${activityId}" does not identify this item`);
      }
    }
  }

  exactIds(coverage.map(record => ({ id: record.itemId })), newItems.map(item => item.id), "coverage", fail);
  const coveredItems = new Set();
  const evidence = new Map([...indexes.block, ...indexes.example, ...indexes.question]);
  for (const record of coverage) {
    const { itemId, ...links } = record;
    if (coveredItems.has(itemId)) fail(`coverage: duplicate record for "${itemId}"`);
    coveredItems.add(itemId);
    for (const [field, ids] of Object.entries(links)) {
      for (const id of ids) {
        const proof = resolve(evidence, id, `coverage.${itemId}.${field}`, fail);
        if (!proof.itemIds.includes(itemId)) fail(`coverage.${itemId}.${field}: "${id}" does not identify this item`);
        if (indexes.question.has(id) && !questionOrder.has(id)) {
          fail(`coverage.${itemId}.${field}: "${id}" is unreachable from the section sequence`);
        }
        if (indexes.example.has(id) && !reachableExamples.has(id)) {
          fail(`coverage.${itemId}.${field}: "${id}" is unreachable from the section sequence`);
        }
      }
    }
    if (record.comprehension?.some(id => record.production.includes(id))) {
      fail(`coverage.${itemId}.production: must use questions distinct from comprehension`);
    }
    if (record.mixedRetrieval) {
      const lastPrompt = Math.max(...record.promptedResponse.map(id => questionOrder.get(id)));
      if (record.mixedRetrieval.some(id => questionOrder.get(id) <= lastPrompt)) {
        fail(`coverage.${itemId}.mixedRetrieval: must follow and be distinct from prompted response`);
      }
    }
  }

  for (const requirement of alignment.requirements) {
    const path = `alignment.requirements.${requirement.id}`;
    const inheritedPrerequisite = requirement.kind === "prerequisite" && alignment.prerequisites.length;
    if (!requirement.blockIds.length && !requirement.questionIds.length && !inheritedPrerequisite) {
      fail(`${path}: source requirement has no implementing block or question`);
    }
    for (const id of requirement.questionIds) {
      if (!questionOrder.has(id)) fail(`${path}.questionIds: "${id}" is unreachable from the section sequence`);
    }
  }

  const questionOwners = new Map(activities.flatMap(activity => activity.questions.map(question => [question.id, activity.id])));
  for (const [index, criterion] of assessment.criteria.entries()) {
    const path = `assessment.criteria[${index}]`;
    const scopedActivities = new Set(criterion.activityIds);
    for (const id of scopedActivities) {
      if (!assessment.activityIds.includes(id)) fail(`${path}.activityIds: "${id}" is outside the assessment plan`);
    }
    for (const id of criterion.questionIds ?? []) {
      const activityId = questionOwners.get(id);
      if (!assessment.activityIds.includes(activityId) || (scopedActivities.size && !scopedActivities.has(activityId))) {
        fail(`${path}.questionIds: "${id}" does not belong to an activity in this assessment pool`);
      }
    }
    if (criterion.outOf !== undefined) {
      const scored = (criterion.questionIds ?? criterion.activityIds.flatMap(id => indexes.activity.get(id).questions.map(q => q.id)))
        .filter(id => indexes.question.get(id).points > 0).length;
      if (criterion.outOf !== scored || criterion.minimumCorrect > criterion.outOf) {
        fail(`${path}: minimumCorrect and outOf must match the pool of ${scored} scored decisions`);
      }
    }
  }
  for (const rubric of assessment.rubrics) {
    if (rubric.bands.some((band, index) => index > 0 && band.score <= rubric.bands[index - 1].score)) {
      fail(`assessment.rubrics.${rubric.id}.bands: scores must be unique and strictly increasing`);
    }
    if (rubric.minimum !== undefined && !rubric.bands.some(band => band.score === rubric.minimum)) {
      fail(`assessment.rubrics.${rubric.id}.minimum: no band has the minimum score`);
    }
  }
}

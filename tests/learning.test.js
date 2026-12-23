import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";

import { loadPackage } from "../scripts/content/source.js";
import { planLesson } from "../src/learning.js";
import { appendixB1, assessmentFixture, authenticSHA256, repository } from "./support/content-fixtures.js";

const originalDigests = {
  "01": authenticSHA256,
  "02": "4bc8b33baa54baeff1a52e7dc3b6c79dec5362eb610a26aafc96af4cec27e7b7",
  "03": "d03cb6efdbeacdcb2f022718cc0d2632a81336ec51b177bb666edab6282a332d",
};

async function readBokmalLesson(number) {
  const stem = `nb-PRE_A1_U01_L${number}`;
  const path = join(repository, "lessons", "nb", `${stem}.zip`);
  const bytes = await readFile(path).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!bytes || createHash("sha256").update(bytes).digest("hex") !== originalDigests[number]) return null;
  const { moduleBytes } = await loadPackage({ kind: "zip", language: "nb", stem, path });
  return JSON.parse(moduleBytes);
}

test("Lesson 1 retains each session's reading and places its complete work in one destination", async (t) => {
  const lesson = await readBokmalLesson("01");
  if (!lesson) return t.skip("The original lesson archive is unavailable");
  const plan = planLesson(lesson);
  const blocks = new Map(lesson.blocks.map((block) => [block.id, block]));
  const activities = new Map(lesson.activities.map((activity) => [activity.id, activity]));
  const mainReferences = lesson.sections.flatMap(({ blockIds }) => blockIds);
  const sessionReferences = lesson.studySets.flatMap(({ blockIds }) => blockIds);
  assert.equal(mainReferences.length, 79);
  assert.equal(new Set(mainReferences).size, 79);
  assert.equal(sessionReferences.length, 81);
  assert.deepEqual(new Set(sessionReferences), new Set(mainReferences));

  const lessonBlocks = new Set([...plan.sectionReadings.values()].flat());
  for (const { blockIds } of plan.destinations.values()) {
    for (const blockId of blockIds) lessonBlocks.add(blockId);
  }
  assert.deepEqual(lessonBlocks, new Set(mainReferences));

  for (const [index, session] of plan.sessions.entries()) {
    const authored = lesson.studySets[index].blockIds;
    const sessionReading = new Set(session.reading);
    const sessionWork = new Set(session.destinations.flatMap(({ blockIds }) => blockIds));
    assert.deepEqual(session.reading, authored.filter(id => sessionReading.has(id)));
    assert.ok(authored.every(id => sessionReading.has(id) || sessionWork.has(id)));
    for (const { blockIds } of session.destinations) {
      const inSession = new Set(blockIds);
      const authoredWork = authored.filter(id => !sessionReading.has(id));
      const authoredWorkSet = new Set(authoredWork);
      assert.deepEqual(blockIds.filter(id => authoredWorkSet.has(id)), authoredWork.filter(id => inSession.has(id)));
    }
  }

  const actual = plan.sessions.map((session) => {
    assert.equal(session.destinations.length, 1);
    const [{ kind, blockIds, activityIds }] = session.destinations;
    const decks = blockIds.filter((id) => blocks.get(id).type === "flashcards").length;
    const questions = activityIds.reduce((total, id) => total + activities.get(id).questions.length, 0);
    return [kind, decks, activityIds.length, questions];
  });
  assert.deepEqual(actual, [
    ["practice", 2, 5, 38],
    ["practice", 2, 4, 44],
    ["practice", 2, 4, 38],
    ["practice", 1, 11, 53],
    ["assessment", 0, 5, 23],
  ]);
  assert.deepEqual(plan.sessions.map(({ reading }) => reading.filter((id) => blocks.get(id).type === "inventoryTable")), [
    ["b-0002"], ["b-0002"], ["b-0002"], ["b-0003"], [],
  ]);
  assert.equal(plan.sessions[4].reading.length, 0);
  assert.equal(plan.extras.length, 0);
  assert.deepEqual(plan.sectionDestinations.get("sec-0005").map(({ id }) => id), [...plan.destinations.keys()]);
  assert.deepEqual(plan.sectionReadings.get("sec-0005"), []);
  const assessment = plan.sessions[4].destinations[0];
  assert.deepEqual(assessment.entries.filter(({ retry }) => retry).map(({ activityIds }) => activityIds), [["a-0028"], ["a-0029"]]);
  for (const entry of assessment.entries.filter(({ retry }) => retry)) {
    assert.deepEqual(entry.requires, ["a-0025", "a-0026", "a-0027"]);
  }
  assert.ok(assessment.blockIds.includes("b-0071"), "assessment instructions are available with the tasks");
  assert.ok(plan.sessions[0].destinations[0].blockIds.includes("b-0033"), "practice includes its defined example dependency");
  assert.ok(!plan.sessions[0].destinations[0].blockIds.includes("b-0002"), "practice excludes the unrelated inventory table");
});

test("mixed sessions distinguish diagnostic practice from assessment and preserve order", async (t) => {
  const [second, third] = await Promise.all([readBokmalLesson("02"), readBokmalLesson("03")]);
  if (!second || !third) return t.skip("The original lesson 2 or 3 archive is unavailable");
  const expected = [
    [["practice", ["a-0023", "a-0024", "a-0025", "a-0026", "a-0029"]],
      ["assessment", ["a-0027", "a-0028"]]],
    [["assessment", ["a-0026", "a-0027"]], ["practice", ["a-0028"]]],
  ];
  for (const [index, lesson] of [second, third].entries()) {
    lesson.blocks.forEach((block) => { block.title = "Changed label"; });
    lesson.studySets.forEach((set) => { set.title = "Changed label"; });
    assert.deepEqual(planLesson(lesson).sessions.at(-1).destinations.map(({ kind, activityIds }) =>
      [kind, activityIds]), expected[index]);
  }
});

test("unscheduled work appears once while authored reuse remains in both sessions", async () => {
  const lesson = await appendixB1();
  const original = lesson.blocks.find(({ type }) => type === "activity");
  const other = { ...structuredClone(original), id: "b-0009" };
  lesson.blocks.push(other);
  lesson.sections[0].blockIds.push(other.id);
  lesson.studySets = [
    { id: "set-0001", title: "First", blockIds: [original.id] },
    { id: "set-0002", title: "Second", blockIds: [original.id] },
  ];
  const plan = planLesson(lesson);
  const [section] = lesson.sections;
  assert.equal(plan.sessions.length, 2);
  assert.deepEqual(plan.extras.map(({ id }) => id), [section.id]);
  const extra = plan.extras[0].destinations.find(({ kind }) => kind === "assessment");
  assert.equal(extra.blockIds.includes(original.id), false);
  assert.equal(extra.blockIds.includes(other.id), true);
  assert.equal(plan.sectionDestinations.get(section.id).length, 4);
  assert.equal(plan.sessions.every(({ destinations }) => destinations[0].blockIds.includes(original.id)), true);
});

test("an overview outside the authored session stays reachable in the primary section", async () => {
  const module = await appendixB1();
  const [section] = module.sections;
  section.role = "practice";
  const overview = module.blocks.find(({ subject }) => subject === "overview");
  const tasks = module.blocks.filter(({ type }) => ["activity", "flashcards"].includes(type));
  module.studySets = [{ id: "set-0001", title: "Selected work", blockIds: tasks.map(({ id }) => id) }];
  const plan = planLesson(module);
  assert.ok(plan.sectionReadings.get(section.id).includes(overview.id));
  assert.equal(plan.extras.length, 0);
  assert.deepEqual(plan.sessions[0].reading, []);
});

test("standalone checkpoint and level exit expose assessment without study sets", async () => {
  for (const moduleType of ["unitCheckpoint", "levelExit"]) {
    const module = await assessmentFixture({ level: "PRE_A1", unitId: moduleType === "unitCheckpoint" ? "PRE_A1_U01" : null,
      moduleType, prerequisites: [] });
    const { sessions, extras, destinations } = planLesson(module);
    assert.deepEqual(sessions, []);
    assert.equal(extras.length, 1);
    assert.equal(destinations.get(`${module.sections[0].id}-assessment`).activityIds.length, 2);
  }
});

test("a supporting block cannot expose the question's model audio or transcript", { timeout: 30_000 }, async (t) => {
  const module = await appendixB1();
  const support = module.blocks.find(({ type }) => type === "media");
  const activityBlock = module.blocks.find(({ type }) => type === "activity");
  activityBlock.dependsOn.push(support.id);
  const [question] = module.activities[0].questions;
  const audio = { delivery: "companion", format: "audio/wav", type: "listeningPassage", language: "en" };
  module.resources.push(
    { ...audio, id: "r-0002", path: "model.wav", caption: "Model recording", accessibility: "Model description" },
    { ...audio, id: "r-0003", path: "stimulus.wav", caption: "Stimulus caption", accessibility: "Answer-bearing transcript" },
  );
  support.data.resourceIds.push("r-0002", "r-0003");
  support.accessText = "Protected media description";
  question.modelResourceIds = ["r-0002"];
  question.resourceIds.push("r-0003");

  const cacheDir = await mkdtemp(join(tmpdir(), "relinguapp-learning-"));
  t.after(() => rm(cacheDir, { recursive: true, force: true }));
  const server = await createServer({
    root: repository,
    cacheDir,
    configFile: false,
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  t.after(() => server.close());
  await server.listen();
  const installedChromium = "/usr/bin/chromium";
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
    (!existsSync(chromium.executablePath()) && existsSync(installedChromium) ? installedChromium : undefined);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("**/work-fixture", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/work-fixture`);
  await page.evaluate(async (lesson) => {
    const { planLesson } = await import("/src/learning.js");
    const { renderWork } = await import("/src/work.js");
    const destination = planLesson(lesson).destinations.get(`${lesson.sections[0].id}-assessment`);
    document.body.append(renderWork(lesson, destination, { assetBase: new URL("media/", location.href).href }));
  }, module);

  const model = page.locator('audio[src$="model.wav"]');
  const transcript = page.getByText("Answer-bearing transcript");
  assert.equal(await model.count(), 0);
  assert.equal(await transcript.count(), 0);
  assert.equal(await page.getByText("Stimulus caption").count(), 0);
  assert.equal(await page.getByText("Protected media description").count(), 0);
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "Check answer" }).click();
  assert.equal(await model.count(), 1);
  assert.equal(await transcript.count(), 1);
});

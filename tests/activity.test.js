import assert from "node:assert/strict";
import { test } from "node:test";

import { matchesSolution } from "../src/activity.js";

test("bounded text follows the declared Unicode comparison", () => {
  const answer = (comparison, value) => ({ kind: "text", comparison, answers: [{ value }] });
  const exact = answer("exactNfc", "Å");
  assert.equal(matchesSolution("A\u030a", exact), true);
  assert.equal(matchesSolution(" Å", exact), false);
  assert.equal(matchesSolution("å", exact), false);
  assert.equal(matchesSolution("A", exact), false);

  const trimmed = answer("trimNfc", "Jeg er her.");
  assert.equal(matchesSolution("\u0085Jeg er her.\u202f", trimmed), true);
  assert.equal(matchesSolution("Jeg  er her.", trimmed), false);
  assert.equal(matchesSolution("Jeg er her", trimmed), false);

  const folded = answer("foldTrimNfc", "Straße İς");
  assert.equal(matchesSolution(" STRASSE i\u0307σ ", folded), true);
  assert.equal(matchesSolution(" STRASSE iσ ", folded), false);
});

test("selection, order, and matching use distinct declared comparison modes", () => {
  const keys = ["first", "second"];
  assert.equal(matchesSolution(["second"], { kind: "one", keys: ["second"] }), true);
  assert.equal(matchesSolution(["second", "first"], { kind: "one", keys: ["second"] }), false);
  assert.equal(matchesSolution(["second", "first"], { kind: "set", keys }), true);
  assert.equal(matchesSolution(["first", "first"], { kind: "set", keys }), false);
  assert.equal(matchesSolution(["second", "first"], { kind: "order", keys }), false);
  assert.equal(matchesSolution(keys, { kind: "order", keys }), true);

  const pairs = { kind: "pairs", pairs: [{ left: "left1", right: "right1" }, { left: "left2", right: "right2" }] };
  assert.equal(matchesSolution(new Map([["left2", "right2"], ["left1", "right1"]]), pairs), true);
  assert.equal(matchesSolution(new Map([["left2", "right1"], ["left1", "right2"]]), pairs), false);
  assert.equal(matchesSolution(new Map([["right1", "left1"], ["right2", "left2"]]), pairs), false);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  check,
  references,
  orderedEvidence,
  focusInput,
} from "./public/engine.js";

const sample = "view.innerHTML = comment\n09:31 Login failed\n09:32 ERROR 503";
test("timestamped events stay separate from code", () => {
  assert.equal(focusInput("code", sample), "view.innerHTML = comment");
  assert.equal(
    focusInput("log", sample),
    "09:31 Login failed\n09:32 ERROR 503",
  );
});
test("references preserve line identity without copying unrelated row data", () => {
  const rows = references(
    [...check("code", sample, true), ...check("log", sample, true)],
    sample,
  );
  assert.match(rows[0], /L1 · innerHTML/);
  assert.match(rows[1], /L2 · 09:31/);
  assert.doesNotMatch(rows[1], /503/);
  assert.match(rows[2], /L3 · 09:32 · 503/);
  const src = 'password="fictional"';
  assert.doesNotMatch(
    references(check("code", src, true), src)[0],
    /fictional/,
  );
});
test("ranking cannot add, duplicate, or drop evidence", () => {
  const rows = ["observation A", "observation B"];
  for (const raw of ["[1]", "[1,1]", "extra statement", "[0,1]", "[2,3]"]) {
    const doc = orderedEvidence(raw, rows, true);
    assert.match(doc, /1\. observation A\n2\. observation B/);
    assert.doesNotMatch(doc, /extra statement/);
  }
  assert.match(
    orderedEvidence("[2,1]", rows, false),
    /1\. observation B\n2\. observation A/,
  );
});
import { supportCheck } from "./public/engine.js";
test("model review may label but cannot rewrite a rule match", () => {
  const rows = ["L2 · innerHTML · textContent"];
  assert.match(supportCheck("[1]", rows, true), /Model match · L2/);
  const review = supportCheck("use innerHTML for plain text", rows, true);
  assert.match(review, /Recheck · L2/);
  assert.doesNotMatch(review, /use innerHTML/);
});
import { checkedLogNote } from "./public/engine.js";
test("suppress ungrounded log dates and status codes", () => {
  assert.match(checkedLogNote("2023-04-09 09:31", sample, true), /hidden/);
  assert.match(checkedLogNote("ERROR 502", sample, true), /hidden/);
  assert.equal(
    checkedLogNote("09:32 ERROR 503", sample, true),
    "09:32 ERROR 503",
  );
});

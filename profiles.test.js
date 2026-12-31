import test from "node:test";
import assert from "node:assert/strict";
import {
  endpoint,
  persist,
  restore,
  profileFor,
  parseLocalPlan,
} from "./public/profiles.js";
import { validate } from "./public/engine.js";

test("fresh offline installation uses rules, installed weights use the private local route", () => {
  assert.equal(restore(null, null).default.kind, "rules");
  assert.equal(restore(null, "local").default.kind, "builtin");
  assert.throws(() =>
    profileFor({ default: { kind: "builtin" } }, "log", null),
  );
});
test("role settings inherit but credentials do not flow to an override", () => {
  const settings = {
    default: {
      kind: "custom",
      url: "https://example.org/v1/",
      key: "never-persist",
      model: "planner",
    },
    code: { kind: "custom", url: "http://127.0.0.1:11434/v1", model: "coder" },
    log: { kind: "rules" },
  };
  assert.equal(profileFor(settings, "report").key, "never-persist");
  assert.equal(profileFor(settings, "code").key, "");
  assert.equal(profileFor(settings, "code").model, "coder");
  assert.equal(profileFor(settings, "log").kind, "rules");
  assert.ok(!persist(settings).includes("never-persist"));
  assert.equal(restore(persist(settings)).code.model, "coder");
});
test("reject embedded credentials, queries and insecure remote endpoints", () => {
  for (const url of [
    "http://example.org",
    "https://user:pass@example.org",
    "https://example.org?key=oops",
    "file:///data",
  ])
    assert.throws(() => endpoint(url));
  assert.equal(
    endpoint("http://localhost:11434/v1/"),
    "http://localhost:11434/v1",
  );
});
test("old endpoints migrate and local planner output must pass the allowlist", () => {
  assert.equal(
    restore('{"url":"https://example.org","model":"old"}').default.model,
    "old",
  );
  assert.deepEqual(
    validate(parseLocalPlan('{"steps":["report","verify","log"]}')),
    ["log", "verify", "report"],
  );
  assert.throws(() => validate(parseLocalPlan('{"steps":["custom-action"]}')));
});

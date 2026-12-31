import test from "node:test";
import assert from "node:assert/strict";
import { validate, check, plan, search, chat } from "./public/engine.js";
test("bilingual routing", () => {
  assert.deepEqual(plan("分析日志并生成报告"), ["log", "verify", "report"]);
  assert.deepEqual(plan("review code and search knowledge"), [
    "code",
    "kb",
    "verify",
  ]);
});
test("reject arbitrary, duplicate or malformed stages", () => {
  for (const s of ["[]", "null", '["code","code"]', '["shell"]', "text"])
    assert.throws(() => validate(s));
  assert.deepEqual(validate('["report","log"]'), ["log", "report"]);
});
test("line evidence and masking", () => {
  const hit = check("code", 'abc\npassword="fictional"', true);
  assert.match(hit[0], /L2/);
  assert.doesNotMatch(hit[0], /fictional/);
  assert.equal(check("log", "Login failed\nERROR 503").length, 2);
});
test("retrieve and cap", () => {
  assert.equal(search("trace", ["trace", "other"]), "trace");
  assert.equal(search("知识", ["知识条目", "别的"]), "知识条目");
});
test("reject remote plain HTTP", async () =>
  assert.rejects(chat({ url: "http://example.com" }, "", ""), /HTTPS/));

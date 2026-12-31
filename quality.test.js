import assert from "node:assert/strict";
import test from "node:test";
import { observe, logEvent } from "./public/observations.js";
import { mask, markdown, windowsOf } from "./public/delivery.js";
import { stage, formatReport, indexes } from "./public/workflow.js";
import { plan } from "./public/engine.js";

test("separate duration, queue and counter values from errors", () => {
  const lines = [
    "INFO time=503 ms",
    "INFO queue depth=512",
    "08:34 INFO error count=0",
    "INFO ticket=401 closed",
    "INFO event=1401",
    "INFO 登录失败次数：0",
  ];
  assert.deepEqual(observe("log", lines.join("\n"), true), []);
});
test("timestamp and response status on distinct rows", () => {
  const found = observe(
    "log",
    "07:12 用户认证未通过\n07:16 INFO latency=502\n08:17 GET / status=504",
    false,
  );
  assert.equal(found.length, 2);
  assert.equal(found[0].meta, "07:12");
  assert.equal(found[1].meta, "08:17 · 504");
  assert.equal(found[1].line, 3);
  assert.equal(
    logEvent("2026-10-08T16:12:55Z http_status=502").time,
    "16:12:55",
  );
});
test("comments, quoted text and comparisons are not executable writes", () => {
  const input =
    '// eval(code)\n/*\neval(note)\n*/\nconst x = "node.innerHTML = input";\nnode.innerHTML === rhs';
  assert.deepEqual(observe("code", input, false), []);
});
test("bracket notation, multiline and quoted keys preserve location", () => {
  const found = observe(
    "code",
    'item["innerHTML"]\n = content\n{"apiKey":"EXAMPLE"}',
    true,
  );
  assert.deepEqual(
    found.map((f) => f.line),
    [1, 3],
  );
  assert.ok(!JSON.stringify(found).includes("EXAMPLE"));
});
test("mask typical sensitive fields including quoted JSON before export", () => {
  const sample =
    '{"password":"FAKE_VALUE"}\nclientSecret = "FAKE_VALUE"\nAuthorization: Bearer FAKE_VALUE\nname@example.test\n口令：FAKE_VALUE';
  assert.doesNotMatch(mask(sample), /FAKE_VALUE|name@example/);
});
test("default download omits all uncontrolled strings", () => {
  const h = {
    q: 'api_key = "FAKE_VALUE"',
    filename: "FAKE_VALUE",
    model: "FAKE_VALUE",
    items: [{ role: "kb", text: "FAKE_VALUE", ms: 12 }],
  };
  assert.doesNotMatch(markdown(h, true), /api_key|FAKE_VALUE/);
  assert.match(markdown(h, true, true), /REDACTED/);
  assert.doesNotMatch(markdown(h, true, true), /FAKE_VALUE/);
});
test("split by byte count without losing UTF-8 characters or source lines", () => {
  const text = "事件:👍\n".repeat(5000) + "end";
  const parts = windowsOf(text);
  assert.equal(parts.map((p) => p.text).join(""), text);
  let n = 1;
  for (const p of parts) {
    assert.ok(Buffer.byteLength(p.text) <= 2700);
    assert.equal(p.start, n);
    n += p.text.split("\n").length - 1;
  }
});
test("reject unsupported, repeated and nonnumeric model IDs", () => {
  for (const x of ["[0]", "[1,1]", '["1"]', "[99]", "[1.5]", "bad input"])
    assert.deepEqual(indexes(x, 3), []);
});
test("unverified matches remain visible but separate in the report", () => {
  const rendered = formatReport(
    [
      { state: "pending", ref: "L1" },
      { state: "matched", ref: "L2" },
    ],
    true,
  );
  assert.match(rendered, /Matched to source.*\nL2\n\nNeeds review.*\nL1/);
});
const fake = (raw) => ({
  source: "07:12 Login failed\n09:17 ERROR 502",
  lines: ["07:12 Login failed", "09:17 ERROR 502"],
  rows: [],
  en: true,
  profile: { kind: "builtin" },
  query: async () => raw,
  signal: new AbortController().signal,
  progress: () => {},
  historyRows: [],
});
test("untrusted model text cannot add an event or date to a log review", async () => {
  const input = fake("09:17 returned 200 in 2024");
  const result = await stage({ ...input, role: "log" });
  assert.doesNotMatch(result.text, /200|2024/);
  assert.match(result.text, /L2 · 09:17 · 502/);
});
test("malformed verification demotes all, no invented statements in report", async () => {
  const input = fake("[2,900]");
  await stage({ ...input, role: "log" });
  await stage({ ...input, role: "verify" });
  const report = await stage({ ...input, role: "report" });
  assert.ok(input.rows.every((x) => x.state === "pending"));
  assert.match(report.text, /2 pending/);
  assert.doesNotMatch(report.text, /900/);
});
test("bounded verification across batches keeps the last line", async () => {
  const input = fake("[1]");
  input.lines = Array.from({ length: 21 }, () => "06:15 ERROR 501");
  input.source = input.lines.join("\n");
  await stage({ ...input, role: "log" });
  await stage({ ...input, role: "verify" });
  const report = await stage({ ...input, role: "report" });
  assert.equal(input.rows.filter((x) => x.state === "matched").length, 3);
  assert.match(report.text, /L21 · 06:15 · 501/);
});
test("stop signal terminates the remaining chunks", async () => {
  const ac = new AbortController(),
    input = fake("[]");
  let calls = 0;
  await assert.rejects(
    stage({
      ...input,
      source: "a".repeat(15000),
      role: "log",
      signal: ac.signal,
      query: async () => {
        calls++;
        ac.abort();
        return "[]";
      },
    }),
    { name: "AbortError" },
  );
  assert.equal(calls, 1);
});
test("negative instructions do not add report or knowledge stages", () => {
  assert.deepEqual(
    plan("Review code. Do not search knowledge or generate a report."),
    ["code", "verify"],
  );
  assert.deepEqual(plan("分析日志，不需要报告。"), ["log", "verify"]);
});
import { search } from "./public/engine.js";
test("filter other named projects before knowledge excerpts reach a model", () => {
  const notes = ["蓝海项目的值班人是甲。\n云帆项目的值班人是乙。"];
  assert.equal(search("查询月光项目的值班人。", notes), "");
  assert.equal(
    search("请问云帆项目的值班人是谁？", notes),
    "云帆项目的值班人是乙。",
  );
  assert.equal(
    search("What is the label for Juniper?", ["Meadow label is 50."]),
    "",
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import { retrieve, search } from "./public/retrieval.js";
import { locate } from "./public/locator.js";
import { stage } from "./public/workflow.js";
import { snapshot } from "./public/archive.js";
import { markdown } from "./public/delivery.js";

test("Project names and identifiers stay distinct", () => {
  const docs = [
    "Sunset Pro label is REF-310.",
    "SunsetPro label is REF-31.",
    "Oak tag is REF-3.",
  ];
  assert.equal(search("REF-3", docs), docs[2]);
  assert.equal(search("REF-311", docs), "");
  assert.equal(search("What is the label for SunsetPro?", docs), docs[1]);
  assert.equal(search("红棉项目的负责人", ["白棉项目的联系人是甲。"]), "");
});
test("Alias matches preserve original wording and physical line", () => {
  const doc = {
    id: "x",
    title: "周会记录",
    body: "\r\n春风项目上线日期为周五。\r\n\r\n春风项目联系人是周正。",
    rev: 7,
  };
  const [hit] = retrieve("请问春风项目的负责人是谁？", [doc]);
  assert.equal(hit.line, 4);
  assert.equal(hit.text, "春风项目联系人是周正。");
  assert.equal(hit.rev, 7);
  assert.equal(retrieve("春风发布", [doc])[0].line, 2);
  assert.equal(retrieve("春风项目的预算是多少？", [doc]).length, 0);
});
test("Title and paragraph can jointly answer a question", () => {
  const doc = { title: "Harbor", body: "Overview\nRelease label is T-431" };
  assert.equal(retrieve("Harbor's release tag", [doc])[0].line, 2);
  assert.equal(retrieve("Harbor", [doc])[0].line, 1);
});
test("Exact wording before synonyms, repeated excerpts deduplicated", () => {
  const docs = [
    "Meadow owner is Pat.",
    "Meadow contact is Kay.",
    "Meadow contact is Kay.",
  ];
  const r = retrieve("Meadow contact", docs);
  assert.equal(r.length, 2);
  assert.equal(r[0].text, docs[1]);
});
test("Overlapping chunks retain the original source line", () => {
  const docs = ["first\n" + "。".repeat(545) + "REF-38210 is active."];
  const [hit] = retrieve("REF-38210", docs);
  assert.equal(hit.line, 2);
  assert.match(hit.text, /REF-38210/);
});
test("No-match and empty inputs never select arbitrary passages", () => {
  assert.equal(search("检索知识库", ["红松发布日"]), "");
  assert.equal(search("search the knowledge base", ["look up documents"]), "");
  assert.equal(search(" ", ["hello"]), "");
});
test("KB model selection preserves the matching citation and excludes it from exports", async () => {
  const citations = retrieve("Harbor", [
    {
      id: "one",
      rev: 1,
      title: "PrivateTitle",
      body: "Harbor first.\nHarbor second.",
    },
  ]);
  const output = await stage({
    role: "kb",
    q: "Harbor",
    citations,
    profile: { kind: "builtin" },
    signal: new AbortController().signal,
    query: async () => "[2]",
    en: true,
  });
  assert.deepEqual(output.sources, [
    { id: "one", rev: 1, title: "PrivateTitle", line: 2 },
  ]);
  assert.match(output.text, /L2.*second/);
  const h = {
    steps: ["kb"],
    items: [{ role: "kb", ms: 10, ...output }],
    rows: [],
    q: "Harbor",
  };
  assert.doesNotMatch(
    JSON.stringify(snapshot({ title: "Check", rounds: [h] })),
    /Harbor|PrivateTitle/,
  );
  assert.doesNotMatch(markdown(h, true), /Harbor|PrivateTitle/);
});
const project = [
  { links: [{ to: 1, line: 3 }], lines: 5, issue: 0 },
  {
    links: [
      { to: 0, line: 1 },
      { to: null, line: 2 },
    ],
    lines: 6,
    issue: 0,
  },
  { links: [], lines: 3, issue: 2 },
];
const locals = [
  { path: "index.ts", symbols: [{ name: "runCheck", line: 5, kind: "fn" }] },
  { path: "lib/draw.ts", symbols: [] },
  { path: "other.ts", symbols: [] },
];
const h = { project, locals };
test("Project questions accept Chinese paths, spaces, and Windows separators", () => {
  const example = {
    project,
    locals: [locals[0], { path: "组件/用户 视图.tsx", symbols: [] }, locals[2]],
  };
  for (const q of [
    "谁引用了用户 视图.tsx？",
    "Who imports 组件\\用户 视图.tsx?",
    "用户 视图.tsx 被谁引用了？",
  ]) {
    const hits = locate(example, q);
    assert.equal(hits.length, 1, q);
    assert.equal(hits[0].line, 3, q);
  }
  assert.equal(locate(example, "谁引用了新用户 视图.tsx？").length, 0);
});
test("File names take precedence over structural keywords and file IDs", () => {
  for (const name of [
    "imports.ts",
    "cycles.ts",
    "F01.ts",
    "syntax.ts",
    "missing.ts",
  ]) {
    const example = {
      project,
      locals: [locals[0], { path: name, symbols: [] }, locals[2]],
    };
    assert.deepEqual(
      locate(example, name).map((hit) => hit.i),
      [1],
      name,
    );
    assert.equal(locate(example, "Who imports " + name + "?")[0].line, 3, name);
  }
  assert.equal(locate(h, "Who imports redraw.ts?").length, 0);
  assert.equal(locate(h, "Who imports draw.ts.bak?").length, 0);
});
test("Project questions distinguish incoming and outgoing dependencies", () => {
  assert.equal(locate(h, "谁引用了 draw.ts？")[0].line, 3);
  assert.equal(locate(h, "Who imports F02?")[0].i, 0);
  assert.equal(locate(h, "F02 引用了什么？").length, 2);
  assert.equal(locate(h, "Who imports nonexistent.ts?").length, 0);
});
test("Symbols, cycles and incomplete matches link to specific source lines", () => {
  assert.equal(locate(h, "Where is runCheck defined?")[0].line, 5);
  assert.equal(locate(h, "循环依赖").length, 2);
  assert.equal(locate(h, "未匹配")[0].line, 2);
  assert.equal(locate(h, "syntax errors")[0].i, 2);
});
test("Saved project navigation stays within valid file and line boundaries", () => {
  assert.equal(locate({ project }, "F02:L3")[0].line, 3);
  assert.equal(locate({ project }, "F02:L30").length, 0);
  assert.equal(locate({ project }, "F99").length, 0);
  assert.equal(locate({ project }, "runCheck").length, 0);
});

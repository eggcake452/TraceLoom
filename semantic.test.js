import test from "node:test";
import assert from "node:assert/strict";
import { retrieve, questions } from "./public/retrieval.js";
import { cosine, semanticIndex } from "./public/semantic.js";
import { centralFile, neighborhood } from "./public/map.js";
import { stage } from "./public/workflow.js";
import { markdown } from "./public/delivery.js";
import { snapshot } from "./public/archive.js";
const docs = [
  {
    id: "n1",
    title: "Schedule",
    body: "Aster ships on Monday.\nAster owner is John.",
    rev: "one",
  },
  { id: "n2", title: "Directory", body: "Cloud owner is Claire.", rev: "two" },
];
const signal = new AbortController().signal;
test("Independent questions preserve order and source IDs", () => {
  const r = retrieve("Who owns Cloud? When does Aster ship?", docs);
  assert.deepEqual(
    r.map((x) => [x.id, x.line, x.part]),
    [
      ["n2", 1, 0],
      ["n1", 1, 1],
    ],
  );
  assert.deepEqual(questions("Who owns Aster and Cloud?"), [
    "Who owns Aster",
    "Who owns Cloud",
  ]);
  assert.deepEqual(questions("青檀和玉竹的联系人是谁？"), [
    "青檀的联系人",
    "玉竹的联系人",
  ]);
  assert.equal(questions("A;B;C;D").length, 3);
});
test("A heading is scoped to the following lines in that note", () => {
  const r = retrieve("玉竹项目支持时段", [
    "青檀项目\n支持时段为晚上。\n玉竹项目\n支持时段为早上。",
  ]);
  assert.equal(r.length, 1);
  assert.equal(r[0].line, 4);
  assert.equal(r[0].context, "玉竹项目");
  assert.equal(retrieve("玉竹项目预算", ["玉竹项目\n\n预算为 35。"]).length, 0);
  assert.equal(retrieve("玉竹项目预算", ["玉竹项目", "预算为 35。"]).length, 0);
});
test("Cross-note results disclose missing clauses and keep excerpts out of history", async () => {
  const q = "Aster owner; Cloud owner; Zephyr owner",
    citations = retrieve(q, docs);
  const r = await stage({
    role: "kb",
    q,
    profile: { kind: "rules" },
    citations,
    signal,
    en: true,
  });
  assert.match(r.text, /2 notes/);
  assert.match(r.text, /No citation for question 3/);
  assert.deepEqual(
    r.sources.map((s) => s.id),
    ["n1", "n2"],
  );
  const h = {
    items: [{ role: "kb", ms: 10, ...r }],
    steps: ["kb"],
    q,
    rows: [],
  };
  for (const output of [
    markdown(h, true),
    JSON.stringify(snapshot({ title: "Example", rounds: [h] })),
  ])
    assert.doesNotMatch(output, /John|Claire|Directory|Schedule/);
});
test("Distinct evidence is preferred before repeating the same note", () => {
  const r = retrieve("Aster", [
    docs[0],
    { id: "more", body: "Aster version 2." },
  ]);
  assert.deepEqual(
    r.map((x) => x.id),
    ["n1", "more", "n1"],
  );
});
test("Cosine normalizes scores, rejects degenerate vectors", () => {
  assert.equal(cosine([0, 2], [0, 7]), 1);
  assert.equal(cosine([0, 2], [4, 0]), 0);
  assert.throws(() => cosine([0], [5]));
  assert.throws(() => cosine([2], [2, 1]));
});
test("Semantic matches are marked and never override a stronger keyword answer", async () => {
  const index = semanticIndex(async (input) =>
    input.map((s) =>
      s.startsWith("query:") || s.includes("Claire") ? [1, 0] : [0, 1],
    ),
  );
  const r = await index.search("Person in charge", docs, 3, signal);
  assert.equal(r[0].id, "n2");
  assert.equal(r[0].semantic, true);
  const r2 = await index.search("Aster owner", docs, 3, signal);
  assert.equal(r2[0].id, "n1");
});
test("Vector cache respects revisions and explicit invalidation", async () => {
  const sizes = [];
  const index = semanticIndex(async (input) => {
    sizes.push(input.length);
    return input.map(() => [1, 2]);
  });
  await index.search("unmatched", docs, 3, signal);
  await index.search("changed", docs, 3, signal);
  await index.search(
    "fresh",
    [{ ...docs[0], rev: "edit" }, docs[1]],
    3,
    signal,
  );
  index.clear();
  await index.search("again", docs, 3, signal);
  assert.deepEqual(sizes, [4, 1, 3, 4]);
});
test("Vector candidates require exact numeric identifiers", async () => {
  const index = semanticIndex(() => {
    throw Error("Unexpected encoding");
  });
  assert.deepEqual(
    await index.search("ID-333", [{ id: 1, body: "ID-3334" }], 3, signal),
    [],
  );
});
test("Cancellation and edits discard in-flight results", async () => {
  const ac = new AbortController();
  const index = semanticIndex(async (input) => {
    ac.abort();
    return input.map(() => [1, 1]);
  });
  await assert.rejects(index.search("paraphrase", docs, 3, ac.signal), {
    name: "AbortError",
  });
  const second = semanticIndex(async (input) => {
    second.clear();
    return input.map(() => [1, 1]);
  });
  await assert.rejects(
    second.search("paraphrase", docs, 3, signal),
    /Index changed/,
  );
});
test("Large libraries limit encoder requests to 96 passages, in batches of 16", async () => {
  const sizes = [];
  const index = semanticIndex(async (input) => {
    sizes.push(input.length);
    return input.map(() => [1, 2]);
  });
  await index.search(
    "general",
    [{ id: "long", body: "entry\n".repeat(550) }],
    3,
    signal,
  );
  assert.equal(
    sizes.reduce((a, b) => a + b),
    97,
  );
  assert.equal(Math.max(...sizes), 16);
});
test("No fabricated source when Qwen rejects related passages", async () => {
  const r = await stage({
    role: "kb",
    q: "question",
    citations: [{ text: "Unrelated", semantic: true, id: "one", line: 1 }],
    profile: { kind: "builtin" },
    query: async () => "[]",
    signal,
    en: true,
  });
  assert.match(r.text, /Insufficient/);
  assert.deepEqual(r.sources, []);
});
const graph = [
  { links: [{ line: 2, to: 1 }] },
  {
    links: [
      { line: 4, to: 2 },
      { line: 5, to: null },
    ],
  },
  { links: [{ line: 1, to: 1 }] },
  { links: [] },
];
test("Graph groups preserve direction and actual source line", () => {
  const i = centralFile(graph),
    r = neighborhood(graph, i);
  assert.equal(i, 1);
  assert.deepEqual(
    r.incoming.map((x) => [x.from, x.line, x.cycle]),
    [
      [2, 1, true],
      [0, 2, false],
    ],
  );
  assert.deepEqual(
    r.outgoing.map((x) => [x.to, x.line, x.cycle]),
    [
      [2, 4, true],
      [null, 5, false],
    ],
  );
});
test("Isolated modules and a self-reference have no duplicate arrows", () => {
  assert.deepEqual(neighborhood(graph, 3), { incoming: [], outgoing: [] });
  const r = neighborhood([{ links: [{ to: 0, line: 1 }] }], 0);
  assert.equal(r.incoming.length, 0);
  assert.equal(r.outgoing.length, 1);
  assert.equal(r.outgoing[0].cycle, true);
});

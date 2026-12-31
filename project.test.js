import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import {
  planFiles,
  analyzeProject,
  summarize,
  projectData,
  projectText,
  limits,
} from "./public/project.js";
import { snapshot, restoreRounds } from "./public/archive.js";
import { markdown } from "./public/delivery.js";

const file = (name, text = "") => new File([text], name);
const run = (map) =>
  analyzeProject(
    ts,
    planFiles(Object.entries(map).map(([p, v]) => file(p, v))).entries,
  );
test("Paths are sorted, project output and hidden files are skipped", () => {
  const files = [
    "z.ts",
    "src/view.tsx",
    "src/view.tsx",
    ".env",
    ".git/info.md",
    "node_modules/p/a.js",
    "out/a.ts",
    "../parent.js",
    "dist/app.js",
    "build/a.jsx",
    "main.min.js",
    "logo.png",
    "foo\u202e.ts",
  ].map((x) => file(x));
  const p = planFiles(files);
  assert.deepEqual(
    p.entries.map((x) => x.path),
    ["src/view.tsx", "z.ts"],
  );
  assert.equal(p.ignored.duplicate, 1);
  assert.equal(
    Object.values(p.ignored).reduce((a, x) => a + x, 0),
    files.length - 2,
  );
});
test("Count, individual size and total size ceilings are inclusive", () => {
  const size = limits.single;
  const large = Array.from({ length: 9 }, (_, i) => ({
    name: i + ".ts",
    size,
  }));
  const p = planFiles([{ name: "huge.ts", size: size + 1 }, ...large]);
  assert.equal(p.size, limits.bytes);
  assert.deepEqual(p.ignored, { large: 1, capacity: 1 });
  assert.equal(
    planFiles(Array.from({ length: 81 }, (_, i) => file(i + ".js"))).entries
      .length,
    80,
  );
});
test("Invalid UTF-8 and binary data are omitted before assigning IDs", async () => {
  const { project, locals, rejected } = await run({
    "a.ts": new Uint8Array([255, 254]),
    "b.ts": "\0",
    "c.ts": "import './d'",
    "d.ts": "export {}",
  });
  assert.deepEqual(rejected, ["a.ts", "b.ts"]);
  assert.equal(project[0].links[0].to, 1);
  assert.equal(locals[1].path, "d.ts");
});
test("Syntax trees count actual functions, class members and arrows without executing input", async () => {
  const { project, locals } = await run({
    "a.tsx":
      "// class NotReal {}\r\nconst label='function fake(){}';\r\nclass Panel { draw(){return <b>ok</b>;} }\r\nexport const twice=(n:number)=>2*n;\r\nthrow Error('Never execute this');\r\n",
  });
  const f = project[0];
  assert.equal(f.lines, 5);
  assert.equal(f.functions, 2);
  assert.equal(f.classes, 1);
  assert.deepEqual(
    locals[0].symbols.map((s) => [s.name, s.line]),
    [
      ["Panel", 3],
      ["draw", 3],
      ["twice", 4],
    ],
  );
});
test("Incomplete syntax reports file-local line numbers and does not invent links", async () => {
  const { project } = await run({
    "broken.ts": "import './other';\nexport const item=;",
    "other.js": "export function valid(){}",
  });
  assert.equal(project[0].issue, 2);
  assert.deepEqual(project[0].links, []);
  assert.equal(project[1].functions, 1);
  assert.match(projectText(project, false), /F01:L2/);
});
test("Resolve sibling, parent, index, emitted extensions and common module syntaxes", async () => {
  const { project } = await run({
    "pkg/core/index.ts": "export {main} from '../main.js';",
    "pkg/main.ts":
      "import './core';\nconst x=require('./other.cjs');\nimport('./next');\nimport 'react';\nexport const main=0;",
    "pkg/next.mts": "",
    "pkg/other.cjs": "module.exports={}",
  });
  assert.deepEqual(project[1].links, [
    { line: 1, to: 0 },
    { line: 2, to: 3 },
    { line: 3, to: 2 },
  ]);
  assert.equal(project[1].external, 1);
  assert.deepEqual(summarize(project).groups, [[0, 1]]);
});
test("Unselected modules stay unresolved and nonliteral expressions are ignored", async () => {
  const { project } = await run({
    "main.js":
      "import './absent';\nimport(name); // require('./fake')\nconst label=\"import './none'\";\nimport 'pkg';\nimport '../outside';",
  });
  assert.equal(project[0].links.length, 2);
  assert.equal(summarize(project).unresolved, 2);
  assert.equal(summarize(project).external, 1);
});
test("Separate cycles, self-edges and acyclic connections stay distinct", async () => {
  const { project } = await run({
    "a.js": "import './b';",
    "b.js": "import './a';import './c';",
    "c.js": "import './c';",
    "d.js": "import './a';",
  });
  const s = summarize(project);
  assert.deepEqual(s.groups, [[2], [0, 1]]);
  assert.deepEqual(s.flagged, [true, true, true, false]);
});
test("Text formats count physical lines including CRLF and empty files", async () => {
  const { project } = await run({
    "a.log": "a\r\nb\r\n",
    "b.md": "",
    "c.json": "{}\n",
    "d.txt": "function f(){}",
  });
  assert.deepEqual(
    project.map((f) => f.lines),
    [2, 0, 1, 1],
  );
  assert.equal(summarize(project).parsed, 0);
  assert.equal(summarize(project).functions, 0);
});
test("The reference budget is visible and only includes available links", async () => {
  const { project } = await run({ "all.ts": "import './a';\n".repeat(251) });
  assert.equal(project[0].links.length, 250);
  assert.equal(project[0].limited, true);
  assert.match(projectText(project, true), /first 250/i);
});
test("Default export and history exclude paths, source, identifiers and pasted notes", async () => {
  const { project, locals } = await run({
    "PRIVATE_FILE/main.ts":
      "import './PRIVATE_REF';\nexport function PRIVATE_SYMBOL(){return 'PRIVATE_TEXT'}",
  });
  const h = {
    project,
    locals,
    elapsed: 5,
    q: "PRIVATE_INPUT",
    steps: ["report"],
    rows: [],
    items: [{ role: "report", exportText: "PRIVATE_NOTE" }],
  };
  const clean = snapshot({ title: "Review", rounds: [h] });
  assert.doesNotMatch(JSON.stringify(clean), /PRIVATE/);
  assert.doesNotMatch(markdown(h, false), /PRIVATE/);
  assert.match(markdown(h, false, true), /PRIVATE_FILE/);
  assert.doesNotMatch(
    markdown(h, false, true),
    /PRIVATE_REF|PRIVATE_SYMBOL|PRIVATE_TEXT/,
  );
  const [restored] = restoreRounds(
    clean,
    (a, b) => a,
    (k) => k,
  );
  assert.equal(markdown(h, false), markdown(restored, false, true));
});
test("Archive validates file references and strips extra fields", async () => {
  const { project } = await run({ "index.ts": "import './a'" });
  const f = project[0];
  assert.throws(() => projectData([{ ...f, lines: -1 }]));
  assert.throws(() => projectData([{ ...f, links: [{ line: 1, to: 2 }] }]));
  assert.throws(() => projectData([{ ...f, links: [{ line: 2, to: null }] }]));
  assert.throws(() => projectData([{ ...f, kind: "html" }]));
  assert.deepEqual(
    projectData([{ ...f, source: "private", path: "private" }]),
    [f],
  );
});

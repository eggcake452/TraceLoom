import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { registerHistory } from "./history.mjs";
import { snapshot, restoreRounds } from "./public/archive.js";
import { advisoryTopics, unsupportedClaim } from "./public/advice.js";
import { markdown } from "./public/delivery.js";

const round = {
  q: "private-task",
  filename: "private-file",
  comment: "private-answer",
  labels: ["private-model"],
  model: "private-model",
  steps: ["kb", "report"],
  items: [
    {
      role: "kb",
      ms: 2,
      tool: "Local",
      text: "private-note",
      exportText: "1 excerpt",
    },
    {
      role: "report",
      ms: 1,
      tool: "Local",
      text: "private-note",
      exportText: "No matches",
    },
  ],
  rows: [],
  tokens: 17,
};
const entry = {
  title: "Saved",
  rounds: [round],
  revision: 0,
  key: "private-key",
};
test("Only structured fields survive archive round-trip", () => {
  const clean = snapshot(entry);
  assert.ok(!JSON.stringify(clean).includes("private"));
  const [saved] = restoreRounds(
    clean,
    (zh, en) => en,
    (k) => k,
  );
  assert.equal(markdown(saved, true), markdown(round, true));
  assert.equal(saved.items[0].text, "1 excerpt");
  assert.equal(saved.tokens, 17);
  assert.equal(
    snapshot({ ...entry, title: "password=fixture" }).title,
    "password=[REDACTED]",
  );
});
test("Invalid and out-of-order stages are rejected", () => {
  for (const steps of [
    ["kb", "kb"],
    ["unknown"],
    ["report", "kb"],
    [],
    ["kb"],
  ]) {
    assert.throws(() => snapshot({ ...entry, rounds: [{ ...round, steps }] }));
  }
  assert.throws(() =>
    snapshot({ ...entry, rounds: [{ ...round, items: [] }] }),
  );
  assert.throws(() => snapshot({ ...entry, rounds: Array(101).fill(round) }));
});
test("Interrupted runs keep completed steps only", () => {
  const copy = snapshot({
    ...entry,
    rounds: [
      {
        ...round,
        failed: "report",
        stopped: true,
        items: round.items.slice(0, 1),
      },
    ],
  });
  const [h] = restoreRounds(
    copy,
    (a, b) => b,
    (k) => k,
  );
  assert.equal(h.status, "Stopped");
  assert.ok(markdown(h, true).includes("Partial run"));
  assert.ok(!markdown(h, true).includes("No matches"));
});
test("Advice uses fixed generic topics and hides numeric claims", () => {
  const text = advisoryTopics(
    {
      ...round,
      rows: [
        { type: "html", ref: "private-ref" },
        { type: "html" },
        { type: "auth", meta: "09:31" },
      ],
    },
    false,
  );
  assert.doesNotMatch(text, /private|09:31/);
  assert.equal(text.split("\n").length, 2);
  assert.ok(unsupportedClaim("已检查 5 行"));
  assert.ok(unsupportedClaim("We found issues."));
  assert.ok(!unsupportedClaim(text));
});
async function storage(t) {
  const folder = mkdtempSync(join(tmpdir(), "loom-test-"));
  const previous = process.env.TRACELOOM_DATA_DIR;
  process.env.TRACELOOM_DATA_DIR = folder;
  let dbClose, server, origin;
  function start() {
    const app = express();
    server = app.listen(0, "127.0.0.1");
    return new Promise((resolve) =>
      server.once("listening", () => {
        origin = "http://127.0.0.1:" + server.address().port;
        dbClose = registerHistory(app, origin, (r) => r.get("test-user"));
        resolve();
      }),
    );
  }
  async function stop() {
    await new Promise((resolve) => server.close(resolve));
    dbClose();
  }
  t.after(async () => {
    await stop();
    if (previous === undefined) delete process.env.TRACELOOM_DATA_DIR;
    else process.env.TRACELOOM_DATA_DIR = previous;
    rmSync(folder, { recursive: true, force: true });
  });
  await start();
  const id = "/" + randomUUID();
  const call = (method = "GET", input, headers = {}, path = id) =>
    fetch(origin + "/history" + path, {
      method,
      headers: {
        origin,
        "content-type": "application/json",
        "test-user": "A",
        "X-Workspace": "A",
        ...headers,
      },
      body: input ? JSON.stringify(input) : undefined,
    });
  return {
    call,
    restart: async () => {
      await stop();
      await start();
    },
  };
}
test("A saved report survives a database restart", async (t) => {
  const { call, restart } = await storage(t);
  assert.equal((await call("PUT", entry)).status, 200);
  await restart();
  const saved = await (await call()).json();
  assert.equal(saved.title, "Saved");
  assert.doesNotMatch(JSON.stringify(saved), /private/);
  const [summary] = await (await call("GET", null, {}, "")).json();
  assert.equal(summary.reports, 1);
  assert.equal(summary.revision, 1);
  assert.ok(!("rounds" in summary));
});
test("Guest and account boundaries apply to reads and writes", async (t) => {
  const { call } = await storage(t);
  assert.equal(
    (await call("PUT", entry, { origin: "http://unrelated.invalid" })).status,
    403,
  );
  assert.equal(
    (await call("PUT", entry, { "X-Workspace": "stale" })).status,
    403,
  );
  assert.equal((await call("PUT", entry)).status, 200);
  const other = { "test-user": "B", "X-Workspace": "B" };
  assert.equal((await call("GET", null, other)).status, 404);
  assert.deepEqual(await (await call("GET", null, other, "")).json(), []);
  assert.equal(
    (await call("DELETE", null, { ...other, "If-Match": "1" })).status,
    409,
  );
  assert.equal((await call()).status, 200);
});
test("Stale tabs cannot overwrite newer results or revive deleted chats", async (t) => {
  const { call } = await storage(t);
  assert.equal((await call("PUT", entry)).status, 200);
  assert.equal((await call("PUT", entry)).status, 409);
  const updates = await Promise.all(
    ["A", "B"].map((title) => call("PUT", { ...entry, title, revision: 1 })),
  );
  assert.deepEqual(updates.map((x) => x.status).sort(), [200, 409]);
  assert.equal((await call("DELETE", null, { "If-Match": "1" })).status, 409);
  assert.equal((await call("DELETE", null, { "If-Match": "2" })).status, 204);
  assert.equal((await call("PUT", { ...entry, revision: 2 })).status, 409);
  assert.equal((await call()).status, 404);
});

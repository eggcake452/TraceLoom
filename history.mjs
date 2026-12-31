import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import { snapshot } from "./public/archive.js";

export function registerHistory(app, origin, owner) {
  let db;
  const dir = process.env.TRACELOOM_DATA_DIR || ".data";
  const router = express.Router();
  router.use((req, res, next) => {
    req.owner = owner(req);
    if (!req.owner || req.get("X-Workspace") !== req.owner)
      return res.sendStatus(403);
    if (
      req.method !== "GET" &&
      req.get("origin") !== origin &&
      !(
        origin.startsWith("http://localhost:") &&
        req.get("origin") === origin.replace("localhost", "127.0.0.1")
      )
    )
      return res.sendStatus(403);
    if (!db) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const store = new DatabaseSync(join(dir, "history.sqlite"));
      try {
        store.exec(
          "PRAGMA busy_timeout=1200; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS chats(owner TEXT,id TEXT,revision INTEGER,title TEXT,updated INTEGER,reports INTEGER,body TEXT,PRIMARY KEY(owner,id)); CREATE INDEX IF NOT EXISTS by_time ON chats(owner,updated DESC)",
        );
        db = store;
      } catch (e) {
        store.close();
        throw e;
      }
    }
    next();
  });
  router.get("/", (req, res) => {
    res.json(
      db
        .prepare(
          "SELECT id,revision,title,updated,reports FROM chats WHERE owner=? ORDER BY updated DESC",
        )
        .all(req.owner),
    );
  });
  router.get("/:id", (req, res) => {
    const row = db
      .prepare("SELECT body,revision FROM chats WHERE owner=? AND id=?")
      .get(req.owner, req.params.id);
    if (!row) return res.sendStatus(404);
    res.json({ ...JSON.parse(row.body), revision: row.revision });
  });
  router.put("/:id", express.json({ limit: "2mb" }), (req, res) => {
    const { revision } = req.body || {};
    if (
      !/^[a-f0-9-]{36}$/.test(req.params.id) ||
      !Number.isSafeInteger(revision) ||
      revision < 0
    )
      return res.sendStatus(400);
    let clean;
    try {
      clean = snapshot(req.body);
    } catch {
      return res.sendStatus(400);
    }
    const updated = Date.now(),
      reports = clean.rounds.filter((h) =>
        h.items.some((x) => x.role === "report"),
      ).length;
    const args = [
      clean.title,
      updated,
      reports,
      JSON.stringify(clean),
      req.owner,
      req.params.id,
    ];
    const result =
      revision === 0
        ? db
            .prepare(
              "INSERT OR IGNORE INTO chats(title,updated,reports,body,owner,id,revision) VALUES(?,?,?,?,?,?,1)",
            )
            .run(...args)
        : db
            .prepare(
              "UPDATE chats SET title=?, updated=?, reports=?, body=?, revision=revision+1 WHERE owner=? AND id=? AND revision=?",
            )
            .run(...args, revision);
    if (!result.changes) return res.sendStatus(409);
    res.json({ updated, revision: revision + 1, reports, title: clean.title });
  });
  router.delete("/:id", (req, res) => {
    const result = db
      .prepare("DELETE FROM chats WHERE owner=? AND id=? AND revision=?")
      .run(req.owner, req.params.id, req.get("If-Match") || "");
    res.sendStatus(result.changes ? 204 : 409);
  });
  router.use((err, req, res, next) =>
    res.sendStatus(err.status === 413 ? 413 : err.status === 400 ? 400 : 503),
  );
  app.use("/history", router);
  return () => db?.close();
}

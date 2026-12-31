import { pipeline } from "node:stream/promises";
import { spawn, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:net";
import express from "express";

const exe = ".local/llama/llama-server.exe";
const model = ".local/model.gguf";
export const localModel =
  process.platform === "win32" &&
  existsSync(exe) &&
  existsSync(model) &&
  process.env.LOCAL_AI !== "off"
    ? "Qwen2.5-1.5B"
    : null;
export const embeddingModel =
  process.platform === "win32" &&
  existsSync(exe) &&
  existsSync(".local/e5.gguf") &&
  process.env.LOCAL_AI !== "off"
    ? "multilingual-e5-small"
    : null;
const chatState = {},
  vectorState = {};
const secret = randomBytes(32).toString("hex");
const headers = {
  Authorization: "Bearer " + secret,
  "Content-Type": "application/json",
};
async function freePort() {
  const s = createServer();
  await new Promise((resolve, reject) =>
    s.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const port = s.address().port;
  await new Promise((resolve) => s.close(resolve));
  return port;
}
function device() {
  if (process.env.LOOM_DEVICE) return process.env.LOOM_DEVICE;
  const available = execFileSync(exe, ["--list-devices"], {
    windowsHide: true,
    encoding: "utf8",
    timeout: 16000,
  });
  return available.match(/(Vulkan\d+): NVIDIA/i)?.[1] || "none";
}
async function launch(state) {
  const vector = state === vectorState;
  const alias = vector ? embeddingModel : localModel;
  const basePort = await freePort();
  const base = "http://127.0.0.1:" + basePort;
  const gpu = vector ? "none" : device();
  const env = { LLAMA_API_KEY: secret };
  for (const n of [
    "SystemRoot",
    "PATH",
    "TEMP",
    "TMP",
    "LOCALAPPDATA",
    "APPDATA",
    "USERPROFILE",
    "ProgramData",
  ])
    if (process.env[n]) env[n] = process.env[n];
  const child = spawn(
    exe,
    [
      "-m",
      vector ? ".local/e5.gguf" : model,
      "--host",
      "127.0.0.1",
      "--port",
      String(basePort),
      "--device",
      gpu,
      "-ngl",
      gpu === "none" ? "0" : "99",
      "-c",
      ...(vector
        ? [
            "2048",
            "-ub",
            "2048",
            "-b",
            "2048",
            "--embeddings",
            "--pooling",
            "mean",
          ]
        : ["8192"]),
      "-np",
      "1",
      "--no-webui",
      "--no-slots",
      "--no-warmup",
      "-a",
      alias,
    ],
    { windowsHide: true, env, stdio: "ignore" },
  );
  state.worker = child;
  const reset = () => {
    if (state.worker === child) {
      state.worker = undefined;
      state.started = undefined;
    }
  };
  child.once("exit", reset);
  child.once("error", reset);
  for (let n = 0; n < 200 && state.worker === child; n++) {
    await wait(250);
    try {
      const r = await fetch(base + "/v1/models", {
        headers,
        signal: AbortSignal.timeout(900),
        redirect: "error",
      });
      if (r.ok && (await r.json()).data?.some((x) => x.id === alias))
        return base;
    } catch {}
  }
  child.kill();
  throw Error("Local inference failed to start");
}
const stop = () => {
  chatState.worker?.kill();
  vectorState.worker?.kill();
};
function idle(state) {
  state.timer = setTimeout(() => state.worker?.kill(), 300000);
  state.timer.unref();
}
async function ready(state) {
  clearTimeout(state.timer);
  state.started ??= launch(state);
  try {
    return await state.started;
  } catch (e) {
    state.started = undefined;
    throw e;
  }
}
process.on("exit", stop);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => process.exit(0));

export function registerLocal(app, origin, authorized) {
  function allowed(req) {
    return (
      (req.get("origin") === origin ||
        (origin.startsWith("http://localhost:") &&
          req.get("origin") === origin.replace("localhost", "127.0.0.1"))) &&
      authorized(req) &&
      req.is("application/json")
    );
  }
  let embeddingBusy = false;
  app.post(
    "/local/embeddings",
    express.json({ limit: "32kb" }),
    async (req, res) => {
      if (!embeddingModel) return res.sendStatus(404);
      if (!allowed(req)) return res.sendStatus(403);
      const input = req.body?.input;
      if (
        !Array.isArray(input) ||
        input.length < 1 ||
        input.length > 16 ||
        input.some(
          (x) =>
            typeof x !== "string" || !x.trim() || Buffer.byteLength(x) > 480,
        )
      )
        return res.sendStatus(400);
      if (embeddingBusy) return res.sendStatus(429);
      embeddingBusy = true;
      const ac = new AbortController();
      res.once("close", () => ac.abort());
      try {
        const base = await ready(vectorState);
        const r = await fetch(base + "/v1/embeddings", {
          method: "POST",
          headers,
          body: JSON.stringify({ input, model: embeddingModel }),
          signal: AbortSignal.any([ac.signal, AbortSignal.timeout(30000)]),
          redirect: "error",
        });
        if (!r.ok) return res.sendStatus(502);
        const { data } = await r.json();
        if (!Array.isArray(data) || data.length !== input.length)
          return res.sendStatus(502);
        const vectors = data
          .sort((a, b) => a.index - b.index)
          .map(({ embedding, index }, i) => {
            if (
              index !== i ||
              !Array.isArray(embedding) ||
              embedding.length !== 384 ||
              !embedding.every(Number.isFinite)
            )
              throw Error();
            return embedding;
          });
        res.json({ vectors });
      } catch {
        if (!ac.signal.aborted) res.sendStatus(503);
      } finally {
        embeddingBusy = false;
        idle(vectorState);
      }
    },
  );
  let occupied = false;
  app.post(
    "/local/chat/completions",
    express.json({ limit: "256kb" }),
    async (req, res) => {
      if (!localModel) return res.sendStatus(404);
      if (!allowed(req)) return res.sendStatus(403);
      const { messages, model: requested } = req.body || {};
      if (
        requested !== localModel ||
        !Array.isArray(messages) ||
        messages.length !== 2 ||
        messages.some(
          (m, i) =>
            m?.role !== ["system", "user"][i] || typeof m.content !== "string",
        )
      )
        return res.sendStatus(400);
      if (occupied) return res.sendStatus(429);
      if (messages.reduce((n, m) => n + m.content.length, 0) > 17000)
        return res.sendStatus(413);
      const ac = new AbortController();
      res.once("close", () => ac.abort());
      occupied = true;
      try {
        const base = await ready(chatState);
        const planning = req.body.planning === true;
        const choices = req.body.choices;
        const structured =
          !planning &&
          Number.isInteger(choices) &&
          choices >= 1 &&
          choices <= 24;
        const opts = {
          model: localModel,
          messages: messages.map(({ role, content }) => ({ role, content })),
          max_tokens: planning ? 64 : structured ? 128 : 360,
          temperature: 0,
          stream: req.body.stream === true,
          ...(req.body.stream === true
            ? { stream_options: { include_usage: true } }
            : {}),
        };
        if (planning)
          opts.response_format = {
            type: "json_schema",
            json_schema: {
              name: "workflow",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  steps: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: ["code", "log", "kb", "verify", "report"],
                    },
                    minItems: 1,
                    maxItems: 5,
                  },
                },
                required: ["steps"],
                additionalProperties: false,
              },
            },
          };
        if (structured)
          opts.response_format = {
            type: "json_schema",
            json_schema: {
              name: "choices",
              strict: true,
              schema: {
                type: "array",
                items: {
                  type: "integer",
                  enum: Array.from({ length: choices }, (_, i) => i + 1),
                },
                minItems: 0,
                maxItems: choices,
              },
            },
          };
        const r = await fetch(base + "/v1/chat/completions", {
          method: "POST",
          headers,
          body: JSON.stringify(opts),
          signal: AbortSignal.any([ac.signal, AbortSignal.timeout(100000)]),
          redirect: "error",
        });
        if (!r.ok)
          return res.sendStatus(
            r.status === 400 || r.status === 413 ? 413 : 502,
          );
        if (
          opts.stream &&
          r.headers.get("content-type")?.includes("text/event-stream")
        ) {
          res.set({
            "Content-Type": "text/event-stream; charset=utf-8",
            "X-Accel-Buffering": "no",
          });
          res.flushHeaders();
          await pipeline(r.body, res, { signal: ac.signal });
          return;
        }
        const data = await r.json();
        res.json({ choices: data.choices, usage: data.usage });
      } catch {
        if (res.headersSent) res.destroy();
        else if (!ac.signal.aborted) res.sendStatus(503);
      } finally {
        occupied = false;
        idle(chatState);
      }
    },
  );
}

import test from "node:test";
import assert from "node:assert/strict";
import { readCompletion } from "./public/stream.js";
function sse(raw) {
  const bytes = new TextEncoder().encode(raw);
  return new Response(
    new ReadableStream({
      start(c) {
        for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
        c.close();
      },
    }),
    { headers: { "content-type": "text/event-stream; charset=utf-8" } },
  );
}
const delta = (v) =>
  "data: " +
  JSON.stringify({ choices: [{ delta: { content: v } }] }) +
  "\r\n\r\n";
test("SSE keeps split UTF-8, CRLF, comments, usage and final marker", async () => {
  let calls = [],
    usage;
  const raw =
    ": keepalive\r\n\r\n" +
    delta("中文") +
    delta("🤝") +
    'data: {"choices":[],"usage":{"total_tokens":19}}\n\ndata: [DONE]';
  const text = await readCompletion(
    sse(raw),
    (d) => calls.push(d),
    (n) => (usage = n),
  );
  assert.equal(text, "中文🤝");
  assert.deepEqual(calls, ["中文", "🤝"]);
  assert.equal(usage, 19);
});
test("Incomplete streaming responses never become final evidence", async () => {
  await assert.rejects(readCompletion(sse(delta("partial"))), /Incomplete/);
  await assert.rejects(
    readCompletion(sse(delta("partial") + 'data: {"error":{}}\n\n')),
    /stream error/,
  );
  await assert.rejects(readCompletion(sse("data: [DONE]\n\n")), /Empty/);
  await assert.rejects(readCompletion(sse("data: broken\n\n")), SyntaxError);
});
test("A finish reason closes an event stream even without DONE", async () => {
  assert.equal(
    await readCompletion(
      sse(delta("some") + 'data: {"choices":[{"finish_reason":"length"}]}\n\n'),
    ),
    "some […]",
  );
});
test("JSON-only providers still work and empty responses fail", async () => {
  const r = Response.json({ choices: [{ message: { content: " ok " } }] });
  assert.equal(await readCompletion(r), "ok");
  await assert.rejects(readCompletion(Response.json({ choices: [] })), /Empty/);
});
test("Abort cancels the reader without consuming the remaining stream", async () => {
  let stream;
  const r = new Response(
    new ReadableStream({
      start(c) {
        stream = c;
        c.enqueue(new TextEncoder().encode(delta("first")));
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
  const value = readCompletion(r, () =>
    stream.error(new DOMException("Stopped", "AbortError")),
  );
  await assert.rejects(value, { name: "AbortError" });
});

test("Provider usage counts once per completion even for cumulative reports", async () => {
  const totals = [];
  const chunk = (value) => 'data: {"usage":{"total_tokens":' + value + "}}\n\n";
  await readCompletion(
    sse(delta("ok") + chunk(15) + chunk(18) + "data: [DONE]\n\n"),
    undefined,
    (n) => totals.push(n),
  );
  assert.deepEqual(totals, [18]);
});

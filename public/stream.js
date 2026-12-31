// A completion may be a single JSON document or a UTF-8 event stream.
export async function readCompletion(
  response,
  onText = () => {},
  onUsage = () => {},
) {
  let text = "",
    reason,
    done = false,
    totalTokens;
  function accept(event) {
    if (event.error) throw Error("Model stream error");
    const usage = event.usage?.total_tokens;
    if (Number.isSafeInteger(usage) && usage > 0) totalTokens = usage;
    const choice = event.choices?.[0];
    if (choice?.finish_reason) reason = choice.finish_reason;
    const delta = choice?.delta?.content ?? choice?.message?.content;
    if (typeof delta === "string" && delta) {
      text += delta;
      if (text.length > 64000) throw Error("Response too large");
      onText(delta, text);
    }
  }
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    accept(await response.json());
  } else {
    const reader = response.body
      .pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
      .getReader();
    let buffer = "",
      lines = [];
    function line(s) {
      if (s.startsWith("data:")) lines.push(s.slice(5).trimStart());
      if (s !== "" || !lines.length) return;
      const value = lines.join("\n").trim();
      lines = [];
      if (value === "[DONE]") done = true;
      else if (value) accept(JSON.parse(value));
    }
    try {
      let size = 0;
      while (!done) {
        const chunk = await reader.read();
        if (chunk.done) {
          line(buffer.trimEnd());
          line("");
          break;
        }
        size += chunk.value.length;
        if (size > 4000000) throw Error("Response too large");
        buffer += chunk.value;
        let i;
        while (!done && (i = buffer.indexOf("\n")) !== -1) {
          line(buffer.slice(0, i).replace(/\r$/, ""));
          buffer = buffer.slice(i + 1);
        }
      }
      if (!done && !reason) throw Error("Incomplete stream");
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  if (!text.trim()) throw Error("Empty model response");
  if (totalTokens) onUsage(totalTokens);
  return text.trim() + (reason === "length" ? " […]" : "");
}

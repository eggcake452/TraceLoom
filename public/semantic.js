import { retrieve, questions, section } from "./retrieval.js";
import { headBytes } from "./delivery.js";

export function cosine(a, b) {
  if (!a?.length || a.length !== b?.length)
    throw Error("Unexpected vector size");
  let dot = 0,
    left = 0,
    right = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    left += a[i] ** 2;
    right += b[i] ** 2;
  }
  const value = dot / Math.sqrt(left * right);
  if (!Number.isFinite(value)) throw Error("Invalid vector");
  return value;
}
function candidates(query, docs) {
  const ids = query.match(/\b[a-z_]*[-.]?\d+[\w.-]*\b/gi) || [];
  const project = query
    .match(/(?:^|[\s，,。]|知识库)([\p{Script=Han}]{2,12})项目/u)?.[1]
    ?.replace(/^(请问|查找|检索|查询)/, "");
  const tokens =
    query.toLowerCase().match(/[a-z0-9_-]{3,}|\p{Script=Han}{2}/gu) || [];
  const rows = [];
  for (const { body, id, rev, title = "" } of docs) {
    let heading = "";
    const pool = [];
    for (const [index, line] of body.split(/\r\n|[\r\n]/).entries()) {
      heading = section(line, heading);
      if (!line.trim() || line.trim() === heading) continue;
      const text = line.trim().slice(0, 550),
        full = [title, heading, text].join(" ").toLowerCase();
      if (project && !full.includes(project)) continue;
      if (ids.length) {
        const words = full.match(/[\w]+(?:[-.]\w+)*/g) || [];
        if (!ids.every((id) => words.includes(id.toLowerCase()))) continue;
      }
      const overlap = tokens.filter((token) => full.includes(token)).length;
      pool.push({
        id,
        rev,
        title,
        text,
        line: index + 1,
        context: heading,
        overlap,
      });
    }
    pool.sort((a, b) => b.overlap - a.overlap);
    for (const [rank, x] of pool.slice(0, 96).entries())
      rows.push({ ...x, rank });
  }
  return rows
    .sort((a, b) => a.rank - b.rank || b.overlap - a.overlap)
    .slice(0, 96);
}
export async function encode(input, signal) {
  const response = await fetch("/local/embeddings", {
    method: "POST",
    redirect: "error",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(65000)]),
  });
  if (!response.ok) throw Error("Local encoder unavailable");
  const { vectors } = await response.json();
  if (
    !Array.isArray(vectors) ||
    vectors.length !== input.length ||
    vectors.some((v) => v.length !== 384 || !v.every(Number.isFinite))
  )
    throw Error("Invalid embeddings");
  return vectors;
}
// A tab-local index contains just revision keys and vectors. Changing a note
// invalidates its rows without putting any vectors or note text in history.
export function semanticIndex(embed = encode) {
  const cache = new Map();
  let epoch = 0;
  function clear() {
    epoch++;
    cache.clear();
  }
  async function rank(query, docs, signal) {
    const rows = candidates(query, docs);
    if (!rows.length) return [];
    const current = epoch;
    const pending = [{ input: "query: " + headBytes(query, 455) }];
    for (const x of rows) {
      const key = JSON.stringify([x.id, x.rev, x.line]);
      if (x.rev && cache.has(key)) x.vector = cache.get(key);
      else
        pending.push({
          key,
          x,
          input:
            "passage: " +
            headBytes(
              [x.title.slice(0, 36), x.context.slice(0, 36), x.text]
                .filter(Boolean)
                .join(" · "),
              455,
            ),
        });
    }
    let q;
    for (let i = 0; i < pending.length; i += 16) {
      signal.throwIfAborted();
      const batch = pending.slice(i, i + 16);
      const vectors = await embed(
        batch.map((r) => r.input),
        signal,
      );
      signal.throwIfAborted();
      if (current !== epoch) throw Error("Index changed");
      batch.forEach(({ x, key }, n) => {
        if (!x) {
          q = vectors[n];
          return;
        }
        x.vector = vectors[n];
        if (x.rev) {
          if (cache.size >= 384) cache.delete(cache.keys().next().value);
          cache.set(key, x.vector);
        }
      });
    }
    const sorted = rows
      .map(({ vector, rank, overlap, ...x }) => ({
        ...x,
        semantic: true,
        score: cosine(q, vector),
      }))
      .sort((a, b) => b.score - a.score);
    // Show related passages as candidates, never as verified answers.
    return sorted.filter((x) => x.score >= sorted[0].score - 0.017).slice(0, 2);
  }
  async function search(query, docs, limit, signal) {
    const lexical = retrieve(query, docs, limit);
    const used = (x) => lexical.some((y) => y.line === x.line && y.id === x.id);
    const suggestions = [];
    const parts = questions(query);
    for (const [part, q] of parts.entries()) {
      if (!q || (parts.length === 1 && lexical.length >= limit)) break;
      if (parts.length > 1 && lexical.some((x) => x.part === part)) continue;
      const ranked = await rank(q, docs, signal);
      for (const x of ranked) {
        if (
          used(x) ||
          suggestions.some((y) => x.id === y.id && x.line === y.line)
        )
          continue;
        if (lexical.length && parts.length === 1 && ranked[0] !== x) continue;
        suggestions.push(parts.length > 1 ? { ...x, part } : x);
        if (parts.length > 1) break;
      }
    }
    if (parts.length === 1) return [...lexical, ...suggestions].slice(0, limit);
    const all = [...lexical, ...suggestions];
    const first = parts
      .map((_, i) => all.find((x) => x.part === i))
      .filter(Boolean);
    return [...first, ...all.filter((x) => !first.includes(x))].slice(0, limit);
  }
  return { clear, search };
}

import { readCompletion } from "./stream.js";
export { check, references } from "./observations.js";
import { endpoint } from "./profiles.js";
export const roles = ["code", "log", "kb", "verify", "report"];
export function plan(q) {
  const steps = [];
  if (/代码|源码|程序片段|code|source|review|eval\(|innerHTML/i.test(q))
    steps.push("code");
  if (/日志|登录|log|error|failed/i.test(q)) steps.push("log");
  if (!steps.length || /知识|检索|knowledge|search|查询/i.test(q))
    steps.push("kb");
  if (steps.some((x) => x != "kb")) steps.push("verify");
  if (/报告|总结|摘要|report|summar/i.test(q)) steps.push("report");
  const prompt = q.split("\n", 1)[0];
  const excluded = (role) =>
    role === "report"
      ? /(?:不要|不用|无需|不需要|不生成)[^，。；]*报告|(?:do not|don.t|without)[^.]*report/i.test(
          prompt,
        )
      : role === "kb" &&
        /(?:不要|不用|无需|不需要)[^，。；]*知识库|(?:do not|don.t|without)[^.]*knowledge/i.test(
          prompt,
        );
  return steps.filter((r) => !excluded(r));
}
export function validate(raw) {
  const data = JSON.parse(raw.replace(/^\s*\x60{3}(?:json)?|\x60{3}\s*$/g, ""));
  if (
    !Array.isArray(data) ||
    !data.length ||
    data.length > 5 ||
    new Set(data).size !== data.length ||
    data.some((x) => !roles.includes(x))
  )
    throw Error("Invalid workflow");
  return data.sort((a, b) => roles.indexOf(a) - roles.indexOf(b));
}
export { search } from "./retrieval.js";
export async function chat(
  config,
  system,
  input,
  signal,
  planning = false,
  events,
) {
  const local = config.kind === "builtin";
  const url = local
    ? "/local/chat/completions"
    : endpoint(config.url) + "/chat/completions";
  const r = await fetch(url, {
    method: "POST",
    redirect: "error",
    credentials: local ? "same-origin" : "omit",
    headers: {
      "Content-Type": "application/json",
      ...(!local && config.key
        ? { Authorization: "Bearer " + config.key }
        : {}),
    },
    body: JSON.stringify({
      model: config.model,
      ...(events ? { stream: true } : {}),
      messages: [
        { role: "system", content: system },
        { role: "user", content: input },
      ],
      ...(local ? { planning, choices: config.choices } : {}),
    }),
    signal,
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  return readCompletion(r, events?.text, events?.usage);
}

export function orderedEvidence(raw, rows, en) {
  let order = [];
  try {
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((n) => Number.isInteger(n) && n > 0 && n <= rows.length) &&
      new Set(parsed).size === rows.length &&
      parsed.length === rows.length
    )
      order = parsed;
  } catch {}
  const prefix = order.length
    ? en
      ? "Model-suggested review order"
      : "模型建议核对顺序"
    : en
      ? "Rule matches in original order"
      : "规则线索 · 按原顺序";
  const summary = (order.length ? order.map((i) => rows[i - 1]) : rows)
    .map((line, i) => i + 1 + ". " + line)
    .join("\n");
  return (
    prefix +
    "\n" +
    summary +
    "\n\n" +
    (en
      ? "Only rule matches are listed. Check the stage notes separately. A shared timestamp or adjacent lines do not establish a cause."
      : "仅列出规则线索。模型解读请在各步骤中单独核对。时间相近或行号相邻不能证明因果关系。")
  );
}
export function focusInput(role, source) {
  if (!["code", "log"].includes(role)) return source;
  const rows = source.split("\n");
  const logRow =
    /^\s*(?:\[?\d{2}:\d{2}|\[?\d{4}[-/]\d\d[-/]\d\d|\[?(?:ERROR|WARN|INFO|DEBUG|FATAL)\b)/i;
  const logs = rows.filter((row) => logRow.test(row));
  if (!logs.length) return source;
  return role === "log"
    ? logs.join("\n")
    : rows.filter((row) => !logRow.test(row)).join("\n");
}
export function supportCheck(raw, rows, en) {
  let selected = [];
  try {
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((i) => Number.isInteger(i) && i >= 1 && i <= rows.length)
    )
      selected = parsed;
  } catch {}
  return (
    rows
      .map(
        (line, i) =>
          (selected.includes(i + 1)
            ? en
              ? "Model match · "
              : "模型匹配 · "
            : en
              ? "Recheck · "
              : "待核实 · ") + line,
      )
      .join("\n") +
    "\n\n" +
    (en
      ? "These labels only compare lines with rule matches. Review each item manually."
      : "仅核对原始行与规则线索是否对应，仍需人工确认。")
  );
}
export function checkedLogNote(text, source, en) {
  const tokens =
    text.match(
      /\b(?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?|\d\d:\d\d(?::\d\d)?|[45]\d\d)\b/g,
    ) || [];
  if (tokens.some((token) => !source.includes(token)))
    return en
      ? "Model note hidden. It contained a date, time or status code missing from the source."
      : "解读中出现了原文没有的日期、时间或状态码，已隐藏该段。请直接查阅日志。";
  return text;
}

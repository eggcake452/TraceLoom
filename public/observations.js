// Lightweight lexical pass for JS-like snippets. Do not evaluate the input.
const advice = {
  eval: [
    "发现动态求值，请检查输入来源，优先使用结构化解析。",
    "Dynamic evaluation. Check the input source and prefer structured parsing.",
  ],
  html: [
    "发现 HTML 写入。渲染纯文本时建议使用 textContent。",
    "HTML write. Use textContent when rendering plain text.",
  ],
  secret: [
    "疑似硬编码凭据，请核实并轮换真实凭据。",
    "Possible embedded secret. Check and rotate if genuine.",
  ],
  auth: [
    "认证失败，请核对账号活动。",
    "Authentication failure. Check account activity.",
  ],
  service: [
    "服务错误，请核对相邻事件。",
    "Service error. Review adjacent events.",
  ],
};
const eventPrefix =
  /^\s*(?:\[?(?:\d\d:\d\d|\d{4}[-/]\d\d[-/]\d\d)|\[?(?:ERROR|WARN|INFO|DEBUG|FATAL)\b)/i;
const keyPattern =
  /^(?:(?:client|app|access|auth|db|user)[_-]?)?(?:api[_-]?key|secret|pass(?:word|wd)|token)$/i;

function lex(source) {
  const tokens = [];
  let line = 1;
  // Consume whole comments and strings before checking identifiers and operators.
  const patterns =
    /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|#[^\n]*|"(?:\\[\s\S]|[^"\\\n])*(?:"|(?=\n|$))|'(?:\\[\s\S]|[^'\\\n])*(?:'|(?=\n|$))|\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$)|\s+|[\w$]+|===?|!==?|=>|\+=|\?\.|./g;
  for (const match of source.matchAll(patterns)) {
    const s = match[0],
      ln = line;
    line += (s.match(/\n/g) || []).length;
    if (/^(?:\s|\/\/|\/\*|#)/.test(s)) continue;
    const literal = /^["'\x60]/.test(s);
    tokens.push({ ln, literal, s: literal ? s.slice(1, -1) : s });
  }
  return tokens;
}

function inspectCode(source, rows) {
  const tokens = lex(source),
    findings = [];
  const op = (i) => (tokens[i]?.literal ? undefined : tokens[i]?.s);
  for (let i = 0; i < tokens.length; i++) {
    const { s, literal, ln } = tokens[i];
    if (eventPrefix.test(rows[ln - 1])) continue;
    const bracket = literal && op(i - 1) === "[" && op(i + 1) === "]";
    const next = i + (bracket ? 2 : 1);
    let type;
    if (
      s === "eval" &&
      !literal &&
      op(next) === "(" &&
      op(i - 1) !== "function"
    )
      type = "eval";
    if (
      s === "innerHTML" &&
      (bracket || (!literal && [".", "?."].includes(op(i - 1)))) &&
      ["=", "+="].includes(op(next))
    )
      type = "html";
    if (
      keyPattern.test(s) &&
      (bracket || !literal || op(next) === ":") &&
      ["=", ":"].includes(op(next)) &&
      tokens[next + 1]?.literal &&
      tokens[next + 1].s.trim()
    )
      type = "secret";
    if (type)
      findings.push({
        line: ln,
        type,
        meta: type === "html" ? "innerHTML" : type === "eval" ? "eval" : "",
      });
  }
  return findings;
}

const httpField =
  /(?:\b(?:http[_-]?status(?:[_-]?code)?|status(?:[_-]?code)?|response[_-]?status)["']?\s*[:=]\s*["']?|\bHTTP(?:\/\d(?:\.\d)?)?\s+|\b(?:error|fatal|panic)\s*[: ]\s*)(401|5\d\d)\b(?!\s*(?:ms|bytes?|毫秒)\b)/i;
const severity =
  /(?:^|\s|\[)(?:ERROR|FATAL|PANIC)\b(?!(?:\s+count)?\s*[:=]\s*(?:0\b|false\b|null\b))|["']?(?:level|severity)["']?\s*[:=]\s*["']?(?:error|fatal|panic)\b/i;
const authEvent =
  /\b(?:login|sign[ -]?in|auth(?:entication)?|password)\s+(?:was\s+)?(?:failed|failure|denied|rejected)\b|\b(?:failed password|invalid credentials)\b|(?:登录|认证|鉴权)(?:失败|未通过|被拒绝)/i;
export function logEvent(row) {
  const status = row.match(httpField)?.[1] || "";
  const body = row.replace(
    /(?:登录|认证|鉴权)失败(?:次数|数)?\s*[:=：]\s*0\b|\b(?:login|sign[ -]?in|authentication)\s+fail(?:ed|ures?)\s+(?:count|total)\s*[:=]\s*0\b/gi,
    "",
  );
  const auth = status === "401" || authEvent.test(body);
  // Severity belongs to the record header, not arbitrary narrative text.
  const message = body.replace(
    /^\s*\[?(?:\d{4}[-/]\d\d[-/]\d\d[T ])?\d\d:\d\d(?::\d\d)?(?:\.\d+)?Z?\]?\s*/,
    "",
  );
  const error =
    status.startsWith("5") ||
    severity.test(
      message.match(/^(?:\[?(?:INFO|DEBUG|WARN)\b)/i)
        ? message.split(/\s+/)[0]
        : message,
    ) ||
    /服务(?:发生)?(?:异常|故障|错误)|任务(?:已)?中断/.test(body);
  const time =
    row.match(
      /(?:^|[^\d])([01]\d:[0-5]\d(?::[0-5]\d)?|2[0-3]:[0-5]\d(?::[0-5]\d)?)(?!\d)/,
    )?.[1] || "";
  return { auth, error, time, status };
}
export function observe(role, source, en) {
  const rows = source.split("\n");
  let findings = [];
  if (role === "code") findings = inspectCode(source, rows);
  else if (role === "log")
    rows.forEach((row, i) => {
      const { auth, error, time, status } = logEvent(row);
      if (auth)
        findings.push({
          line: i + 1,
          type: "auth",
          meta: [time, status === "401" ? status : ""]
            .filter(Boolean)
            .join(" · "),
        });
      if (error && (!auth || status.startsWith("5")))
        findings.push({
          line: i + 1,
          type: "service",
          meta: [time, status.startsWith("5") ? status : ""]
            .filter(Boolean)
            .join(" · "),
        });
    });
  const seen = new Set();
  return findings
    .filter((x) => {
      const key = x.line + "-" + x.type;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((x) => ({
      ...x,
      role,
      ref: ["L" + x.line, x.meta, advice[x.type][en ? 1 : 0]]
        .filter(Boolean)
        .join(" · "),
    }));
}
export function check(role, source, en) {
  return observe(role, source, en).map((item) => item.ref);
}
export const references = (hits) => [...new Set(hits)];

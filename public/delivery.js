import { projectText, fileId } from "./project.js";
// A report is assembled from controlled text. Never export task, model labels,
// filename, retrieved passages, interface errors, or free-form responses by default.
export function mask(input) {
  return input
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,
      (x) => "[REDACTED]" + "\n".repeat((x.match(/\n/g) || []).length),
    )
    .replace(
      /(\b(?:authorization|proxy-authorization|set-cookie|cookie)\s*:\s*)[^\r\n]*/gi,
      "$1[REDACTED]",
    )
    .replace(
      /((?:^|[^\w])["']?(?:[\w-]*(?:password|passwd|passphrase|secret|api[_-]?key|access[_-]?key|token)|密码|口令|密钥)["']?\s*[\]"']*\s*[:=：]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;]+)/gim,
      "$1[REDACTED]",
    )
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(
      /\b(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED]",
    )
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@")
    .replace(/[\w.+-]{1,96}@[\w.-]{1,254}\.[a-z]{2,}/gi, "[EMAIL]");
}
export function markdown(h, en, include = false) {
  const t = (zh, eng) => (en ? eng : zh);
  const names = {
    code: t("代码审查", "Code review"),
    log: t("日志分析", "Log analysis"),
    verify: t("结果复核", "Verification"),
    report: t("报告", "Report"),
    kb: t("知识检索", "Knowledge"),
  };
  const fence = (s) => {
    let size = 3;
    for (const m of s.matchAll(/~+/g)) size = Math.max(size, m[0].length + 1);
    const bar = "~".repeat(size);
    return bar + "text\n" + s + "\n" + bar;
  };
  if (h.project) {
    const report = [
      "# TraceLoom 0.8.0 · " + t("项目审查", "Project review"),
      fence(projectText(h.project, en)),
    ];
    if (include && h.locals)
      report.push(
        "## " + t("文件对应表", "File key"),
        fence(
          h.locals.map((f, i) => fileId(i) + " · " + mask(f.path)).join("\n"),
        ),
      );
    return report.join("\n\n");
  }
  const blocks = [
    "# TraceLoom 0.8.0",
    h.failed
      ? t(
          "任务未完成，以下仅含已完成步骤。",
          "Partial run. Completed stages only.",
        )
      : t("线索需人工核实。", "Review each finding against the original."),
  ];
  if (include)
    blocks.push(
      "## " + t("任务文本（自动遮盖）", "Task text (automatic masking)"),
      fence(mask(h.q)),
    );
  for (const item of h.items) {
    blocks.push(
      "## " + names[item.role] + " · " + item.ms + " ms",
      fence(
        item.exportText ||
          t("该步骤的原文未导出。", "Source material omitted."),
      ),
    );
  }
  return blocks.join("\n\n");
}

// Count encoded bytes instead of characters. Split even very long single lines
// without losing characters. Keep original line numbers across boundaries.
export function windowsOf(text, budget = 2700) {
  if (budget < 4) throw RangeError("Invalid byte budget");
  const result = [];
  let part = "",
    size = 0,
    line = 1,
    start = 1;
  function flush() {
    if (part) result.push({ start, text: part });
    part = "";
    size = 0;
    start = line;
  }
  for (const char of text) {
    const n = char.codePointAt(0),
      bytes = n <= 127 ? 1 : n <= 2047 ? 2 : n <= 65535 ? 3 : 4;
    if (size + bytes > budget) flush();
    part += char;
    size += bytes;
    if (char === "\n") {
      line++;
      if (size > budget * 0.8) flush();
    }
  }
  flush();
  return result;
}
export function headBytes(text, budget = 1000) {
  let out = "",
    len = 0;
  for (const char of text) {
    const n = char.codePointAt(0);
    len += n <= 127 ? 1 : n <= 2047 ? 2 : n <= 65535 ? 3 : 4;
    if (len > budget) break;
    out += char;
  }
  return out;
}

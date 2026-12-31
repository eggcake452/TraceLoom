// Free-form advice uses a closed vocabulary of topics, never snippets or findings.
const topics = {
  html: [
    "如果只显示纯文本，优先用 textContent，避免把内容当作 HTML 解析。",
    "Prefer textContent for plain text so that the browser does not parse the input as HTML.",
  ],
  secret: [
    "核实配置是否仅为示例，真实凭据应妥善保管并按需轮换。",
    "Check whether configuration values are examples. Store real credentials separately and rotate when necessary.",
  ],
  eval: [
    "核实输入类型，优先用结构化解析代替动态求值。",
    "Verify input types and prefer structured parsing over dynamic evaluation.",
  ],
  service: [
    "对照服务日志核对响应状态，不要仅凭时间相近判断原因。",
    "Compare response codes with service logs. Adjacent timestamps alone do not establish a cause.",
  ],
  auth: [
    "核对登录失败前后的账号活动，必要时与账号本人确认。",
    "Review account activity around failed logins. Check with the account owner when needed.",
  ],
};
export function advisoryTopics(round, en) {
  const types = [...new Set(round.rows.map((x) => x.type))].filter((k) =>
    Object.hasOwn(topics, k),
  );
  return (
    types.map((k) => "• " + topics[k][en ? 1 : 0]).join("\n") ||
    (en
      ? "Review evidence manually before sharing a report. Check the original material and remove sensitive details."
      : "分享报告前请人工核对原始资料和结论，移除敏感信息。")
  );
}
export function advisoryPrompt(en) {
  return en
    ? "Rewrite these checks in plain English, one bullet starting with a dash per check. Keep all points. No numbers or specific incidents."
    : "请把下面的建议整理成简单易懂的检查清单，用简体中文。每条一句，以 • 开头，保留所有要点。不要编造事件或数字。";
}
export function unsupportedClaim(text) {
  return /\d|已(?:经)?(?:检查|核实|检测|分析|发现|确认)|(?:we|I) (?:found|verified|checked|detected)\b/i.test(
    text,
  );
}

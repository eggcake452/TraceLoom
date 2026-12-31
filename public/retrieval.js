// Offline retrieval. Only query terms are expanded. Results are original excerpts.
const normalize = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/\broll back\b/g, "rollback")
    .replace(/\bback up\b/g, "backup")
    .replace(/[‐‑‒–−]/g, "-");
const families = [
  [
    "负责人",
    "联系人",
    "联络人",
    "对接人",
    "owner",
    "owners",
    "owns",
    "contact",
    "maintainer",
    "maintains",
    "maintain",
    "maintained",
    "leads",
    "lead",
    "led",
    "牵头",
    "主责人",
    "维护人",
  ],
  [
    "发布",
    "上线",
    "发版",
    "发行",
    "release",
    "deployment",
    "launch",
    "deployed",
    "ship",
    "ships",
    "shipped",
    "releases",
  ],
  ["回退", "回滚", "撤回版本", "rollback", "roll back", "revert"],
  ["步骤", "流程", "操作过程", "steps", "procedure", "process"],
  ["标签", "标记", "tag", "label"],
  ["备份", "backup", "back up"],
  ["值班人", "值班人员", "值班员", "on-call engineer"],
  ["值班", "轮值", "on-call", "on call"],
  ["文档", "手册", "说明书", "documentation", "manual"],
  ["恢复", "还原", "restore", "recovery"],
  ["版本", "version", "revision"],
  ["代号", "编号", "code", "identifier"],
  ["依赖", "依赖项", "dependency", "dependencies"],
  ["导入", "引入", "import", "imports"],
  ["导出", "export", "exports"],
  ["日期", "时间", "几点", "date", "time"],
];
const aliases = new Map(families.flatMap((row) => row.map((s) => [s, row])));
const hanAliases = [...aliases.keys()]
  .filter((w) => /[\u4e00-\u9fff]/.test(w))
  .sort((a, b) => b.length - a.length);
const splitTerms = new RegExp("(" + hanAliases.join("|") + ")", "g");
const latin = /[a-z0-9_]+(?:[.-][a-z0-9_]+)*/g;
const stop = new Set(
  "i what where who which when is was how do does are to of from a an and the about at by for it has have in on please find show look up knowledge base notes note search retrieve check project get tell me uses use using with can could you my our this that give team".split(
    " ",
  ),
);
function terms(query) {
  const text = normalize(query.slice(0, 1400))
    .replace(
      /(?:请问|请帮我|帮我|请|查找|检索|知识库|关于|资料中|从资料里|查询|查看|搜索|查一下|提供|告诉我|项目|什么时候|哪一天|多久|哪些|什么|多少|由谁|是谁|怎么|如何|是|谁|的|吗|呢|有何|在哪|从)/g,
      " ",
    )
    .replace(/\bwhat day\b/g, "when")
    .replace(/\bwhich (?:engineer|person) (?:leads|owns)\b/g, "who leads");
  const words = (text.match(latin) || []).filter((w) => !stop.has(w));
  for (const run of text.match(/\p{Script=Han}+/gu) || []) {
    const pieces = run.split(splitTerms).filter(Boolean);
    for (const w of pieces)
      if (w.length >= 2 || aliases.has(w) || run.length === 1) words.push(w);
  }
  return [...new Set(words)]
    .slice(0, 24)
    .map((w) => ({ w, choices: aliases.get(w) || [w] }));
}
function contains(text, tokens, word) {
  if (!/^[a-z0-9_]/.test(word) || word.includes(" "))
    return text.includes(word);
  return tokens.has(word);
}
function matches(line, words) {
  const text = normalize(line);
  const tokens = new Set(text.match(latin) || []);
  let score = 0;
  for (const { w, choices } of words) {
    if (contains(text, tokens, w)) score += 4;
    else if (choices.some((c) => contains(text, tokens, c))) score += 2;
    else return 0;
  }
  return score;
}
// Only short, explicit headers set context. Never combine ordinary adjacent
// sentences: they may describe different projects.
export function section(line, previous) {
  const text = line.trim();
  if (!text) return "";
  if (
    /^#{1,6}\s+.{1,70}$/.test(text) ||
    /^.{1,42}(?:项目|[:：]|\bproject)$/i.test(text)
  )
    return text;
  return previous;
}
export function questions(query) {
  const pieces = query
    .split(/[;；?？\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (pieces.length > 1) return pieces.slice(0, 3);
  const one = pieces[0] || "";
  const pair = one.match(
    /^(.{1,50}?)(?:和|与|、)(.{1,50}?)(?:的)(负责人|联系人|上线时间|上线日期|版本|回滚步骤)(?:是谁|是什么)?$/,
  );
  if (pair) return [pair[1] + "的" + pair[3], pair[2] + "的" + pair[3]];
  const en = one.match(
    /^((?:who|what) (?:owns|maintains|leads) )(.{1,50}?) and (.{1,50})$/i,
  );
  return en ? [en[1] + en[2], en[1] + en[3]] : [one];
}
function lookup(query, docs, limit) {
  const words = terms(query);
  if (!words.length) return [];

  const seen = new Map();
  for (const [i, note] of docs.entries()) {
    const {
      title = "",
      body,
      id,
      rev,
    } = typeof note === "string" ? { body: note, id: i } : note;
    const rows = body.split(/\r\n|[\r\n]/);
    const hitTitle = title && matches(title, words);
    const first = rows.findIndex((x) => x.trim());
    let heading = "";
    for (const [index, line] of rows.entries()) {
      heading = section(line, heading);
      if (!line.trim()) continue;
      let best;
      // Overlap preserves identifiers near a chunk boundary without moving source lines.
      for (let start = 0; start < line.length; start += 480) {
        const text = line.slice(start, start + 550).trim();
        if (!text) continue;
        const direct = matches(text, words);
        let score = direct ? direct + 3 : 0;
        if (!score && title && !hitTitle)
          score = matches(title + " " + text, words);
        if (!score && hitTitle && index === first) score = hitTitle;
        const context =
          !score &&
          heading &&
          heading !== line.trim() &&
          !matches(heading, words)
            ? heading
            : "";
        if (context) score = matches(context + " " + text, words);
        if (score && (!best || best.score < score))
          best = {
            id,
            rev,
            title,
            line: index + 1,
            text,
            score,
            ...(context ? { context } : {}),
          };
        if (start + 550 >= line.length) break;
      }
      if (
        best &&
        (!seen.has(best.text) || seen.get(best.text).score < best.score)
      )
        seen.set(best.text, best);
    }
  }
  return [...seen.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
export function retrieve(query, docs, limit = 3) {
  const parts = questions(query);
  const lists = parts.map((q) => lookup(q, docs, Math.max(limit, docs.length)));
  const chosen = [],
    used = new Set();
  for (let round = 0; round < limit; round++) {
    const count = chosen.length;
    for (const [part, list] of lists.entries()) {
      const unseen = (x) =>
        !chosen.some(
          (a) => a.id === x.id && a.line === x.line && a.text === x.text,
        );
      const hit =
        list.find((x) => !used.has(x.id) && unseen(x)) || list.find(unseen);
      if (!hit) continue;
      chosen.push(parts.length > 1 ? { ...hit, part } : hit);
      used.add(hit.id);
      if (chosen.length >= limit) return chosen;
    }
    if (chosen.length === count) break;
  }
  return chosen;
}
export function search(query, docs) {
  return retrieve(query, docs)
    .map((x) => x.text)
    .join("\n");
}

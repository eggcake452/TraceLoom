import { summarize, fileId } from "./project.js";

// Use known paths first so spaces, non-Latin names and filenames such as
// "imports.ts" are not parsed as query instructions.
function projectPath(query, labels) {
  const paths = labels.map((name) => name.normalize("NFKC").toLowerCase());
  const names = new Set(
    paths.flatMap((path) => [path, path.split("/").at(-1)]),
  );
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    if (!name || !name.includes(".")) continue;
    const start = query.indexOf(name);
    if (start < 0) continue;
    const before = query.slice(0, start),
      after = query.slice(start + name.length);
    if (
      /[\p{L}\p{N}_.$/-]$/u.test(before) &&
      !/(?:引用|导入|依赖|使用|查找|查看)了?$/.test(before)
    )
      continue;
    if (
      /^[\p{L}\p{N}_$/-]|\.[\p{L}\p{N}_]/u.test(after) &&
      !/^(?:被|的|中|里|引用|导入|依赖)/.test(after)
    )
      continue;
    return {
      question: before + " " + after,
      indices: paths.flatMap((path, i) =>
        path === name || path.endsWith("/" + name) ? [i] : [],
      ),
    };
  }
}

// Keep structural questions in the browser. The answers are links into the
// existing syntax tree index and never include generated paths or symbols.
export function locate(h, input, en = false) {
  const t = (a, b) => (en ? b : a);
  const raw = input
    .trim()
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("\\", "/");
  if (!raw) return [];
  const { project: files, locals } = h,
    labels = files.map((f, i) => locals?.[i]?.path || fileId(i));
  const match = locals && projectPath(raw, labels);
  const query = match?.question ?? raw;
  const hits = [],
    seen = new Set();
  const add = (i, line, message) => {
    const key = [i, line, message].join(";");
    if (seen.has(key) || hits.length >= 100) return;
    seen.add(key);
    hits.push({ i, line, message });
  };
  const id = query.match(
    /(?:^|[^a-z0-9_])f(\d{1,2})(?:[:：]l?(\d+))?(?![a-z0-9_])/,
  );
  const cycles = /循环|环形|\bcycl(?:es?|ic)\b|circular/.test(query);
  const issue = /语法|解析失败|\bsyntax\b|parse error/.test(query);
  const missing = /未匹配|没找到|缺失|unresolved|missing/.test(query);
  const incoming =
    /谁.*(?:引用|依赖|导入|使用)|被.*(?:引用|依赖|导入)|哪些文件.*(?:引用|导入|依赖)|imported by|dependents?|(?:who|what|which).*?(?:imports|uses|depends on)/.test(
      query,
    );
  const outgoing =
    !incoming &&
    /依赖|引用|导入|引入|imports?|depends|dependencies/.test(query);
  const words = (query.match(/[a-z0-9_./$-]+/g) || []).map((w) =>
    w.replace(/[.]$/, ""),
  );
  if (!match && words.some((x) => /\.[a-z]+$/i.test(x))) return [];
  let indices = match?.indices ?? files.map((_, i) => i);
  if (id) indices = indices.filter((i) => i === +id[1] - 1);
  if (!indices.length) return [];
  if (id?.[2]) {
    const line = +id[2],
      i = indices[0];
    if (line > 0 && line <= files[i].lines)
      add(i, line, t("原始行", "Source line"));
    return hits;
  }
  if (cycles) {
    for (const group of summarize(files).groups) {
      if (!group.some((i) => indices.includes(i))) continue;
      for (const i of group)
        for (const link of files[i].links)
          if (group.includes(link.to))
            add(i, link.line, t("循环引用 → ", "Cycle → ") + labels[link.to]);
    }
    return hits;
  }
  if (issue) {
    for (const i of indices)
      if (files[i].issue)
        add(i, Math.max(1, files[i].issue), t("检查语法", "Check syntax"));
    return hits;
  }
  if (missing || incoming || outgoing) {
    if (incoming && !id && !match) return [];
    for (const [i, f] of files.entries()) {
      for (const x of f.links) {
        if (missing) {
          if (indices.includes(i) && x.to === null)
            add(i, x.line, t("选区内未匹配", "Unresolved in selection"));
          continue;
        }
        if (incoming ? indices.includes(x.to) : indices.includes(i))
          add(
            i,
            x.line,
            x.to === null
              ? t("选区内未匹配", "Unresolved in selection")
              : t("引用 → ", "Imports → ") + labels[x.to],
          );
      }
    }
    return hits;
  }
  const terms = words.filter(
    (x) =>
      ![
        "a",
        "the",
        "in",
        "which",
        "is",
        "where",
        "what",
        "find",
        "show",
        "me",
        "function",
        "class",
        "file",
        "defined",
        "symbol",
        "method",
        "does",
        "live",
        "declaration",
      ].includes(x),
  );
  const han = (query.match(/\p{Script=Han}+/gu) || [])
    .map((s) =>
      s.replace(/函数|定义|在哪[里个]?|文件|查找|位置|类名|方法/g, ""),
    )
    .filter(Boolean);
  const tokens = [...terms, ...han];
  const listing =
    /函数|方法|类名|function|classes|methods/.test(query) && !tokens.length;
  for (const i of indices) {
    for (const sym of locals?.[i].symbols || []) {
      if (listing || tokens.includes(sym.name.toLowerCase()))
        add(
          i,
          sym.line,
          sym.kind + " · " + (sym.name || t("匿名", "anonymous")),
        );
    }
  }
  for (const i of indices) {
    const path = labels[i].toLowerCase();
    if (id || path.includes(query) || match)
      add(i, Math.max(1, files[i].issue), t("文件详情", "File details"));
    if (!hits.length || query.length >= 2) {
      for (const sym of locals?.[i].symbols || [])
        if (sym.name.toLowerCase().includes(query))
          add(i, sym.line, sym.kind + " · " + sym.name);
    }
  }
  return hits;
}

export function locatorUI({ h, root, t, esc, detail }) {
  const input = root.querySelector(".locateInput");
  const found = root.querySelector(".locateHits"),
    tabs = root.querySelector(".normalFiles");
  const show = () => {
    const text = input.value.trim(),
      on = !!text;
    tabs.hidden = on;
    found.hidden = !on;
    if (!on) {
      found.replaceChildren();
      return;
    }
    const list = locate(h, text, t(false, true));
    found.innerHTML = list.length
      ? list
          .map(
            ({ i, line, message }, k) =>
              `<button class="jump" data-hit="${k}"><span>${fileId(i)}:L${line}</span><b>${esc(h.locals?.[i]?.path || fileId(i))}</b><small>${esc(message)}</small></button>`,
          )
          .join("") +
        (list.length === 100
          ? "<small>" +
            t("最多显示 100 项", "Showing up to 100 results") +
            "</small>"
          : "")
      : "<p>" +
        t(
          "未找到对应位置。试试文件名、符号名、F01:L1 或「循环依赖」。",
          "No location found. Try a file name, symbol, F01:L1 or cycles.",
        ) +
        "</p>";
    found.querySelectorAll("button").forEach(
      (button) =>
        (button.onclick = () => {
          const { i, line } = list[Number(button.dataset.hit)];
          detail(h, i, line);
        }),
    );
  };
  input.oninput = show;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      found.querySelector("button")?.click();
    }
    if (e.key === "Escape") {
      input.value = "";
      show();
    }
  };
  root.querySelectorAll(".quickQuery").forEach(
    (b) =>
      (b.onclick = () => {
        input.value = b.textContent;
        input.focus();
        show();
      }),
  );
}

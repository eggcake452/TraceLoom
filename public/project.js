// Project review is a browser-only pass over a user-selected collection.
// This module is also shared with the archive to enforce a data-only projection.
export const limits = {
  count: 80,
  bytes: 2 * 1024 * 1024,
  single: 256 * 1024,
  links: 250,
  symbols: 300,
};
const sourceExt = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts"];
const types = [...sourceExt, "json", "log", "md", "txt"];
const skipDir =
  /^(node_modules|dist|build|coverage|vendor|out|__pycache__|target)$/i;
export const fileId = (i) => "F" + String(i + 1).padStart(2, "0");
export const isSource = (kind) => sourceExt.includes(kind);
export function planFiles(files) {
  const entries = [],
    seen = new Set(),
    ignored = {};
  let size = 0;
  const skip = (k) => {
    ignored[k] = (ignored[k] || 0) + 1;
  };
  for (const file of files) {
    const path = (file.webkitRelativePath || file.name).replaceAll("\\", "/");
    const parts = path.split("/");
    const kind = parts.at(-1).split(".").at(-1).toLowerCase();
    if (
      parts.some(
        (p) =>
          !p ||
          p.startsWith(".") ||
          /[:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(p),
      ) ||
      parts.slice(0, -1).some((p) => skipDir.test(p)) ||
      /\.(min|bundle)\.[cm]?js$|^(?:package-lock|npm-shrinkwrap)\.json$/i.test(
        parts.at(-1),
      )
    ) {
      skip("ignored");
      continue;
    }
    if (!parts.at(-1).includes(".") || !types.includes(kind)) {
      skip("format");
      continue;
    }
    if (seen.has(path)) {
      skip("duplicate");
      continue;
    }
    if (file.size > limits.single) {
      skip("large");
      continue;
    }
    if (entries.length >= limits.count || size + file.size > limits.bytes) {
      skip("capacity");
      continue;
    }
    entries.push({ path, kind, file });
    size += file.size;
    seen.add(path);
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { entries, size, ignored };
}
function destination(path, specifier, paths) {
  const parts = path.split("/").slice(0, -1);
  for (const p of specifier.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(p);
  }
  const target = parts.join("/");
  if (paths.has(target)) return paths.get(target);
  const extensions = [...sourceExt, "json"];
  const candidates = [
    ...extensions.map((e) => target + "." + e),
    ...extensions.map((e) => target + "/index." + e),
  ];
  // Match TypeScript sources for explicit emitted JS import paths.
  const suffix = target.match(/\.(js|jsx|cjs|mjs)$/)?.[1];
  if (suffix) {
    const replace = {
      js: ["ts", "tsx"],
      jsx: ["tsx"],
      cjs: ["cts"],
      mjs: ["mts"],
    }[suffix];
    candidates.unshift(
      ...replace.map((ext) => target.slice(0, -suffix.length) + ext),
    );
  }
  for (const c of candidates) if (paths.has(c)) return paths.get(c);
  return null;
}
const lineCount = (text) =>
  text
    ? text.split(/\r\n|[\n\r\u2028\u2029]/).length -
      (/[\n\r\u2028\u2029]$/.test(text) ? 1 : 0)
    : 0;
function inspect(ts, entry, text, paths) {
  const stats = {
    kind: entry.kind,
    lines: lineCount(text),
    functions: 0,
    classes: 0,
    external: 0,
    links: [],
    issue: 0,
    limited: false,
  };
  const local = { path: entry.path, symbols: [], names: [], text };
  if (!isSource(entry.kind)) return { stats, local };
  try {
    const kind =
      {
        jsx: ts.ScriptKind.JSX,
        tsx: ts.ScriptKind.TSX,
        js: ts.ScriptKind.JS,
        mjs: ts.ScriptKind.JS,
        cjs: ts.ScriptKind.JS,
      }[entry.kind] || ts.ScriptKind.TS;
    const src = ts.createSourceFile(
      entry.path,
      text,
      ts.ScriptTarget.Latest,
      true,
      kind,
    );
    const lineAt = (pos) => src.getLineAndCharacterOfPosition(pos).line + 1;
    const diagnosis = src.parseDiagnostics[0];
    if (diagnosis) {
      stats.issue = lineAt(diagnosis.start ?? 0);
      local.why = ts
        .flattenDiagnosticMessageText(diagnosis.messageText, "\n")
        .slice(0, 280);
      // An incomplete syntax tree should not create invented module links.
      return { stats, local };
    }
    const stack = [src],
      children = [];
    while (stack.length) {
      const n = stack.pop();
      children.length = 0;
      ts.forEachChild(n, (c) => {
        children.push(c);
      });
      for (let j = children.length - 1; j >= 0; j--) stack.push(children[j]);
      const isClass = ts.isClassDeclaration(n) || ts.isClassExpression(n);
      if (isClass || (ts.isFunctionLike(n) && n.body)) {
        if (isClass) stats.classes++;
        else stats.functions++;
        if (local.symbols.length < limits.symbols) {
          const name =
            n.name?.text ??
            (ts.isConstructorDeclaration(n)
              ? "constructor"
              : n.parent?.name?.text);
          local.symbols.push({
            name: String(name || "").slice(0, 128),
            line: lineAt(n.getStart(src)),
            kind: isClass ? "class" : "fn",
          });
        }
      }
      let ref;
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n))
        ref = n.moduleSpecifier;
      else if (
        ts.isImportEqualsDeclaration(n) &&
        ts.isExternalModuleReference(n.moduleReference)
      )
        ref = n.moduleReference.expression;
      else if (
        ts.isCallExpression(n) &&
        (n.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(n.expression) &&
            n.expression.text === "require" &&
            n.arguments.length === 1))
      )
        ref = n.arguments[0];
      if (!ref || !ts.isStringLiteralLike(ref)) continue;
      if (!/^\.{1,2}(?:\/|$)/.test(ref.text)) {
        stats.external++;
        continue;
      }
      if (stats.links.length >= limits.links) {
        stats.limited = true;
        continue;
      }
      stats.links.push({
        line: lineAt(ref.getStart(src)),
        to: destination(entry.path, ref.text, paths),
      });
      local.names.push(ref.text.slice(0, 240));
    }
    return { stats, local };
  } catch {
    return {
      stats: {
        ...stats,
        functions: 0,
        classes: 0,
        external: 0,
        links: [],
        issue: -1,
      },
      local: { path: entry.path, names: [], symbols: [], text },
    };
  }
}

export async function analyzeProject(ts, entries, progress = () => {}) {
  const decoded = [],
    rejected = [];
  for (const entry of entries) {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await entry.file.arrayBuffer(),
      );
      if (/[\x00-\x08\x0b\x0e-\x1f]/.test(text)) throw Error();
      decoded.push({ ...entry, text });
    } catch {
      rejected.push(entry.path);
    }
  }
  const paths = new Map(decoded.map(({ path }, index) => [path, index]));
  const project = [],
    locals = [];
  for (const entry of decoded) {
    const result = inspect(ts, entry, entry.text, paths);
    project.push(result.stats);
    locals.push(result.local);
    progress(project.length, decoded.length);
  }
  return { project, locals, rejected };
}

// Strongly connected components of the selected relative reference graph.
// These are structural relationships, including type-only imports.
export function summarize(project) {
  const index = [],
    low = [],
    stack = [],
    active = new Set(),
    groups = [];
  let cursor = 0;
  function visit(i) {
    index[i] = low[i] = cursor++;
    stack.push(i);
    active.add(i);
    for (const { to } of project[i].links) {
      if (to === null) continue;
      if (index[to] === undefined) {
        visit(to);
        low[i] = Math.min(low[i], low[to]);
      } else if (active.has(to)) low[i] = Math.min(low[i], index[to]);
    }
    if (low[i] !== index[i]) return;
    const group = [];
    for (;;) {
      const j = stack.pop();
      active.delete(j);
      group.push(j);
      if (i === j) break;
    }
    if (group.length > 1 || project[i].links.some((x) => x.to === i))
      groups.push(group.sort((a, b) => a - b));
  }
  project.forEach((_, i) => {
    if (index[i] === undefined) visit(i);
  });
  const links = project.flatMap((f) => f.links);
  const sum = (key) => project.reduce((a, v) => a + v[key], 0);
  const unresolved = links.filter((x) => x.to === null).length;
  const cyclic = new Set(groups.flat());
  const flagged = project.map(
    (f, i) =>
      !!(
        cyclic.has(i) ||
        f.issue ||
        f.limited ||
        f.links.some((l) => l.to === null)
      ),
  );
  return {
    files: project.length,
    parsed: project.filter((f) => isSource(f.kind) && !f.issue).length,
    functions: sum("functions"),
    classes: sum("classes"),
    lines: sum("lines"),
    external: sum("external"),
    errors: project.filter((f) => f.issue).length,
    resolved: links.length - unresolved,
    unresolved,
    groups,
    flagged,
    cyclic,
  };
}
function integer(x, min = 0, max = limits.single + 1) {
  if (!Number.isSafeInteger(x) || x < min || x > max)
    throw Error("Invalid project metric");
  return x;
}
export function projectData(project) {
  if (
    !Array.isArray(project) ||
    !project.length ||
    project.length > limits.count
  )
    throw Error("Invalid project");
  return project.map((f) => {
    if (
      !types.includes(f.kind) ||
      !Array.isArray(f.links) ||
      f.links.length > limits.links ||
      typeof f.limited !== "boolean"
    )
      throw Error("Invalid file");
    const lines = integer(f.lines);
    return {
      kind: f.kind,
      lines,
      functions: integer(f.functions),
      classes: integer(f.classes),
      external: integer(f.external),
      issue: integer(f.issue, -1, lines + 1),
      limited: f.limited,
      links: f.links.map((l) => ({
        line: integer(l.line, 1, lines),
        to: l.to === null ? null : integer(l.to, 0, project.length - 1),
      })),
    };
  });
}
export function projectText(project, en) {
  const t = (a, b) => (en ? b : a);
  const s = summarize(project);
  const lines = [
    t("项目结构审查", "Project review"),
    t(
      s.files +
        " 个文件 · " +
        s.lines +
        " 行 · " +
        s.parsed +
        " 个文件完成语法树解析",
      s.files +
        " files · " +
        s.lines +
        " lines · " +
        s.parsed +
        " files parsed",
    ),
    t(
      s.functions +
        " 个函数 · " +
        s.classes +
        " 个类 · " +
        s.errors +
        " 个解析异常",
      s.functions +
        " functions · " +
        s.classes +
        " classes · " +
        s.errors +
        " parse issues",
    ),
    t(
      s.resolved +
        " 处内部引用 · " +
        s.unresolved +
        " 处未匹配 · " +
        s.groups.length +
        " 组循环",
      s.resolved +
        " internal references · " +
        s.unresolved +
        " unresolved · " +
        s.groups.length +
        " cycles",
    ),
  ];
  if (s.groups.length)
    lines.push(
      "",
      t("循环依赖组（含类型引用）", "Cyclic groups including type references"),
      ...s.groups.map((g) => g.map(fileId).join(" · ")),
    );
  project.forEach((f, i) => {
    const id = fileId(i);
    lines.push(
      "",
      id + " · " + f.kind.toUpperCase() + " · " + f.lines + t(" 行", " lines"),
    );
    if (!isSource(f.kind)) lines.push(t("仅统计文本行数", "Line count only"));
    else if (f.issue)
      lines.push(
        f.issue < 0
          ? t("解析未完成", "Parsing failed")
          : id +
              ":L" +
              f.issue +
              t(
                " · 语法问题，请先核对原文",
                " · Check syntax in the source file",
              ),
      );
    else {
      lines.push(
        f.functions +
          t(" 个函数 · ", " functions · ") +
          f.classes +
          t(" 个类 · ", " classes · ") +
          f.external +
          t(" 处非相对引用", " non-relative imports"),
      );
      for (const link of f.links)
        lines.push(
          id +
            ":L" +
            link.line +
            " → " +
            (link.to === null
              ? t("选区内未匹配", "No match in selection")
              : fileId(link.to)),
        );
      if (f.limited)
        lines.push(
          t(
            "仅统计前 250 处相对引用",
            "Only the first 250 relative references are included",
          ),
        );
    }
  });
  lines.push(
    "",
    t(
      "仅检查选中文件的语法与引用关系。未匹配的引用可能指向未导入的文件。循环组不一定意味着运行时错误。",
      "Only selected files were reviewed. Unresolved references may point outside this selection. A structural cycle does not establish a runtime error.",
    ),
  );
  return lines.join("\n");
}

import { locatorUI } from "./locator.js";
import { mapUI } from "./map.js";
import { planFiles, summarize, fileId, isSource, limits } from "./project.js";

function demo() {
  return [
    [
      "app.ts",
      "import { label } from './labels';\nimport { render } from './view';\n\nexport function start(){\n  return render(label('TraceLoom'));\n}",
    ],
    [
      "labels.ts",
      "import { render } from './view';\nexport const label = (s: string) => s.trim();\nexport const example = () => render(label('Hello'));",
    ],
    [
      "view.tsx",
      "import { label } from './labels';\nimport './theme.css';\n\nexport function render(text: string){\n  return <h1>{label(text)}</h1>;\n}",
    ],
    ["draft.ts", "export class Draft {\n  title: string = ;\n}"],
    [
      "stats.ts",
      "export class Stats {\n  total(values: number[]) {\n    return values.reduce((a, b) => a + b, 0);\n  }\n}",
    ],
  ].map(([path, text]) => new File([text], path, { type: "text/plain" }));
}

export function projectUI({ modal, btn, icon, esc, $, on, t, finish }) {
  const title = () => t("项目审查", "Project review");
  const desc = () =>
    t(
      "在浏览器内解析，不向模型发送项目文件。",
      "Files are parsed in this browser and never sent to a model.",
    );
  const fileSize = (n) =>
    n < 1024 ? n + " B" : (n / 1024).toFixed(1) + " KiB";
  const counts = (x, y) => `<div><b>${x}</b><small>${y}</small></div>`;
  function open(files = []) {
    let selection = planFiles(files);
    const dialog = $("dialog");
    const visible = () => selection.entries;
    function draw() {
      const { size, ignored, entries } = selection;
      const reasons = {
        ignored: t("已忽略的目录或文件", "Excluded paths"),
        format: t("格式不支持", "Unsupported types"),
        capacity: t("超过总量限制", "Over batch limit"),
        duplicate: t("路径重复", "Duplicate path"),
        large: t("单文件过大", "Too large"),
      };
      const warning = Object.keys(ignored)
        .map((k) => reasons[k] + " × " + ignored[k])
        .join(" · ");
      modal(
        title(),
        `<p>${desc()}</p>
      <div class="pickZone">
      ${icon("folder-tree")}<strong>${t("选择文件或项目文件夹", "Choose files or a project folder")}</strong>
      <small>JS · TS · JSX · TSX · MJS · CJS · MTS · CTS</small>
      <div class="row">${btn("pickMany", "files", t("选择文件", "Choose files"))}${btn("pickFolder", "folder-open", t("导入文件夹", "Choose folder"))}
      ${btn("tryProject", "flask-conical", t("体验示例", "Try sample"))}</div>
      <input id="many" type="file" multiple hidden><input id="folder" type="file" multiple webkitdirectory hidden>
      </div>
      <p class="limits">${t("最多 80 个文件，单个 256 KiB，总计 2 MiB。JSON、MD、LOG、TXT 只统计行数。点选同名文件时，建议导入上级文件夹以保留路径。", "Up to 80 files, 256 KiB each, 2 MiB total. JSON, MD, LOG and TXT are counted only. Choose a parent folder to preserve nested paths.")}</p>
      ${warning ? '<div class="notice">' + t("已跳过　", "Skipped　") + warning + "</div>" : ""}
      <div class="row"><b>${entries.length} ${t("个文件", "files")}</b><small>${fileSize(size)}</small>
      ${entries.length ? btn("emptyFiles", null, t("清空", "Clear"), "right") : ""}</div>
      <div class="selection">${entries.map((e, i) => `<div>${icon(isSource(e.kind) ? "file-code" : "file-text")}<span dir="auto">${esc(e.path)}</span><small>${fileSize(e.file.size)}</small>${btn("omit" + i, "x")}</div>`).join("")}</div>
      <div role="alert" id="projectError"></div>
      <div class="row"><small>${t("导出与历史默认使用文件编号", "Reports use file IDs by default")}</small>${btn("reviewFiles", "play", t("开始审查", "Review files"), "primary")}</div>`,
        "wide projectDialog",
      );
      $("#reviewFiles").disabled = !entries.length;
      const pick = (list) => {
        if (!list.length) return;
        selection = planFiles([...visible().map((x) => x.file), ...list]);
        draw();
      };
      on("pickMany", () => $("#many").click());
      on("pickFolder", () => $("#folder").click());
      $("#many").onchange = $("#folder").onchange = (e) => pick(e.target.files);
      $(".pickZone").ondragover = (e) => e.preventDefault();
      $(".pickZone").ondrop = (e) => {
        e.preventDefault();
        pick(e.dataTransfer.files);
      };
      on("tryProject", () => {
        selection = planFiles(demo());
        draw();
      });
      on("emptyFiles", () => {
        selection = planFiles([]);
        draw();
      });
      entries.forEach((e, i) => {
        $("#omit" + i).ariaLabel = t("移除 ", "Remove ") + e.path;
        on("omit" + i, () => {
          selection = planFiles(
            visible()
              .filter((_, k) => k !== i)
              .map((x) => x.file),
          );
          draw();
        });
      });
      on("reviewFiles", run);
    }
    function run() {
      const start = performance.now();
      const worker = new Worker("/project-worker.js");
      modal(
        title(),
        `<p>${desc()}</p><progress id="scanProgress" max="${visible().length}" value="0"></progress><div class="row"><small id="scanLabel">${t("正在加载本地解析器…", "Loading local parser…")}</small>${btn("cancelScan", "square", t("停止", "Stop"), "right")}</div>`,
      );
      const stop = () => {
        worker.terminate();
        dialog.removeEventListener("close", stop);
      };
      dialog.addEventListener("close", stop);
      on("cancelScan", () => {
        stop();
        draw();
      });
      function fail(message) {
        if (!dialog.open) return stop();
        stop();
        draw();
        $("#projectError").textContent = message;
      }
      worker.onerror = () =>
        fail(
          t(
            "解析器无法启动，请检查本地依赖。",
            "Cannot start the local parser. Check your installation.",
          ),
        );
      worker.onmessage = ({ data }) => {
        if (!dialog.open) return stop();
        if (data.failed)
          return fail(
            t(
              "解析中断，请重试或减少文件。",
              "Parsing interrupted. Retry with fewer files.",
            ),
          );
        if (!data.result) {
          $("#scanProgress").max = data.total;
          $("#scanProgress").value = data.complete;
          $("#scanLabel").textContent =
            t("已解析 ", "Parsed ") + data.complete + " / " + data.total;
          return;
        }
        stop();
        const { project, rejected } = data.result;
        if (!project.length)
          return fail(
            t(
              "没有可读的 UTF-8 文本，请移除二进制文件。",
              "No readable UTF-8 text. Remove binary files.",
            ),
          );
        const elapsed = Math.round(performance.now() - start);
        const accept = () => {
          dialog.close();
          finish(data.result, elapsed);
        };
        if (!rejected.length) return accept();
        modal(
          title(),
          `<p>${t("以下文件无法按 UTF-8 文本读取。是否只查看其余文件的结果？", "These files were unreadable as UTF-8. Show results for the remaining files?")}</p><pre>${esc(rejected.join("\n"))}</pre><div class="row">${btn("returnFiles", null, t("重新选择", "Edit files"))}${btn("acceptReadable", "check", t("查看结果", "Show results"), "primary")}</div>`,
        );
        on("returnFiles", draw);
        on("acceptReadable", accept);
      };
      worker.postMessage(visible());
    }
    draw();
  }

  function fileName(h, i) {
    return h.locals?.[i]?.path || fileId(i);
  }
  function state(f, i, s) {
    const tags = [];
    if (f.issue)
      tags.push(
        f.issue > 0
          ? t("语法 L", "Syntax L") + f.issue
          : t("解析异常", "Parse error"),
      );
    if (f.limited) tags.push(t("部分统计", "Limited"));
    if (s.cyclic.has(i)) tags.push(t("循环", "Cycle"));
    const n = f.links.filter((l) => l.to === null).length;
    if (n) tags.push(t("未匹配 ", "Unresolved ") + n);
    return (
      tags.join(" · ") ||
      (isSource(f.kind) ? t("已解析", "Parsed") : t("文本", "Text"))
    );
  }
  function filesList(h, j, s) {
    return h.project
      .map(
        (
          f,
          i,
        ) => `<button data-file="${i}" data-flag="${s.flagged[i]}" class="projectFile">
   <span class="idChip">${fileId(i)}</span><span class="fileTitle"><strong>${esc(fileName(h, i))}</strong>
   <small>${f.kind.toUpperCase()} · ${f.lines} ${t("行", "lines")}${f.issue || !isSource(f.kind) ? "" : " · " + f.functions + t(" 个函数", " functions") + " · " + f.classes + t(" 个类", " classes")}</small></span>
   <small class="label">${state(f, i, s)}</small>${icon("chevron-right")}</button>`,
      )
      .join("");
  }
  function edge(h, i, link, k, s) {
    const dest = link.to;
    const cycle = s.groups.some((g) => g.includes(i) && g.includes(dest));
    const caption = (x, line) =>
      `<span>${fileId(x)}${line ? ":L" + line : ""}</span>${h.locals ? "<b>" + esc(fileName(h, x)) + "</b>" : ""}`;
    return `<div class="moduleLink${cycle ? " loopLink" : ""}">
      <button data-file="${i}" data-line="${link.line}">${caption(i, link.line)}</button>
      <i aria-hidden="true">→</i>
      ${dest === null ? `<div class="unresolved"><span>${t("选区内未匹配", "Unresolved")}</span><b>${esc(h.locals?.[i]?.names[k] || "")}</b></div>` : `<button data-file="${dest}">${caption(dest)}</button>`}
   </div>`;
  }
  function card(h, j, busy) {
    const s = summarize(h.project);
    return `<article class="answer projectRound" id="project${j}"><div class="panel">
     <div class="row panelTitle">${icon("folder-code")}<b>${title()}</b><span class="right status">${t("已完成", "Completed")} · ${h.elapsed} ms</span></div>
     <div class="projectCounts">${counts(s.files, t("文件", "Files"))}${counts(s.lines, t("总行数", "Lines"))}${counts(s.resolved, t("内部引用", "Local refs"))}${counts(s.flagged.filter(Boolean).length, t("需核对文件", "To review"))}</div>
     <div class="locateWrap"><label>${icon("search")}<input type="search" class="locateInput" maxlength="160" aria-label="${t("定位项目内容", "Find in project")}" placeholder="${h.locals ? t("查文件、函数或提问：谁引用了 F01？", "File, symbol or question, e.g. Who imports F01?") : t("查编号、行号或循环引用", "Find a file ID, location or cycle")}"></label>
     <button class="quickQuery">${t("循环依赖", "Cycles")}</button><button class="quickQuery">${t("语法问题", "Syntax")}</button></div>
     <div class="locateHits" hidden></div><div class="normalFiles"><div class="projectTabs">${btn("all" + j, null, t("全部文件", "All files"), "selected")}${btn("focus" + j, null, t("需核对", "To review"))}${btn("links" + j, null, t("依赖关系", "Dependencies"))}${btn("map" + j, "network", t("依赖图", "Map"))}</div>
     <div class="moduleMap" hidden></div>
     <div class="projectFiles">${filesList(h, j, s)}</div>
     <div class="projectEdges" hidden>
     <small>${t("按相对路径匹配，包含类型引用。点击文件可查看详情。", "Relative imports including types. Open a file for details.")}</small>
     ${s.groups.map((g) => `<p class="cycle">${icon("refresh-cw")}${t("循环组　", "Cycle group　")}${g.map(fileId).join(" · ")}</p>`).join("")}
     ${h.project.flatMap((f, i) => f.links.slice(0, 40).map((l, k) => edge(h, i, l, k, s))).join("") || "<p>" + t("没有相对引用。", "No relative imports.") + "</p>"}
     ${h.project.some((f) => f.links.length > 40) ? "<p>" + t("每个文件展示前 40 条，完整记录见导出。", "Showing 40 per file. See export for the rest.") + "</p>" : ""}</div>
     <p class="noFlags" hidden>${t("本次没有需要核对的条目。", "No flagged files in this selection.")}</p>
     </div><small class="projectHint">${h.locals ? t("点击文件查看符号与原始行。默认导出仅含编号，可在预览时附上路径。", "Open a file to inspect symbols and lines. Use preview to include paths.") : t("已恢复结构统计。历史记录不保存源码、路径或符号名称。", "Restored metrics. Source, paths and symbol names are omitted.")}</small>
     ${busy ? "" : btn("download" + j, "download", t("导出项目报告", "Export report")) + btn("preview" + j, "eye", t("预览与选项", "Preview & options"))}
     </div></article>`;
  }
  function wire(h, j) {
    const root = $("#project" + j);
    locatorUI({ h, root, t, esc, detail });
    const tabs = ["all", "focus", "links", "map"];
    for (const kind of tabs)
      on(kind + j, () => {
        for (const key of tabs)
          $("#" + key + j).classList.toggle("selected", key === kind);
        const map = root.querySelector(".moduleMap");
        map.hidden = kind !== "map";
        if (kind === "map" && !map.firstElementChild)
          mapUI({ root, h, t, esc, detail, icon });
        root.querySelector(".projectFiles").hidden =
          kind === "links" || kind === "map";
        root.querySelector(".projectEdges").hidden = kind !== "links";
        if (kind === "map" && window.innerWidth < 740)
          root.querySelector(".projectTabs").scrollIntoView({ block: "start" });
        const files = [...root.querySelectorAll(".projectFile")];
        files.forEach(
          (el) => (el.hidden = kind === "focus" && el.dataset.flag === "false"),
        );
        root.querySelector(".noFlags").hidden =
          kind !== "focus" || files.some((el) => !el.hidden);
      });
    root
      .querySelectorAll("[data-file]")
      .forEach(
        (el) =>
          (el.onclick = () => detail(h, +el.dataset.file, +el.dataset.line)),
      );
  }
  function detail(h, i, line) {
    const f = h.project[i],
      local = h.locals?.[i],
      s = summarize(h.project);
    const label = (x) => fileId(x) + (h.locals ? " · " + fileName(h, x) : "");
    const inbound = h.project.flatMap((x, j) =>
      x.links.filter((l) => l.to === i).map((l) => ({ from: j, line: l.line })),
    );
    const first = line || Math.max(1, f.issue);
    const snippet = local?.text.split(/\r\n|[\r\n\u2028\u2029]/);
    modal(
      title(),
      `<h3>${esc(label(i))}</h3><p>${f.kind.toUpperCase()} · ${f.lines} ${t("行", "lines")} · ${state(f, i, s)}</p>
    ${local?.why ? '<div class="notice">' + esc(local.why) + "</div>" : ""}
    ${snippet ? '<div id="snippet"></div><small>' + t("仅当前页显示原文，分享屏幕时请注意。", "Source is shown in this tab. Take care when sharing your screen.") + "</small>" : ""}
    <div class="detailGrid"><div><b>${t("函数与类", "Functions and classes")} · ${f.functions + f.classes}</b>
    ${local?.symbols.map((sym) => `<button data-at="${sym.line}">L${sym.line} · ${sym.kind} · ${esc(sym.name || t("匿名", "anonymous"))}</button>`).join("") || "<small>" + (local ? t("没有可展示的符号", "No symbols") : t("历史中仅保留计数", "Only counts are saved")) + "</small>"}
    ${f.functions + f.classes > limits.symbols && local ? "<small>" + t("仅展示前 300 项", "First 300 shown") + "</small>" : ""}</div>
    <div><b>${t("相对引用", "Relative imports")} · ${f.links.length}</b>
     ${f.links.map((l, k) => `<div class="linkRow"><button data-at="${l.line}">L${l.line} → ${l.to === null ? t("未匹配", "Unresolved") : fileId(l.to)} ${esc(local?.names[k] || "")}</button>${l.to === null ? "" : '<button aria-label="' + t("打开目标", "Open target") + '" data-target="' + l.to + '">' + icon("arrow-up-right") + "</button>"}</div>`).join("")}
     <b>${t("引用此文件", "Imported by")} · ${inbound.length}</b>
     ${inbound.map((l) => `<button data-target="${l.from}" data-focus="${l.line}">${esc(label(l.from))} · L${l.line}</button>`).join("")}
     <small>${t("非相对引用", "Non-relative imports")} · ${f.external}</small></div></div>
    <div class="row">${btn("prevFile", "chevron-left", t("上一个", "Previous"))}${btn("nextFile", "chevron-right", t("下一个", "Next"), "right")}</div>`,
      "wide projectDetail",
    );
    const show = (at) => {
      if (!snippet) return;
      const a = Math.max(0, at - 3);
      $("#snippet").innerHTML = snippet
        .slice(a, at + 2)
        .map(
          (x, n) =>
            `<div class="${n + a + 1 === at ? "chosen" : ""}"><i>${n + a + 1}</i><code>${esc(x.slice(0, 1000))}${x.length > 1000 ? "…" : ""}</code></div>`,
        )
        .join("");
      $("#snippet").scrollLeft = 0;
    };
    show(first);
    const dialog = $("dialog");
    dialog.scrollTop = 0;
    dialog.querySelectorAll("[data-at]").forEach((el) => {
      el.disabled = !local;
      el.onclick = () => {
        show(+el.dataset.at);
        dialog.scrollTop = 0;
      };
    });
    dialog
      .querySelectorAll("[data-target]")
      .forEach(
        (el) =>
          (el.onclick = () => detail(h, +el.dataset.target, +el.dataset.focus)),
      );
    $("#prevFile").disabled = i === 0;
    $("#nextFile").disabled = i === h.project.length - 1;
    on("prevFile", () => detail(h, i - 1));
    on("nextFile", () => detail(h, i + 1));
  }
  function rail(h) {
    const s = summarize(h.project);
    return `<div class="row inspectorTop">${icon("folder-tree")}<b>${title()}</b>${btn("panelClose", "x", "", "right")}</div>
   <div class="railBody projectRail"><b>${t("项目结构", "Project structure")}</b>
   <dl>${[
     [t("完成解析", "Parsed"), s.parsed],
     [t("函数", "Functions"), s.functions],
     [t("类", "Classes"), s.classes],
     [t("解析异常", "Parse issues"), s.errors],
     [t("内部引用", "Local refs"), s.resolved],
     [t("选区内未匹配", "Unresolved"), s.unresolved],
     [t("循环依赖组", "Cycle groups"), s.groups.length],
   ]
     .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
     .join("")}</dl><hr>
   <b>${t("核对建议", "Review tips")}</b><p>${t("先修正语法问题。未匹配的引用可能在选区外，循环组可能只包含类型引用。", "Review syntax first. Unresolved imports may point outside this selection. Some cycles involve only types.")}</p></div>
   <div class="railNote">${icon("shield-check")}<div><b>${t("浏览器内解析", "Browser parser")}</b><small>${t("仅保存编号和统计。需要文件名时，请在刷新前导出对应表。", "Only IDs and metrics can be saved. Export the path key before reloading if needed.")}</small></div></div>`;
  }
  return { open, card, wire, rail, title };
}

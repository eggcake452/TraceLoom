import { retrieve } from "./retrieval.js";
import { semanticIndex } from "./semantic.js";
import { mask } from "./delivery.js";

const MAX = 20000;
function storeFor(owner) {
  let opening;
  function open() {
    if (!owner) throw Error("Session required");
    if (!opening)
      opening = new Promise((resolve, reject) => {
        const request = indexedDB.open("TraceLoom-notes-" + owner, 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore("notes", { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch((e) => {
        opening = null;
        throw e;
      });
    return opening;
  }
  return {
    async list() {
      const db = await open();
      return new Promise((resolve, reject) => {
        const q = db.transaction("notes").objectStore("notes").getAll();
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
    },
    async update(prev, next) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("notes", "readwrite"),
          store = tx.objectStore("notes");
        const current = store.get(next?.id ?? prev.id);
        let conflict = false;
        current.onsuccess = () => {
          if (current.result?.rev !== (prev?.saved ? prev.rev : undefined)) {
            conflict = true;
            tx.abort();
            return;
          }
          if (next?.saved) store.put(next);
          else store.delete(prev.id);
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(Error(conflict ? "conflict" : "storage"));
      });
    },
  };
}

export function library({
  workspace,
  embeddingModel,
  modal,
  t,
  icon,
  btn,
  on,
  $,
  esc,
}) {
  const db = storeFor(workspace);
  const index = semanticIndex();
  let task;
  const cancel = () => {
    task?.abort();
    task = undefined;
  };
  async function find(query, kind, useVector, signal, limit = 3) {
    const docs = kind === "custom" ? entries.filter((n) => !n.saved) : entries;
    if (useVector && embeddingModel && kind === "builtin") {
      try {
        const hits = await index.search(query, docs, limit, signal);
        return {
          hits: hits.filter((x) =>
            entries.some((n) => x.id === n.id && x.rev === n.rev),
          ),
          mode: "semantic",
        };
      } catch {
        signal.throwIfAborted();
        return { hits: retrieve(query, entries, limit), mode: "fallback" };
      }
    }
    return { hits: retrieve(query, docs, limit), mode: "keyword" };
  }
  let entries = [],
    unavailable = false,
    writing = false;
  const channel =
    workspace && typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("loom-library-" + workspace)
      : null;
  if (channel)
    channel.onmessage = async () => {
      cancel();
      index.clear();
      await refresh();
      if ($("dialog").open && $("#noteSearch"))
        $("#noteSearch").dispatchEvent(new Event("input"));
    };
  const label = (note) => note.title || t("未命名资料", "Untitled note");
  const title = () => t("知识库", "Knowledge base");
  const info = () =>
    t(
      "保存到浏览器的资料以明文存储，只用于本机检索。",
      "Saved notes are stored as plain text in this browser for local retrieval only.",
    );
  const fallback = () =>
    t(
      "浏览器存储不可用。仍可使用临时资料。",
      "Browser storage unavailable. Temporary notes still work.",
    );
  function count() {
    const node = $("#kbCount");
    if (node) node.textContent = entries.length || "";
  }
  async function refresh() {
    if (!workspace || writing) return;
    try {
      const stored = await db.list();
      if (writing) return;
      entries = [...entries.filter((n) => !n.saved), ...stored].sort(
        (a, b) => b.updated - a.updated,
      );
      unavailable = false;
      count();
    } catch {
      unavailable = true;
    }
  }
  function view(note, line, back) {
    cancel();
    if (!note) return;
    const lines = note.body.split(/\r\n|[\r\n]/);
    modal(
      title(),
      `<h3>${esc(label(note))}</h3><p>${t("原文只在此处展示，请留意屏幕分享。", "Source text is visible here. Take care when sharing your screen.")}</p>
   <div class="noteSource">${lines.map((x, i) => `<div class="${i + 1 === line ? "sourceHit" : ""}"><span>L${i + 1}</span><code>${esc(x)}</code></div>`).join("")}</div>
   <div class="row">${btn("noteBack", "arrow-left", t("返回", "Back"))}${btn("changeNote", "pencil", t("编辑", "Edit"), "right")}</div>`,
      "wide library",
    );
    on("noteBack", back);
    on("changeNote", () => show(note));
    $(".sourceHit")?.scrollIntoView({ block: "center" });
  }
  function reference(ref) {
    const note = entries.find((n) => n.id === ref.id);
    if (!note || note.rev !== ref.rev)
      return modal(
        title(),
        "<p>" +
          t(
            "原资料已修改或删除。请重新检索以确认当前内容。",
            "This note has changed or was deleted. Run a fresh search.",
          ) +
          "</p>",
      );
    view(note, ref.line, () => $("dialog").close());
  }
  function show(edit = null, query = "") {
    cancel();
    const dialog = $("dialog");
    const back = () => show(null, $("#noteSearch")?.value || query);
    modal(
      title(),
      `<div class="libraryGrid">
   <div class="notePane">
    <label class="noteSearch">${icon("search")}<input id="noteSearch" type="search" autocomplete="off" maxlength="300" placeholder="${t("查标题、正文或提问…", "Find notes or ask a question…")}" value="${esc(query)}"></label>
    <div class="kbActions">${embeddingModel ? btn("related", "sparkles", t("本机语义检索", "Local semantic search")) : ""}${btn("multiNote", "files", t("跨资料示例", "Try two notes"))}</div>
    <small class="kbSearchInfo" role="status" id="searchInfo"></small>
    <div class="row libraryMeta"><b id="noteCount"></b>${btn("importNote", "file-up", t("导入 TXT / MD", "Import TXT / MD"), "right")}</div>
    <input hidden id="plainFile" type="file" accept=".md,.txt,text/plain,text/markdown">
    <div id="noteList"></div>
   </div>
   <div class="noteEditor"><b>${edit ? t("编辑资料", "Edit note") : t("添加资料", "Add note")}</b>
    <input id="noteTitle" maxlength="80" placeholder="${t("标题（可选）", "Optional title")}" value="${esc(edit?.title || "")}">
    <textarea id="noteBody" maxlength="20000" rows="7" placeholder="${t("粘贴资料，每行可单独引用…", "Paste text. Each line can be cited…")}">${esc(edit?.body || "")}</textarea>
    <div class="switches"><label><input id="keepNote" type="checkbox" ${edit?.saved ? "checked" : ""}>${t("保留在此浏览器", "Keep in this browser")}</label><small id="noteSize"></small></div>
    <small id="keepHelp"></small>
    <div id="noteAlert" role="alert"></div>
    <div class="row">${edit ? btn("cancelNote", null, t("取消", "Cancel")) : btn("noteSample", "flask-conical", t("填入示例", "Sample"))}${btn("add", "check", edit ? t("保存", "Save") : t("添加资料", "Add note"), "primary")}</div>
   </div></div>`,
      "wide library",
    );
    const body = $("#noteBody"),
      name = $("#noteTitle"),
      keep = $("#keepNote"),
      status = $("#noteAlert"),
      search = $("#noteSearch");
    const infoLine = $("#searchInfo");
    const hint = () =>
      (infoLine.textContent = embeddingModel
        ? t(
            "用分号分开问题。语义检索会在本机处理每问至多 96 段资料。",
            "Separate questions with semicolons. Local semantic search processes up to 96 passages per question.",
          )
        : t(
            "用分号分开问题，同时检索多份资料。",
            "Separate questions with semicolons to search across notes.",
          ));
    hint();
    dialog.addEventListener("close", cancel, { once: true });
    for (const [node, text] of [
      [body, t("正文", "Note text")],
      [name, t("标题", "Note title")],
      [search, t("搜索资料", "Search notes")],
    ])
      node.ariaLabel = text;
    const warning = (msg) => (status.textContent = msg);
    const changed = () =>
      name.value !== (edit?.title || "") ||
      body.value !== (edit?.body || "") ||
      keep.checked !== !!edit?.saved;
    const safe = () =>
      !changed() ||
      confirm(
        t("放弃编辑区内未保存的修改？", "Discard unsaved editor changes?"),
      );
    function hints() {
      $("#noteSize").textContent =
        body.value.length.toLocaleString() + " / 20,000";
      $("#keepHelp").textContent = keep.checked
        ? info()
        : t(
            "临时资料刷新后清除。请先移除敏感信息。",
            "Temporary notes clear on reload. Remove sensitive details first.",
          );
    }
    body.oninput = keep.onchange = hints;
    hints();
    if (unavailable) warning(fallback());
    async function update(prev, next) {
      if (writing) return;
      cancel();
      writing = true;
      const submit = $("#add");
      submit.disabled = true;
      try {
        if (prev?.saved || next?.saved) await db.update(prev, next);
        if (prev) entries = entries.filter((x) => x.id !== prev.id);
        if (next) entries.unshift(next);
        index.clear();
        count();
        if (prev?.saved || next?.saved) channel?.postMessage("reload");
        if (dialog.open && submit.isConnected) back();
      } catch (e) {
        warning(
          e.message === "conflict"
            ? t(
                "另一页已更新资料。请先复制草稿，再刷新核对。",
                "Changed in another tab. Copy your draft before reloading.",
              )
            : fallback(),
        );
      } finally {
        writing = false;
        submit.disabled = false;
      }
    }
    function draw(results) {
      const query = search.value.trim();
      const picks =
        results ??
        (query
          ? retrieve(query, entries, 10)
          : entries.map((n) => ({
              id: n.id,
              line: 0,
              text: n.body.slice(0, 96),
            })));
      $("#noteCount").textContent = query
        ? t("匹配段落 · ", "Matches · ") + picks.length
        : t("全部资料 · ", "All notes · ") + entries.length;
      $("#noteList").innerHTML =
        picks
          .map((hit, i) => {
            const note = entries.find((x) => x.id === hit.id);
            return `<div class="noteRow">
        <button id="read${i}" class="noteLink"><b>${esc(label(note))}</b>
        <small>${note.saved ? t("已保存", "Saved") : t("临时", "Temporary")}${hit.line ? " · L" + hit.line : ""}${hit.semantic ? t(" · 语义候选", " · Related") : ""}${hit.part !== undefined ? t(" · 问题 ", " · Question ") + (hit.part + 1) : ""}</small>
        <span>${esc(mask(hit.text).slice(0, 128))}</span></button>
        <div>${btn("edit" + i, "pencil")}${btn("del" + i, "trash-2")}</div></div>`;
          })
          .join("") ||
        `<p class="emptyNotes">${query ? t("没有找到对应原文，请尝试更短的关键词。", "No matching source. Try a shorter query.") : t("先添加一份资料，即可按标题和正文检索。", "Add a note to search titles and text.")}</p>`;
      picks.forEach((hit, i) => {
        const note = entries.find((x) => x.id === hit.id);
        $("#edit" + i).ariaLabel = t("编辑", "Edit");
        $("#del" + i).ariaLabel = t("删除", "Delete");
        on("read" + i, () => {
          if (safe()) view(note, hit.line, () => show(null, search.value));
        });
        on("edit" + i, () => {
          if (safe()) show(note, search.value);
        });
        on("del" + i, () => {
          if (safe() && confirm(t("确定删除这份资料？", "Delete this note?")))
            update(note, null);
        });
      });
    }
    on("cancelNote", back);
    on("noteSample", () => {
      if (!safe()) return;
      name.value = t("版本发布手册", "Release notes");
      body.value = t(
        "青檀项目的上线日期为五月十日。\n青檀项目的联系人是林舟。\n红松项目的联系人是张晴。",
        "Meadow release date is May 10.\nMeadow owner is Alex.\nCedar owner is Kay.",
      );
      hints();
      body.focus();
    });
    on("importNote", () => {
      if (safe()) $("#plainFile").click();
    });
    $("#plainFile").onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      e.target.value = "";
      try {
        if (!/\.(txt|md)$/i.test(file.name) || file.size > MAX * 4)
          throw Error();
        const content = new TextDecoder("utf8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
        if (!content.trim() || content.length > MAX || content.includes("\0"))
          throw Error();
        if (!body.isConnected) return;
        body.value = content;
        name.value = file.name.replace(/\.\w+$/, "").slice(0, 80);
        warning("");
        hints();
      } catch {
        warning(
          t(
            "请选择不超过 20,000 字符的 UTF-8 TXT 或 MD 文件。",
            "Choose a UTF-8 TXT or MD file up to 20,000 characters.",
          ),
        );
      }
    };
    on("add", () => {
      if (!body.value.trim()) return body.focus();
      if (!edit && entries.length >= 100)
        return warning(
          t("最多保留 100 份资料。", "Limit of 100 notes reached."),
        );
      if (
        edit?.saved &&
        !keep.checked &&
        !confirm(
          t(
            "将删除浏览器中的保存副本，仅在本页保留。继续？",
            "Remove the saved copy and keep this note only in this tab?",
          ),
        )
      )
        return;
      update(edit, {
        id: edit?.id || crypto.randomUUID(),
        title: name.value.trim(),
        body: body.value,
        saved: keep.checked,
        rev: crypto.randomUUID(),
        updated: Date.now(),
      });
    });
    let timer;
    on("multiNote", () => {
      if (!safe()) return;
      if (entries.length > 98)
        return warning(
          t(
            "请预留两份临时资料的空间。",
            "Allow space for two temporary notes.",
          ),
        );
      const demo = [
        [
          t("云杉 · 项目名册", "Linden · Directory"),
          t("云杉项目的负责人是安然。", "Linden owner is Rae."),
        ],
        [
          t("云杉 · 上线计划", "Linden · Schedule"),
          t(
            "云杉项目上线日期为九月八日。",
            "Linden release date is September 8.",
          ),
        ],
      ];
      for (const [title, body] of demo) {
        if (!entries.some((n) => n.title === title && n.body === body))
          entries.unshift({
            title,
            body,
            id: crypto.randomUUID(),
            rev: crypto.randomUUID(),
            updated: Date.now(),
            saved: false,
          });
      }
      count();
      show(
        null,
        t(
          "云杉项目负责人；云杉项目上线日期",
          "Linden owner; Linden release date",
        ),
      );
    });
    if (embeddingModel)
      on("related", async () => {
        clearTimeout(timer);
        cancel();
        const q = search.value.trim();
        if (!q || !entries.length) {
          search.focus();
          infoLine.textContent = t(
            "请先添加资料并输入问题。",
            "Add a note and enter a question first.",
          );
          return;
        }
        const current = (task = new AbortController());
        infoLine.textContent = t(
          "本机正在计算向量，首次加载需要几秒…",
          "Computing vectors locally. First load can take a few seconds…",
        );
        try {
          const { hits, mode } = await find(
            q,
            "builtin",
            true,
            current.signal,
            10,
          );
          if (current.signal.aborted || !search.isConnected || !dialog.open)
            return;
          draw(hits);
          infoLine.textContent =
            mode === "fallback"
              ? t(
                  "向量检索暂不可用，已显示关键词结果。",
                  "Vector search unavailable. Showing keyword matches.",
                )
              : t(
                  "关键词优先。语义候选仅供参考，可能与问题无关。",
                  "Keywords first. Related passages may be irrelevant. Check the source.",
                );
        } catch (e) {
          if (!current.signal.aborted) throw e;
        }
      });
    search.oninput = () => {
      cancel();
      hint();
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (search.isConnected) draw();
      }, 100);
    };
    draw();
    if (edit) name.focus();
  }
  return {
    refresh,
    show,
    reference,
    badge: () => entries.length || "",
    find,
  };
}

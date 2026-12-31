import { fileId, summarize } from "./project.js";

export function neighborhood(files, focus, groups = summarize(files).groups) {
  const group = groups.find((g) => g.includes(focus)) || [];
  const incoming = [],
    outgoing = [];
  files.forEach((f, from) =>
    f.links.forEach(({ to, line }, k) => {
      const edge = {
        from,
        to,
        line,
        k,
        cycle: group.includes(from) && group.includes(to),
      };
      if (from === focus) outgoing.push(edge);
      else if (to === focus) incoming.push(edge);
    }),
  );
  const order = (a, b) =>
    Number(b.cycle) - Number(a.cycle) || a.from - b.from || a.line - b.line;
  return { incoming: incoming.sort(order), outgoing: outgoing.sort(order) };
}
export function centralFile(files) {
  const counts = files.map(() => 0);
  files.forEach((f, from) =>
    f.links.forEach(({ to }) => {
      if (to !== null) {
        counts[from]++;
        counts[to]++;
      }
    }),
  );
  return counts.indexOf(Math.max(...counts));
}

export function mapUI({ root, h, t, esc, detail, icon }) {
  const host = root.querySelector(".moduleMap"),
    files = h.project;
  const groups = summarize(files).groups;
  let focus = centralFile(files);
  const page = [0, 0],
    size = 4;
  const label = (i) => h.locals?.[i]?.path || fileId(i);
  const node = (i, small) =>
    `<span><small>${small}</small><b title="${esc(label(i))}">${esc(label(i))}</b></span>`;
  function select(i) {
    focus = i;
    page.fill(0);
    draw();
  }
  function side(edges, d) {
    const total = Math.ceil(edges.length / size),
      incoming = d === 0;
    const visible = edges.slice(page[d] * size, page[d] * size + size);
    const heading = incoming
      ? t("传入引用", "Imported by")
      : t("传出引用", "Imports");
    const svg = visible
      .map((e, k) => {
        const at = ((k + 0.5) * 100) / visible.length;
        const a = incoming ? at : 50,
          b = incoming ? 50 : at;
        return `<path class="${e.cycle ? "circular" : e.to === null ? "absent" : ""}" d="M0 ${a} C48 ${a},52 ${b},100 ${b}"/>`;
      })
      .join("");
    return `<div class="mapSide ${incoming ? "inFlow" : "outFlow"}">
     <div class="mapHeading"><strong>${heading} · ${edges.length}</strong>
       ${total > 1 ? `<button data-page="${d}" aria-label="${t("下一页", "Next page")}">${page[d] + 1}/${total} ›</button>` : ""}</div>
     <div class="mapStacks">
       <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">${svg}</svg>
       ${
         visible
           .map((e) => {
             const i = incoming ? e.from : e.to;
             const badge = e.cycle ? t(" · 循环", " · Cycle") : "";
             const text =
               i === null
                 ? `<span><small>${t("未匹配", "Unresolved")}</small><b>${esc(h.locals?.[e.from]?.names[e.k] || "—")}</b></span>`
                 : node(i, fileId(i) + badge);
             return `<div class="mapLine"><div class="mapNode ${e.cycle ? "cyclic" : e.to === null ? "absent" : ""}">
            ${i === null ? text : `<button data-center="${i}" aria-label="${t("以此文件为中心", "Center on")} ${esc(label(i))}">${text}</button>`}
            <button class="mapLineLink" data-src="${e.from}" data-atline="${e.line}" title="${esc(label(e.from))} · L${e.line}" aria-label="${esc(label(e.from))} · L${e.line}">L${e.line}</button>
           </div></div>`;
           })
           .join("") || `<div class="mapEmpty">${t("无记录", "None")}</div>`
       }
     </div></div>`;
  }
  function draw() {
    const { incoming, outgoing } = neighborhood(files, focus, groups);
    host.innerHTML = `<div class="mapControls">
   <label>${icon("network")}${t("中心文件", "Focus")}
     <select aria-label="${t("中心文件", "Focus file")}">${files.map((_, i) => `<option value="${i}" ${i === focus ? "selected" : ""}>${fileId(i)}${h.locals ? " · " + esc(label(i)) : ""}</option>`).join("")}</select>
   </label><button class="mapReset">${icon("rotate-ccw")}${t("重置", "Reset")}</button></div>
   <div class="mapBoard">
   ${side(incoming, 0)}
   <div class="mapFocus"><button class="mainNode" data-src="${focus}">${node(focus, fileId(focus) + " · " + files[focus].kind.toUpperCase())}<small>${t("查看详情 ↗", "Details ↗")}</small></button></div>
   ${side(outgoing, 1)}</div>
   <div class="mapLegend"><span><i></i>${t("相对引用", "Import")}</span><span><i></i>${t("循环", "Cycle")}</span><span><i></i>${t("未匹配", "Unresolved")}</span></div>
   <small>${h.locals ? t("点文件名切换中心，点行号查看导入语句。", "Select a file to recenter or a line to inspect its import.") : t("历史仅保留文件编号与结构信息。", "Saved reports include only file IDs and structure.")}</small>`;
    host.querySelector("select").onchange = (e) => {
      select(+e.target.value);
      host.querySelector("select").focus({ preventScroll: true });
    };
    host.querySelector(".mapReset").onclick = () => select(centralFile(files));
    host.querySelectorAll("[data-center]").forEach(
      (b) =>
        (b.onclick = () => {
          select(+b.dataset.center);
          host.querySelector(".mainNode").focus({ preventScroll: true });
        }),
    );
    host
      .querySelectorAll("[data-src]")
      .forEach(
        (b) => (b.onclick = () => detail(h, +b.dataset.src, +b.dataset.atline)),
      );
    host.querySelectorAll("[data-page]").forEach(
      (b) =>
        (b.onclick = () => {
          const d = +b.dataset.page;
          page[d] =
            (page[d] + 1) % Math.ceil((d ? outgoing : incoming).length / size);
          draw();
          host
            .querySelector('[data-page="' + d + '"]')
            .focus({ preventScroll: true });
        }),
    );
  }
  draw();
}

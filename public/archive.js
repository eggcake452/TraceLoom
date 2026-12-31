import { projectData, projectText } from "./project.js";
import { mask } from "./delivery.js";
import { roles } from "./engine.js";

// Store only structured results. A task is represented by its stage names.
// Run this projection on both sides of the HTTP boundary.
const field = (v, max = 160) => {
  if (typeof v !== "string" || v.length > max) throw Error("Invalid text");
  return mask(v);
};
function number(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw Error("Invalid count");
  return value;
}
export function snapshot(input) {
  if (Array.isArray(input.rounds) && input.rounds.length > 100)
    throw Error("Chat limit");
  const title = field(input.title, 80).trim();
  if (!title || !Array.isArray(input.rounds) || !input.rounds.length)
    throw Error("Invalid chat");
  const rounds = input.rounds.map((h) => {
    const { steps, failed, items, rows } = h;
    if (
      !Array.isArray(steps) ||
      !steps.length ||
      !steps.every(
        (r, i) =>
          roles.includes(r) &&
          (!i || roles.indexOf(steps[i - 1]) < roles.indexOf(r)),
      ) ||
      !Array.isArray(items) ||
      items.length > steps.length ||
      (items.length === steps.length
        ? !!failed
        : failed !== steps[items.length]) ||
      !Array.isArray(rows)
    )
      throw Error("Invalid workflow");
    if (h.project !== undefined) {
      if (
        steps.length !== 1 ||
        steps[0] !== "report" ||
        items.length !== 1 ||
        items[0]?.role !== "report" ||
        failed ||
        rows.length
      )
        throw Error("Invalid project round");
      const project = projectData(h.project);
      const elapsed = number(h.elapsed);
      return {
        steps,
        project,
        elapsed,
        english: !!h.english,
        tokens: 0,
        rows: [],
        items: [
          {
            role: "report",
            ms: elapsed,
            tool: "TypeScript",
            exportText: projectText(project, h.english),
          },
        ],
      };
    }
    return {
      steps,
      failed: failed || null,
      stopped: !!h.stopped,
      english: !!h.english,
      tokens: number(h.tokens ?? 0),
      elapsed: number(h.elapsed ?? 0),
      items: items.map((x, i) => {
        if (x.role !== steps[i]) throw Error("Invalid item");
        return {
          role: x.role,
          ms: number(x.ms),
          tool: field(x.tool),
          exportText: field(x.exportText, 800000),
        };
      }),
      rows: rows.map((r) => {
        if (
          !["code", "log"].includes(r.role) ||
          !["eval", "html", "secret", "auth", "service"].includes(r.type) ||
          ![undefined, "matched", "pending"].includes(r.state)
        )
          throw Error("Invalid match");
        return {
          role: r.role,
          type: r.type,
          line: number(r.line),
          ref: field(r.ref, 256),
          meta: field(r.meta, 50),
          state: r.state,
        };
      }),
    };
  });
  return { title, rounds };
}

export function restoreRounds(data, t, name) {
  const tag = t("历史记录", "Saved run");
  return data.rounds.map((h) => ({
    ...h,
    restored: true,
    q: h.project
      ? t("项目审查", "Project review")
      : h.steps.map(name).join(" → "),
    model: tag,
    planner: t("原始输入已省略", "Original input omitted"),
    labels: h.steps.map(() => tag),
    items: h.items.map((x) => ({ ...x, ok: true, text: x.exportText })),
    status: !h.failed
      ? t("已完成", "Completed")
      : h.stopped
        ? t("已停止", "Stopped")
        : t("运行失败", "Failed"),
  }));
}

export async function archiveRequest(
  workspace,
  path = "",
  method = "GET",
  body,
) {
  const r = await fetch("/history" + path, {
    method,
    headers: {
      "X-Workspace": workspace,
      ...(method === "DELETE" ? { "If-Match": String(body) } : {}),
      ...(body && method !== "DELETE"
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body: body && method !== "DELETE" ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error(String(r.status));
  return r.status === 204 ? null : r.json();
}

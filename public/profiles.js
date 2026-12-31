export function endpoint(value) {
  const url = new URL(value.trim());
  if (url.username || url.password || url.search || url.hash)
    throw Error("Use a base URL without credentials, query or fragment");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname)
    )
  )
    throw Error("HTTPS required");
  return url.href.replace(/\/+$/, "");
}
export function profileFor(settings, role, builtin) {
  const config = settings[role] || settings.default;
  if (!config || config.kind === "rules") return { kind: "rules" };
  if (config.kind === "builtin") {
    if (!builtin) throw Error("Local model unavailable");
    return { kind: "builtin", model: builtin };
  }
  const model = config.model?.trim();
  if (!model) throw Error("Model ID required");
  const url = endpoint(config.url);
  return { kind: "custom", url, model, key: config.key || "" };
}
export function persist(settings) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(settings).map(([role, { kind, model, url }]) => [
        role,
        { kind, model, url },
      ]),
    ),
  );
}
export function restore(raw, builtin) {
  if (!raw) return { default: { kind: builtin ? "builtin" : "rules" } };
  try {
    const obj = JSON.parse(raw);
    const settings =
      obj.model && obj.url
        ? { default: { kind: "custom", model: obj.model, url: obj.url } }
        : obj;
    if (!settings.default) throw Error();
    for (const role of Object.keys(settings))
      profileFor(settings, role, builtin);
    return settings;
  } catch {
    return { default: { kind: "rules" } };
  }
}
export function parseLocalPlan(raw) {
  const { steps } = JSON.parse(raw);
  return JSON.stringify(steps);
}

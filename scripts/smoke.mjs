import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const app = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const lock = JSON.parse(
  await readFile(join(root, "package-lock.json"), "utf8"),
);
assert.equal(lock.version, app.version);
assert.equal(lock.packages[""].version, app.version);
assert.deepEqual(lock.packages[""].dependencies, app.dependencies);
assert.deepEqual(lock.packages[""].engines, app.engines);
for (const f of [
  "README.md",
  "README.zh-CN.md",
  "public/delivery.js",
  "docs/badges/version.svg",
]) {
  assert(
    (await readFile(join(root, f), "utf8")).includes(app.version),
    "Version mismatch in " + f,
  );
}
const listener = createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const data = await mkdtemp(join(tmpdir(), "traceloom-smoke-"));
const env = {
  ...process.env,
  TRACELOOM_PORT: String(port),
  TRACELOOM_NO_OPEN: "1",
  TRACELOOM_SELF_TEST: "",
  TRACELOOM_DATA_DIR: data,
  LOCAL_AI: "off",
  GITHUB_CLIENT_ID: "",
  GITHUB_CLIENT_SECRET: "",
};
const launch = () =>
  spawn(process.execPath, ["scripts/launch.mjs"], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
const child = launch(),
  exit = once(child, "exit");
const base = "http://localhost:" + port;
const signal = AbortSignal.timeout(30000);
try {
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (x) => {
      if (String(x).includes("Ready.")) resolve();
    });
    signal.addEventListener("abort", () => reject(Error("Startup timeout")), {
      once: true,
    });
    child.once("exit", (code) => reject(Error("Launcher exited " + code)));
  });
  for (const [file, match] of [
    ["/", "TraceLoom"],
    ["/about/", "v" + app.version],
    ["/about/page.js", "video"],
    ["/map.js", "neighborhood"],
    ["/semantic.js", "semanticIndex"],
    ["/icons/network.svg", "svg"],
  ]) {
    const r = await fetch(base + file, { signal });
    assert.equal(r.status, 200, file);
    assert((await r.text()).includes(match), file);
  }
  const me = await (await fetch(base + "/me", { signal })).json();
  assert.equal(me.oauth, false);
  assert.equal(me.localModel, null);
  assert.equal(me.embeddingModel, null);
  const clip = await fetch(base + "/about/demo.mp4", {
    signal,
    headers: { Range: "bytes=0-31" },
  });
  assert.equal(clip.status, 206);
  assert.match(clip.headers.get("content-type"), /video\/mp4/);
  assert.equal(
    Buffer.from(await clip.arrayBuffer()).toString("ascii", 4, 8),
    "ftyp",
  );
  const second =
    process.platform === "win32"
      ? spawn(process.env.ComSpec, ["/d", "/c", "Start-TraceLoom.cmd"], {
          cwd: root,
          env,
          windowsHide: true,
          stdio: ["ignore", "pipe", "inherit"],
        })
      : launch();
  let text = "";
  second.stdout.on("data", (d) => (text += d));
  try {
    const [code] = await once(second, "close", { signal });
    assert.equal(code, 0);
    assert.match(text, /already running/);
  } finally {
    if (second.exitCode === null) second.kill();
  }
  console.log(
    "Smoke passed: TraceLoom " +
      app.version +
      ", loopback startup, rules mode, UI, video range, second launch, version and lockfile.",
  );
} finally {
  if (child.exitCode === null) child.kill();
  await exit;
  await rm(data, { recursive: true, force: true });
}

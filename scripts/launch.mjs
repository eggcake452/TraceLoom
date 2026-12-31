import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:net";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const app = read("package.json");
const env = process.env;
const port = Number(env.TRACELOOM_PORT || 3721);
const base = "http://localhost:" + port;
function openWorkspace() {
  console.log("TraceLoom " + app.version + "   " + base);
  if (env.TRACELOOM_NO_OPEN || process.platform !== "win32") return;
  const browser = spawn(
    join(env.SystemRoot, "System32", "rundll32.exe"),
    ["url.dll,FileProtocolHandler", base],
    { stdio: "ignore", windowsHide: true, detached: true },
  );
  browser.on("error", () => console.warn("Open the link above in a browser."));
  browser.unref();
}
function hasPackages() {
  const lock = read("package-lock.json");
  if (lock.version !== app.version)
    throw Error(
      "package.json and package-lock.json disagree. Restore the matching lockfile.",
    );
  return (
    Object.entries(lock.packages).every(([key, entry]) => {
      if (!key || entry.optional) return true;
      try {
        return read(join(key, "package.json")).version === entry.version;
      } catch {
        return false;
      }
    }) &&
    ["typescript/lib/typescript.js", "lucide-static/icons/network.svg"].every(
      (x) => existsSync(join("node_modules", x)),
    )
  );
}
function prepare() {
  if (hasPackages()) return;
  console.log("Installing locked dependencies. This may take a few minutes...");
  const cli = join(
    dirname(process.execPath),
    "node_modules",
    "npm",
    "bin",
    "npm-cli.js",
  );
  if (!existsSync(cli))
    throw Error(
      "Install npm alongside Node.js 24 or run npm ci from the project folder.",
    );
  const run = spawnSync(
    process.execPath,
    [
      cli,
      "ci",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--prefer-offline",
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  if (run.status !== 0 || !hasPackages())
    throw Error(
      "Installation failed. Check the network and npm output, then retry.",
    );
}
function portFree() {
  const s = createServer();
  return new Promise((resolve, reject) => {
    s.once("error", (err) =>
      err.code === "EADDRINUSE" ? resolve(false) : reject(err),
    );
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}
async function existing() {
  try {
    const response = await fetch(base + "/app.js", {
      redirect: "error",
      signal: AbortSignal.timeout(2200),
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.includes("javascript")
    )
      return false;
    const code = await response.text();
    return (
      code.includes("<small>v" + app.version + "</small>") &&
      code.includes("notesLibrary")
    );
  } catch {
    return false;
  }
}
async function main() {
  if (process.versions.node.split(".")[0] !== "24")
    throw Error("Use Node.js 24 with npm.");
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("Invalid TRACELOOM_PORT. Use 1024 to 65535.");
  if (!(await portFree())) {
    if (!(await existing()))
      throw Error(
        "Port " +
          port +
          " is in use by another service or version. Stop that service, or set TRACELOOM_PORT.",
      );
    console.log("Workspace is already running.");
    openWorkspace();
    return;
  }
  prepare();
  Object.assign(env, { BIND: "127.0.0.1", PORT: String(port), ORIGIN: base });
  const { server } = await import("../server.mjs");
  for (let i = 0; i < 30; i++) {
    if (await existing()) {
      if (env.TRACELOOM_SELF_TEST === "1") {
        console.log(
          "TraceLoom " + app.version + " launch test passed at " + base,
        );
        server.close();
        return;
      }
      console.log("Ready. Keep this window open. Press Ctrl+C to stop.");
      openWorkspace();
      return;
    }
    await wait(150);
  }
  server.close();
  throw Error("The workspace did not start. Check the messages above.");
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});

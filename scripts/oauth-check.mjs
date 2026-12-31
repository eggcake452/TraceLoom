import assert from "node:assert/strict";
import { spawn } from "node:child_process";
const child = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    GITHUB_CLIENT_ID: "fake",
    GITHUB_CLIENT_SECRET: "fake",
    PORT: "3782",
  },
});
try {
  await new Promise((r) => child.stdout.once("data", r));
  const base = "http://localhost:3782";
  const r = await fetch(base + "/auth/login", { redirect: "manual" });
  const p = new URL(r.headers.get("location")).searchParams;
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.equal(p.get("code_challenge").length, 43);
  assert(r.headers.get("set-cookie").includes(p.get("state")));
  assert.equal(
    (await fetch(base + "/auth/callback?state=wrong&code=invalid")).status,
    400,
  );
  console.log("OAuth redirect and bad state OK");
} finally {
  child.kill();
}

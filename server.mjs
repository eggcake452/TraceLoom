import { registerHistory } from "./history.mjs";
import { embeddingModel, localModel, registerLocal } from "./local.mjs";
import express from "express";
import helmet from "helmet";
import { randomBytes, createHash } from "node:crypto";
const app = express(),
  env = process.env,
  port = Number(env.PORT || 3721);
const origin = env.ORIGIN || "http://localhost:" + port;
const id = env.GITHUB_CLIENT_ID,
  secret = env.GITHUB_CLIENT_SECRET;
if (Boolean(id) !== Boolean(secret)) throw Error("Set both GitHub credentials");
const cb = origin + "/auth/callback",
  sessions = new Map(),
  pending = new Map();
const token = () => randomBytes(32).toString("base64url");
const cookie = (req, name) =>
  req.headers.cookie
    ?.split(/; */)
    .find((x) => x.startsWith(name + "="))
    ?.slice(name.length + 1);
const options = {
  httpOnly: true,
  sameSite: "lax",
  secure: origin.startsWith("https:"),
  path: "/",
};
function save(map, data, ms) {
  const key = token();
  map.set(key, data);
  setTimeout(() => map.delete(key), ms).unref();
  return key;
}
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        connectSrc: [
          "'self'",
          "https:",
          "http://localhost:*",
          "http://127.0.0.1:*",
        ],
        upgradeInsecureRequests: null,
      },
    },
  }),
);
app.use((req, res, next) => {
  if (![new URL(origin).host, "127.0.0.1:" + port].includes(req.headers.host))
    return res.sendStatus(403);
  res.set("Cache-Control", "no-store");
  next();
});
app.get("/auth/login", (req, res) => {
  if (!id) return res.sendStatus(503);
  const verifier = token(),
    state = save(pending, verifier, 600000);
  res.cookie("state", state, { ...options, maxAge: 600000 });
  res.redirect(
    "https://github.com/login/oauth/authorize?" +
      new URLSearchParams({
        client_id: id,
        redirect_uri: cb,
        state,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      }),
  );
});
app.get("/auth/callback", async (req, res) => {
  const { state, code } = req.query,
    verifier = pending.get(state);
  if (!verifier || state !== cookie(req, "state") || typeof code !== "string")
    return res.sendStatus(400);
  pending.delete(state);
  try {
    const r = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({
        client_id: id,
        client_secret: secret,
        code,
        redirect_uri: cb,
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const { access_token } = await r.json();
    if (!access_token) throw Error();
    const user = await (
      await fetch("https://api.github.com/user", {
        headers: { Authorization: "Bearer " + access_token },
        signal: AbortSignal.timeout(15000),
      })
    ).json();
    if (!user.login || !Number.isSafeInteger(user.id)) throw Error();
    res
      .cookie(
        "sid",
        save(sessions, { login: user.login, id: user.id }, 28800000),
        {
          ...options,
          maxAge: 28800000,
        },
      )
      .redirect("/");
  } catch {
    res.status(502).send("GitHub login failed");
  }
});
app.post("/logout", (req, res) => {
  sessions.delete(cookie(req, "sid"));
  res.clearCookie("sid", options).redirect("/");
});
const guestName = "loom_guest_" + port;
function workspace(req) {
  const account = sessions.get(cookie(req, "sid"));
  const guest = cookie(req, guestName);
  const key = id
    ? account
      ? "github:" + account.id
      : null
    : /^[\w-]{43}$/.test(guest || "")
      ? "local:" + guest
      : null;
  return key ? createHash("sha256").update(key).digest("hex") : null;
}
app.get("/me", (req, res) => {
  let key = workspace(req);
  if (!id && !key) {
    const guest = token();
    res.cookie(guestName, guest, { ...options, maxAge: 365 * 86400000 });
    key = createHash("sha256")
      .update("local:" + guest)
      .digest("hex");
  }
  res.json({
    workspace: key,
    localModel,
    embeddingModel,
    oauth: !!id,
    user: sessions.get(cookie(req, "sid"))?.login || null,
  });
});
registerHistory(app, origin, workspace);
registerLocal(app, origin, (req) => !id || sessions.has(cookie(req, "sid")));
app.get("/lib/typescript.js", (req, res) =>
  res.sendFile("typescript.js", { root: "node_modules/typescript/lib" }),
);
app.use("/icons", express.static("node_modules/lucide-static/icons"));
app.use(express.static("public"));
export const server = app.listen(port, env.BIND || "127.0.0.1", () =>
  console.log(origin),
);

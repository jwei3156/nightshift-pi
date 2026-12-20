import { providers, profile, checkProvider, textOnly } from "./models.ts";
import fastify from "fastify";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import multipart from "@fastify/multipart";
import serve from "@fastify/static";
import { hash, verify } from "@node-rs/argon2";
import { TOTP, Secret } from "otpauth";
import qrcode from "qrcode";
import { randomUUID, createHash } from "node:crypto";
import { basename, join, resolve } from "node:path";
import {
  renameSync,
  rmSync,
  readdirSync,
  createWriteStream,
  createReadStream,
  mkdirSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { cp } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import * as s from "./store.ts";
import * as library from "./skills.ts";
import {
  rename,
  markRead,
  setPinned,
  interrupt,
  notes,
  supplement,
  recover,
  tick,
  pause,
  shutdown,
  busy,
  live,
} from "./runner.ts";
import { inWindow } from "./time.ts";
import type { Task } from "../shared.ts";
import type { WebSocket } from "ws";
process.umask(0o077);
const app = fastify({ bodyLimit: 200000 });
const port = Number(process.env.PORT || 4821);
const origin = process.env.NS_ORIGIN || "http://127.0.0.1:" + port;
const sessionKey = (id: string) =>
  createHash("sha256").update(id).digest("hex");
const sessions = new Map<string, number>(
  s
    .get<[string, number][]>("sessions", [])
    .filter(([, expiry]) => expiry > Date.now()),
);
function persistSessions() {
  for (const [key, expiry] of sessions)
    if (expiry <= Date.now()) sessions.delete(key);
  s.set("sessions", Array.from(sessions));
}
const clients = new Map<WebSocket, string>();
const cookieOptions = {
  httpOnly: true,
  secure: origin.startsWith("https:"),
  sameSite: "strict" as const,
  path: "/",
};
const valid = (sid: string) =>
  (sessions.get(sessionKey(sid)) || 0) > Date.now();
let redraw = false;
s.onChange(() => {
  if (!redraw) {
    redraw = true;
    setTimeout(() => {
      redraw = false;
      for (const [ws, id] of clients)
        if (valid(id)) ws.send("changed");
        else ws.close();
    }, 100);
  }
});
await app.register(cookie);
await app.register(websocket);
await app.register(multipart, {
  limits: { fileSize: 512 * 1024 ** 2, files: 20, fields: 10 },
});
await app.register(serve, { root: resolve("dist") });
app.setErrorHandler((e: any, req, res) => {
  res
    .code(400)
    .send({ error: e.code ? "操作失败，请检查文件或请求大小" : e.message });
});
app.addHook("onRequest", async (req, res) => {
  res
    .header("X-Content-Type-Options", "nosniff")
    .header(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'",
    );
  const route = req.routeOptions.url;
  if (!route?.startsWith("/api/") && route !== "/ws") return;
  res.header("cache-control", "no-store");
  if (
    req.headers.host !== new URL(origin).host ||
    ((req.method !== "GET" || req.headers.upgrade) &&
      req.headers.origin !== origin)
  )
    return res.code(403).send({ error: "来源不匹配" });
  if (route === "/api/auth" || route === "/api/login") return;
  if (!valid(req.cookies.sid || ""))
    return res.code(401).send({ error: "请先登录" });
});
const password = () => s.get("password", "");
const otp = (secret: string) =>
  new TOTP({
    issuer: "nightshift",
    label: "admin",
    secret: Secret.fromBase32(secret),
  });
let attempts: number[] = [],
  pending = "",
  settingUp = false;
app.get("/api/auth", async (req) => ({
  signed: valid(req.cookies.sid || ""),
  setup: !password(),
  totp: !!s.get("otp", ""),
}));
app.post("/api/login", async (req, res) => {
  const { pass, code, trust } = req.body as any;
  attempts = attempts.filter((t) => Date.now() - t < 300000);
  if (attempts.length >= 8) throw Error("尝试过多，请稍后再试");
  attempts.push(Date.now());
  if (typeof pass !== "string" || pass.length < 12 || pass.length > 200)
    throw Error("请使用 12 到 200 个字符的密码");
  const secret = s.get("otp", "");
  if (!password()) {
    if (settingUp || process.env.NS_ORIGIN) throw Error("请先在本机初始化");
    settingUp = true;
    try {
      s.set("password", await hash(pass));
    } finally {
      settingUp = false;
    }
  } else if (
    !(await verify(password(), pass)) ||
    (secret &&
      otp(secret).validate({ token: String(code), window: 1 }) === null)
  )
    throw Error("密码或动态码有误");
  const id = randomUUID(),
    maxAge = trust ? 2592000 : 43200;
  attempts = [];
  sessions.set(sessionKey(id), Date.now() + maxAge * 1000);
  persistSessions();
  res.setCookie("sid", id, { ...cookieOptions, maxAge });
  return { ok: true };
});
app.post("/api/logout", async (req, res) => {
  sessions.delete(sessionKey(req.cookies.sid!));
  persistSessions();
  res.clearCookie("sid", { path: "/" });
  s.notify();
  return { ok: true };
});
app.post("/api/password", async (req) => {
  const { previous, next } = req.body as any;
  if (
    typeof next !== "string" ||
    next.length < 12 ||
    next.length > 200 ||
    !(await verify(password(), previous))
  )
    throw Error("原密码不正确，或新密码不符合要求");
  s.set("password", await hash(next));
  sessions.clear();
  persistSessions();
  s.notify();
  return { ok: true };
});
app.post("/api/totp", async (req) => {
  const { code } = req.body as any;
  if (s.get("otp", "")) throw Error("动态码已开启");
  if (!code) {
    pending = new Secret({ size: 20 }).base32;
    return { qr: await qrcode.toDataURL(otp(pending).toString()) };
  }
  if (!pending || otp(pending).validate({ token: String(code) }) === null)
    throw Error("验证码无效");
  s.set("otp", pending);
  pending = "";
  for (const k of sessions.keys())
    if (k !== sessionKey(req.cookies.sid!)) sessions.delete(k);
  persistSessions();
  s.notify();
  return { ok: true };
});
app.get("/ws", { websocket: true }, (ws, req) => {
  clients.set(ws, req.cookies.sid!);
  ws.on("close", () => clients.delete(ws));
});
app.get("/api/state", async () => ({
  tasks: s.tasks(),
  skills: library.skills(),
  models: s.modelChoices(),
  textOnly,
  modelConfigs: providers.map((k) => profile(k)),
  schedule: s.schedule(),
  windowOpen: inWindow(s.schedule()),
  disk: s.disk(),
  totp: !!s.get("otp", ""),
  imports: Object.keys(s.imports),
}));
app.post("/api/models/check", async (req) => {
  const k = providers.find((k) => k === (req.body as any)?.provider);
  if (!k) throw Error("无效模型");
  const result = await checkProvider(k);
  if (result.ids?.length) {
    s.set("catalogue:" + k, { endpoint: profile(k).endpoint, ids: result.ids });
    s.notify();
  }
  return result;
});
app.post("/api/models/default", async (req) => {
  const model = (req.body as any)?.model;
  if (!s.modelChoices().includes(model)) throw Error("请选择可用模型");
  const schedule = { ...s.schedule(), model };
  s.set("schedule", schedule);
  s.notify();
  return schedule;
});
app.post("/api/settings", async (req) => {
  const { weekday, weekend, enabled, model } = req.body as any;
  if (!s.modelChoices().includes(model) || typeof enabled !== "boolean")
    throw Error("设置无效");
  for (const [m, a, b] of [weekday, weekend])
    if (
      !["all", "off", "hours"].includes(m) ||
      ![a, b].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
      (m === "hours" && a === b)
    )
      throw Error("请检查起止时间");
  s.set("schedule", { weekday, weekend, enabled, model });
  s.notify();
  return { ok: true };
});
app.get("/api/instructions", async () => ({ text: s.get("instructions", "") }));
app.post("/api/instructions", async (req) => {
  const { text } = req.body as any;
  if (typeof text !== "string" || text.length > 16000)
    throw Error("最多 16000 字符");
  s.set("instructions", text.trim());
  return { ok: true };
});
app.get("/api/skills/:name", async (req) => ({
  text: library.skillText((req.params as any).name),
}));
app.post("/api/skills", async (req) => {
  if (req.isMultipart()) {
    const part = await req.file({
      limits: { fileSize: 8 * 1024 ** 2, files: 1 },
    });
    if (!part || s.disk() >= 90) throw Error("请检查文件或磁盘空间");
    const buffer = await part.toBuffer();
    if (part.file.truncated) throw Error("文件最多 8 MB");
    return { name: await library.upload(part.filename, buffer) };
  }
  const { previous, text, remove } = req.body as any;
  if (remove) {
    library.removeSkill(remove);
    return { ok: true };
  }
  return { name: library.edit(text, previous) };
});
app.get("/api/files", async () =>
  s
    .tasks()
    .filter((t) => !t.archivedAt)
    .map((t) => ({ id: t.id, title: t.title, files: s.files(t) }))
    .filter((t) => t.files.length),
);
app.get("/api/tasks/:id", async (req) => {
  const t = s.task((req.params as any).id);
  return {
    unreadRun: t.unreadRun,
    events: s.history(t, Number((req.query as any).after) || 0),
    files: s.files(t),
    activity: live.get(t.id),
    notes: notes(t),
    usage: s.get(s.keyFor(t, "usage"), null),
    elapsed: s.get(s.keyFor(t, "elapsed"), 0),
  };
});
app.get("/api/tasks/:id/file", async (req, res) => {
  const f = s.download(s.task((req.params as any).id), (req.query as any).path);
  res.header(
    "content-disposition",
    "attachment; filename*=UTF-8''" + encodeURIComponent(basename(f)),
  );
  return res.type("application/octet-stream").send(createReadStream(f));
});
function enqueue(t: Task, how: string) {
  if (t.archivedAt) throw Error("会话已归档");
  if (!["normal", "next", "now", "interrupt"].includes(how))
    throw Error("执行方式无效");
  const current = s
    .tasks()
    .find((x) => ["running", "pausing"].includes(x.status));
  if (current && how === "now")
    throw Error("已有执行任务，请选择置顶或暂停当前任务");
  if (current?.status === "running" && how === "interrupt")
    pause(current, "manual");
  t.immediate = how !== "normal";
  t.status = "queued";
  s.save(t, t.immediate ? "front" : "back");
}
app.post("/api/tasks", async (req) => {
  if (s.disk() >= 90) throw Error("磁盘空间不足");
  const params: Record<string, string> = Object.create(null);
  const id = randomUUID(),
    folder = join(s.base, id);
  try {
    for (const k of ["input", "sessions", "checkpoints", "output", "workspace"])
      mkdirSync(join(folder, k), { recursive: true });
    for await (const part of req.parts()) {
      if (part.type === "field") params[part.fieldname] = String(part.value);
      else {
        const name = basename(part.filename);
        if (!name || name.startsWith(".")) throw Error("文件名无效");
        await pipeline(
          part.file,
          createWriteStream(join(folder, "input", name), { flags: "wx" }),
        );
        if (part.file.truncated) throw Error("文件超过 512 MB");
      }
    }
    const { message, model, how, source, parent } = params;
    const selected = JSON.parse(params.skills || "[]");
    if (
      !message?.trim() ||
      message.length > 20000 ||
      !s.modelChoices().includes(model)
    )
      throw Error("请检查内容与模型");
    if (
      textOnly &&
      model !== s.models[0] &&
      (source || readdirSync(join(folder, "input")).length)
    )
      throw Error("当前执行环境仅支持文本，请移除附件和目录");
    if (source) {
      if (!Object.hasOwn(s.imports, source)) throw Error("未授权目录");
      const root = realpathSync(s.imports[source]);
      if (s.base.startsWith(root + "/") || root === s.base)
        throw Error("不能导入应用数据");
      await cp(root, join(folder, "input", "import"), {
        recursive: true,
        force: false,
        errorOnExist: true,
        filter: (f) => {
          const x = lstatSync(f);
          return (
            !basename(f).startsWith(".") && (x.isDirectory() || x.isFile())
          );
        },
      });
    }
    if (how === "now" && busy())
      throw Error("执行状态已变化，请重新发送并选择排队方式");
    const t: Task = parent
      ? s.task(parent)
      : {
          id,
          title:
            message
              .trim()
              .split(/[。！？!?\n]|\.\s/)[0]
              .slice(0, 48) || message.trim().slice(0, 48),
          run: 0,
          status: "queued",
          reason: "",
          updated: 0,
          model,
          immediate: false,
        };
    if (!["normal", "next", "now", "interrupt"].includes(how))
      throw Error("执行方式无效");
    if (parent) {
      if (t.archivedAt) throw Error("请先取消归档再发送消息");
      if (!["review", "waiting", "failed", "paused"].includes(t.status))
        throw Error("请等待本轮结束");
    }
    const skills = library.bindSkills(t, id, selected);
    if (parent) {
      if (readdirSync(join(folder, "input")).length)
        renameSync(join(folder, "input"), s.dir(t, "input", id));
      rmSync(folder, { recursive: true });
    }
    t.reason = "";
    t.model = model;
    enqueue(t, how);
    s.set(s.keyFor(t, "compact"), false);
    s.set(s.keyFor(t, "initial"), { id, skills, sent: false });
    if (skills.length) s.event(t, "skills", skills.join(" · "));
    s.event(t, "user", message.trim());
    return { id: t.id };
  } catch (error) {
    if (!s.tasks().some((t) => t.id === id))
      await import("node:fs/promises").then((fs) =>
        fs.rm(folder, { recursive: true, force: true }),
      );
    throw error;
  }
});
app.post("/api/action", async (req) => {
  const { id, action, order, how } = req.body as any;
  if (action === "sort") {
    const q = s.tasks().filter((t) => !t.archivedAt && t.status === "queued");
    if (q.length !== order.length || !q.every((t) => order.includes(t.id)))
      throw Error("队列已变化");
    s.db.exec("BEGIN");
    try {
      for (const k of order) s.save(s.task(k), "back");
      s.db.exec("COMMIT");
    } catch (e) {
      s.db.exec("ROLLBACK");
      throw e;
    }
    return { ok: true };
  }
  const t = s.task(id);
  const { title, text, skills, confirm } = req.body as any;
  if (action === "read") markRead(t, (req.body as any).run);
  else if (action === "purge" && confirm === t.id) s.purge(t);
  else if (action === "unarchive" && t.archivedAt) {
    delete t.archivedAt;
    s.saveMetadata(t);
  } else if (t.archivedAt) throw Error("已归档会话只允许查看，请先取消归档");
  else if (action === "archive") s.archive(t);
  else if (action === "pin" || action === "unpin")
    setPinned(t, action === "pin");
  else if (action === "rename") rename(t, title);
  else if (action === "steer" || action === "follow_up")
    supplement(t, action, text, skills || []);
  else if (action === "abort") interrupt(t);
  else if (action === "compact" && t.status === "review") {
    enqueue(t, how);
    s.set(s.keyFor(t, "compact"), true);
  } else if (action === "pause") pause(t, "manual");
  else if (
    action === "resume" &&
    ["paused", "failed", "queued"].includes(t.status)
  ) {
    if (t.status !== "queued") t.reason = "resume";
    enqueue(t, how);
  } else throw Error("当前操作不可用");
  return { ok: true };
});
s.migrateSessions();
recover();
await app.listen({ host: "127.0.0.1", port });
console.log("nightshift " + origin);
const timer = setInterval(() => void tick().catch(console.error), 500);
async function close() {
  clearInterval(timer);
  shutdown();
  for (const ws of clients.keys()) ws.close();
  await app.close();
  while (busy()) await new Promise((ok) => setTimeout(ok, 300));
  process.exit();
}
process.once("SIGINT", close);
process.once("SIGTERM", close);

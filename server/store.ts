import { modelKey } from "../shared.ts";
import { providers, profile } from "./models.ts";
import {
  QueryBuilder,
  sqliteTable,
  integer,
  text,
} from "drizzle-orm/sqlite-core";
import { and, gt, eq } from "drizzle-orm";
const events = sqliteTable("events", {
  seq: integer().primaryKey(),
  task: text(),
  run: integer(),
  type: text(),
  text: text(),
  at: integer(),
});
const builder = new QueryBuilder();
import { DatabaseSync } from "node:sqlite";
import {
  mkdirSync,
  rmSync,
  writeFileSync,
  renameSync,
  statfsSync,
  readdirSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { resolve, join, relative, sep } from "node:path";
import type { Task, Schedule, Asset } from "../shared.ts";
import { randomUUID } from "node:crypto";
const dataRoot = resolve(process.env.NS_DATA || ".data");
mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
export const base = realpathSync(dataRoot);
export const db = new DatabaseSync(join(base, "nightshift.sqlite"));
db.exec(`pragma journal_mode=WAL;
CREATE TABLE IF NOT EXISTS kv(key text primary key,value text not null);
CREATE TABLE IF NOT EXISTS tasks(id text primary key,position integer,body text not null);
CREATE TABLE IF NOT EXISTS events(seq integer primary key,task text,run integer,type text,text text,at integer);
CREATE INDEX IF NOT EXISTS timeline ON events(task,seq);`);
export function get<T>(k: string, def: T): T {
  const r = db.prepare("select value from kv where key=?").get(k);
  return r ? JSON.parse(String(r.value)) : def;
}
export function set(k: string, v: unknown) {
  db.prepare("insert or replace into kv values (?,?)").run(
    k,
    JSON.stringify(v),
  );
}
export const models = [
  "本地演示",
  ...providers.filter((k) => profile(k).configured),
];
export function modelChoices() {
  const choices = [...models];
  for (const provider of providers) {
    const config = profile(provider);
    if (config.configured) {
      const cached = get("catalogue:" + provider, {
        endpoint: "",
        ids: [] as string[],
      });
      if (cached.endpoint === config.endpoint)
        for (const id of cached.ids) choices.push(modelKey(config, id));
    }
  }
  return [...new Set(choices)];
}
export const imports = JSON.parse(process.env.NS_IMPORTS || "{}") as Record<
  string,
  string
>;
export function schedule() {
  return get<Schedule>("schedule", {
    enabled: true,
    weekday: ["hours", "20:00", "08:00"],
    weekend: ["all", "00:00", "23:59"],
    model: models[1] || models[0],
  });
}
export const dir = (t: Task, ...p: string[]) => join(base, t.id, ...p);
export function tasks(): Task[] {
  return db
    .prepare("select body from tasks order by position,rowid")
    .all()
    .map((row) => JSON.parse(String(row.body)));
}
export function task(id: string): Task {
  const row = db.prepare("select body from tasks where id=?").get(id);
  if (!row) throw Error("找不到任务");
  return JSON.parse(String(row.body));
}
export let notify = () => {};
export function onChange(fn: () => void) {
  notify = fn;
}
// Metadata changes should not move a session in the recent list or the queue.
export function saveMetadata(t: Task) {
  db.prepare("update tasks set body=? where id=?").run(JSON.stringify(t), t.id);
  notify();
}
export function save(t: Task, where?: "front" | "back") {
  t.updated = Date.now();
  if (where)
    db.prepare(
      "insert or replace into tasks values (?,(select coalesce(" +
        (where === "front" ? "min(position),0)-1" : "max(position),0)+1") +
        " from tasks),?)",
    ).run(t.id, JSON.stringify(t));
  else return saveMetadata(t);
  notify();
}
export function event(t: Task, type: string, text: string) {
  db.prepare("insert into events(task,run,type,text,at) values(?,?,?,?,?)").run(
    t.id,
    t.run,
    type,
    text.slice(0, type === "call" || type === "finish" ? 160000 : 24000),
    Date.now(),
  );
  notify();
}
export function history(t: Task, after = 0) {
  const { task, ...fields } = {
    seq: events.seq,
    task: events.task,
    type: events.type,
    text: events.text,
    run: events.run,
    at: events.at,
  };
  const query = builder
    .select(fields)
    .from(events)
    .where(and(eq(task, t.id), gt(events.seq, after)))
    .orderBy(events.seq)
    .toSQL();
  return db.prepare(query.sql).all(...(query.params as string[]));
}
export function atomic(file: string, value: unknown) {
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
  renameSync(tmp, file);
}
export function snapshot(t: Task, step: string) {
  const last = db
    .prepare(
      "select text from events where task=? and type='progress' order by seq desc limit 1",
    )
    .get(t.id);
  const state = {
    ...t,
    at: Date.now(),
    step,
    progress: last?.text,
    session: "session.jsonl",
    workspace: "workspace",
  };
  atomic(
    dir(t, "checkpoints", Date.now() + "-" + randomUUID() + ".json"),
    state,
  );
  atomic(dir(t, "latest.json"), state);
}
export function disk() {
  const s = statfsSync(base);
  return Math.floor(100 * (1 - s.bavail / s.blocks));
}
export function files(t: Task) {
  const out: Asset[] = [];
  const visit = (path: string) => {
    for (const name of readdirSync(path)) {
      const f = join(path, name),
        s = lstatSync(f);
      if (s.isDirectory()) visit(f);
      else if (s.isFile() && s.nlink === 1)
        out.push({
          path: relative(dir(t), f).split(sep).join("/"),
          size: s.size,
          name,
        });
    }
  };
  for (const key of ["input", "output"]) visit(dir(t, key));
  return out;
}
export function download(t: Task, p: string) {
  const key = p.split("/")[0];
  if (!["input", "output"].includes(key)) throw Error("无效路径");
  const f = realpathSync(dir(t, p)),
    stat = lstatSync(f);
  if (!f.startsWith(dir(t, key) + sep) || !stat.isFile() || stat.nlink !== 1)
    throw Error("无效文件");
  return f;
}

export function archive(t: Task) {
  if (t.archivedAt || ["running", "pausing"].includes(t.status))
    throw Error("请先暂停并等待保存完成");
  // Restoring must never restart an unattended job.
  if (t.status === "queued") t.status = "paused";
  if (t.status === "paused") t.reason = "manual";
  t.immediate = false;
  t.archivedAt = Date.now();
  saveMetadata(t);
}
export function migrateSessions() {
  const legacy = db
    .prepare(
      "select body from tasks where json_extract(body,'$.status') in ('closed','trash')",
    )
    .all();
  if (!legacy.length) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of legacy) {
      const old = JSON.parse(String(row.body));
      const { previous, status, ...rest } = old;
      const t: Task = {
        ...rest,
        status: "review",
        immediate: false,
        reason: "",
      };
      if (status === "trash") {
        t.archivedAt = t.updated || Date.now();
        if (["waiting", "failed", "paused", "queued"].includes(previous))
          t.status = previous === "queued" ? "paused" : previous;
        if (t.status === "paused") t.reason = "manual";
      }
      saveMetadata(t);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function purge(t: Task) {
  if (!t.archivedAt) throw Error("只能彻底删除已归档的会话");
  const staging = join(base, ".purge-" + randomUUID());
  renameSync(dir(t), staging);
  db.exec("BEGIN");
  try {
    db.prepare("delete from events where task=?").run(t.id);
    db.prepare("delete from kv where key like ?").run("task:" + t.id + ":%");
    db.prepare("delete from tasks where id=?").run(t.id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    renameSync(staging, dir(t));
    throw e;
  }
  rmSync(staging, { recursive: true, force: true });
  notify();
}
export const keyFor = (t: Task, key: string) => "task:" + t.id + ":" + key;

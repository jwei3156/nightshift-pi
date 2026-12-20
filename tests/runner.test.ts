import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Task } from "../shared.ts";
process.env.NS_DATA = mkdtempSync(tmpdir() + "/ns-test-");
const s = await import("../server/store.ts");
const { tick, pause, recover } = await import("../server/runner.ts");
function create(id: string, text = "测试") {
  const t: Task = {
    id,
    title: text,
    status: "queued",
    model: "本地演示",
    immediate: true,
    reason: "",
    run: 0,
    updated: 0,
  };
  for (const d of ["sessions", "input", "output", "workspace", "checkpoints"])
    mkdirSync(s.dir(t, d), { recursive: true });
  s.save(t, "back");
  s.event(t, "user", text);
  return t;
}
test("Pi RPC 交付、提问、串行、恢复", { timeout: 32000 }, async () => {
  const a = create("a"),
    b = create("b", "演示提问");
  await Promise.all([tick(), tick()]);
  assert.equal(s.task("a").status, "review", JSON.stringify(s.history(a)));
  assert.equal(s.files(a).length, 1);
  assert.equal(s.task("b").status, "queued");
  await tick();
  assert.equal(s.task("b").status, "waiting", JSON.stringify(s.history(b)));
  const c = create("c");
  const running = tick();
  pause(s.task(c.id), "manual");
  await running;
  assert.equal(s.task("c").status, "paused");
  s.save({ ...s.task("a"), status: "queued", immediate: true }, "back");
  s.event(a, "user", "再试一次");
  await tick();
  assert.equal(s.files(a).length, 2, JSON.stringify(s.history(a)));
  assert.ok(
    readFileSync(s.dir(a, "sessions", "session.jsonl"), "utf8").includes(
      "再试一次",
    ),
  );
  s.save({ ...s.task("b"), status: "running" });
  recover();
  assert.equal(s.task("b").status, "paused");
});
test("暂停后自动恢复与保留会话", async () => {
  const c = s.task("c");
  assert.equal(
    JSON.parse(readFileSync(s.dir(c, "latest.json"), "utf8")).status,
    "paused",
  );
  s.set("schedule", {
    ...s.schedule(),
    weekday: ["all", "00:00", "23:59"],
    weekend: ["all", "00:00", "23:59"],
  });
  c.reason = "window";
  s.save(c);
  await tick();
  assert.equal(s.task("c").status, "review", JSON.stringify(s.history(c)));
  assert.equal(s.task("c").run, 2);
  assert.ok(s.files(c).length);
});
test("关闭窗口后保留排队，原始文件和系统目录隔离", async () => {
  const d = create("d");
  d.immediate = false;
  s.save(d);
  s.set("schedule", { ...s.schedule(), enabled: false });
  await tick();
  assert.equal(s.task("d").status, "queued");
  assert.throws(() => s.download(s.task("a"), "input/../latest.json"));
  assert.throws(() => s.download(s.task("a"), "sessions/session.jsonl"));
});
test("Pi 运行中插话、追加、改名和上下文统计", async () => {
  const { supplement, rename, notes } = await import("../server/runner.ts");
  const lib = await import("../server/skills.ts");
  const name = lib.edit(
    "---\nname: summarize\ndescription: 简述\n---\n请简短回答",
  );
  const t = create("pending");
  const run = tick();
  supplement(t, "follow_up", "最后处理", []);
  supplement(t, "steer", "优先处理", [name]);
  lib.removeSkill(name);
  rename(t, "新名称");
  await run;
  assert.equal(s.task(t.id).title, "新名称");
  assert.deepEqual(notes(t), [], JSON.stringify(s.history(t)));
  assert.deepEqual(
    s
      .history(t)
      .filter((e) => e.type === "user")
      .map((e) => e.text),
    ["测试", "优先处理", "最后处理"],
  );
  assert.ok(s.get(s.keyFor(t, "usage"), null));
  assert.ok(
    readFileSync(s.dir(t, "sessions", "session.jsonl"), "utf8").includes(
      "请简短回答",
    ),
  );
});
test("停止生成保留未消费的输入，恢复时投递一次", async () => {
  const { supplement, interrupt, notes, live } =
    await import("../server/runner.ts");
  const t = create("stop");
  const run = tick();
  supplement(t, "follow_up", "最后一条", []);
  for (let n = 0; n < 100 && !live.get(t.id)?.queued; n++)
    await new Promise((r) => setTimeout(r, 50));
  assert.equal(live.get(t.id)?.queued, 1);
  interrupt(s.task(t.id));
  await run;
  assert.equal(s.task(t.id).status, "paused");
  assert.equal(notes(t).length, 1);
  s.save({
    ...s.task(t.id),
    status: "queued",
    immediate: true,
    reason: "resume",
  });
  await tick();
  assert.equal(notes(t).length, 0);
  assert.equal(s.history(t).filter((x) => x.text === "最后一条").length, 1);
});
test("手动压缩走 Pi RPC，不重放原任务", async () => {
  const t = s.task("pending");
  const count = s.files(t).length;
  s.set(s.keyFor(t, "compact"), true);
  s.save({ ...t, status: "queued", immediate: true });
  await tick();
  assert.equal(s.task(t.id).status, "review");
  assert.equal(s.files(t).length, count);
  assert.equal(s.get(s.keyFor(t, "compact"), true), false);
  assert.ok(
    s
      .history(t)
      .some(
        (e) => e.text === "已压缩上下文" || e.text === "会话较短，暂时无需压缩",
      ),
  );
});
test("旧版结束、回收站迁移可重跑，保留会话历史和附件", async () => {
  const a = s.task("a"),
    b = s.task("b");
  const oldHistory = s.history(a),
    oldFiles = s.files(a),
    session = readFileSync(s.dir(a, "sessions", "session.jsonl"));
  const update = s.db.prepare("update tasks set body=? where id=?");
  update.run(JSON.stringify({ ...a, status: "closed" }), a.id);
  update.run(
    JSON.stringify({
      ...b,
      status: "trash",
      previous: "queued",
      immediate: true,
    }),
    b.id,
  );
  s.migrateSessions();
  s.migrateSessions();
  const recent = s.task(a.id),
    archived = s.task(b.id);
  assert.equal(recent.status, "review");
  assert.equal(recent.updated, a.updated);
  assert.equal(archived.status, "paused");
  assert.equal(archived.archivedAt, b.updated);
  assert.equal(archived.immediate, false);
  assert.equal(archived.reason, "manual");
  assert.deepEqual(s.history(a), oldHistory);
  assert.deepEqual(s.files(a), oldFiles);
  assert.deepEqual(
    readFileSync(s.dir(a, "sessions", "session.jsonl")),
    session,
  );
  assert.throws(() => s.purge(recent));
  s.save({ ...recent, status: "queued", immediate: true }, "back");
  s.event(recent, "user", "旧会话追加");
  await tick();
  assert.equal(s.task(a.id).status, "review");
  assert.equal(s.task(a.id).run, a.run + 1);
  assert.equal(s.files(a).length, oldFiles.length + 1);
});
test("新的完成、提问及失败均产生未读，过期已读不覆盖后续结果", async () => {
  const { markRead, setPinned } = await import("../server/runner.ts");
  const a = s.task("a");
  assert.equal(a.unreadRun, a.run);
  markRead(a, a.run - 1);
  assert.equal(s.task(a.id).unreadRun, a.run);
  setPinned(a, true);
  markRead(s.task(a.id), a.run);
  assert.equal(s.task(a.id).unreadRun, undefined);
  assert.equal(s.task(a.id).updated, a.updated);
  assert.ok(s.task(a.id).pinnedAt);
  const b = create("askagain", "演示提问");
  await tick();
  assert.equal(s.task(b.id).unreadRun, 1);
  assert.equal(s.task(b.id).status, "waiting");
  const bad = create("bad");
  s.save({ ...bad, model: "missing" });
  await tick();
  assert.equal(s.task(bad.id).status, "failed");
  assert.equal(s.task(bad.id).unreadRun, 1);
});
test("归档不会触发自动恢复，也不能直接归档正在执行的会话", async () => {
  const t = create("paused-archive");
  assert.throws(() => s.archive({ ...t, status: "running" }));
  assert.throws(() => s.archive({ ...t, status: "pausing" }));
  s.archive({ ...t, status: "paused", reason: "window" });
  assert.equal(s.task(t.id).reason, "manual");
  assert.equal(s.task(t.id).immediate, false);
  s.archive(s.task("d"));
  s.set("schedule", { ...s.schedule(), enabled: true });
  await tick();
  assert.equal(s.task(t.id).run, 0);
  assert.equal(s.task("d").run, 0);
});

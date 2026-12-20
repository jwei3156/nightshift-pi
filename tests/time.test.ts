import test from "node:test";
import assert from "node:assert/strict";
import { inWindow } from "../server/time.ts";
const schedule = {
  enabled: true,
  weekday: ["hours", "20:00", "08:00"],
  weekend: ["all", "00:00", "23:59"],
  model: "本地演示",
};
test("按北京时间跨午夜，开始含、结束不含", () => {
  const allowed = (hm: string) =>
    inWindow(schedule, new Date("2026-12-16T" + hm + ":00+08:00"));
  assert.equal(allowed("19:59"), false);
  assert.equal(allowed("20:00"), true);
  assert.equal(allowed("00:00"), true);
  assert.equal(allowed("07:59"), true);
  assert.equal(allowed("08:00"), false);
});
test("周末与总开关", () => {
  const sat = new Date("2026-12-19T07:00:00Z");
  assert.equal(inWindow(schedule, sat), true);
  assert.equal(inWindow({ ...schedule, enabled: false }, sat), false);
  assert.equal(
    inWindow({ ...schedule, weekend: ["off", "00:00", "00:00"] }, sat),
    false,
  );
});

import type { Schedule } from "../shared.ts";
export function inWindow(s: Schedule, now = new Date()) {
  if (!s.enabled) return false;
  const time = new Date(now.getTime() + 8 * 3600000);
  const hm = time.toISOString().slice(11, 16);
  const get = (day: number) => (day === 0 || day === 6 ? s.weekend : s.weekday);
  const day = time.getUTCDay();
  const [mode, a, b] = get(day),
    [y, x, z] = get((day + 6) % 7);
  return (
    mode === "all" ||
    (mode === "hours" && (a < b ? hm >= a && hm < b : hm >= a)) ||
    (y === "hours" && x > z && hm < z)
  );
}

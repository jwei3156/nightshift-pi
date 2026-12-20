import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import type { Task } from "../shared.ts";
process.env.NS_DATA = mkdtempSync(tmpdir() + "/ns-skills-");
const s = await import("../server/store.ts");
const lib = await import("../server/skills.ts");
const text = "---\nname: my-skill\ndescription: Test\n---\nDemo";
function pack(unsafe = false) {
  const cwd = mkdtempSync(tmpdir() + "/ns-zip-");
  mkdirSync(cwd + "/bundle/templates", { recursive: true });
  writeFileSync(cwd + "/bundle/SKILL.md", text);
  writeFileSync(cwd + "/bundle/templates/a.txt", "demo");
  if (unsafe) symlinkSync("templates/a.txt", cwd + "/bundle/link");
  execFileSync("zip", ["-qry", "test.zip", "bundle"], { cwd });
  return readFileSync(cwd + "/test.zip");
}
test("ZIP 资源校验、手动绑定、改名和隔离", async () => {
  await assert.rejects(lib.upload("invalid.zip", pack(true)));
  assert.throws(() => lib.edit(text.replace("my-skill", "../invalid")));
  const name = await lib.upload("test.zip", pack());
  assert.equal(lib.skills().length, 1);
  assert.throws(() => lib.edit(text));
  const t = { id: "test" } as Task;
  lib.bindSkills(t, "message", [name]);
  lib.bindSkills({ id: "other" } as Task, "empty", []);
  assert.equal(existsSync(s.dir({ id: "other" } as Task, "skills")), false);
  lib.edit(text.replace(name, "renamed"), name);
  lib.removeSkill("renamed");
  assert.equal(lib.skills().length, 0);
  assert.match(lib.expand(t, "message", [name], false), /Demo/);
  assert.equal(
    readFileSync(
      s.dir(t, "skills", "message", name, "templates", "a.txt"),
      "utf8",
    ),
    "demo",
  );
});

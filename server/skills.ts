import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { parse } from "yaml";
import { fromBufferPromise } from "yauzl";
import type { Skill, Task } from "../shared.ts";
import { base, dir, notify } from "./store.ts";

const root = join(base, "skills");
mkdirSync(root, { recursive: true, mode: 0o700 });
function checked(name: string) {
  if (
    typeof name !== "string" ||
    name.length > 64 ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)
  )
    throw Error("名称请使用小写字母、数字和单个连字符，最多 64 位");
  return join(root, name);
}
export function skillText(name: string) {
  return readFileSync(join(checked(name), "SKILL.md"), "utf8");
}
function metadata(text: string): Skill {
  if (typeof text !== "string" || text.length > 32000)
    throw Error("SKILL.md 最多 32000 字符");
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text.trim());
  if (!header || !text.trim().slice(header[0].length).trim())
    throw Error("请填写 YAML 头部和技能正文");
  const { name, description } =
    parse(header[1], { maxAliasCount: 0, uniqueKeys: true }) || {};
  checked(name);
  if (
    typeof description !== "string" ||
    !description.trim() ||
    description.length > 1024
  )
    throw Error("请填写 description（最多 1024 字符）");
  return { name, description };
}
let cache: Skill[] | undefined;
export function skills() {
  return (cache ??= readdirSync(root)
    .filter((n) => !n.startsWith("."))
    .map((n) => metadata(skillText(n))));
}
function changed() {
  cache = undefined;
  notify();
}
export function edit(text: string, previous?: string) {
  const { name } = metadata(text);
  const target = checked(name);
  if (previous !== name && existsSync(target)) throw Error("已有同名技能");
  if (previous) {
    skillText(previous);
    if (previous !== name) renameSync(checked(previous), target);
  } else mkdirSync(target);
  const temp = join(target, "." + randomUUID());
  writeFileSync(temp, text, { flag: "wx" });
  renameSync(temp, join(target, "SKILL.md"));
  changed();
  return name;
}
export function removeSkill(name: string) {
  rmSync(checked(name), { recursive: true });
  changed();
}
export async function upload(filename: string, buffer: Buffer) {
  if (/\.md$/i.test(filename)) return edit(buffer.toString("utf8"));
  if (!/\.zip$/i.test(filename)) throw Error("请上传 SKILL.md 或 ZIP");
  const tmp = mkdtempSync(join(root, ".upload-"));
  try {
    const zip = await fromBufferPromise(buffer, { strictFileNames: true });
    let total = 0,
      manifest = "";
    try {
      if (zip.entryCount > 300) throw Error("压缩包最多 300 项");
      for await (const entry of zip.eachEntry()) {
        const file = entry.fileName;
        const type = (entry.externalFileAttributes >>> 16) & 0xf000;
        if (
          entry.isEncrypted() ||
          ![0, 0x4000, 0x8000].includes(type) ||
          file.length > 280 ||
          /[\\:\0]/.test(file) ||
          file
            .replace(/\/$/, "")
            .split("/")
            .some((x) => !x || x === ".." || x === ".")
        )
          throw Error("压缩包包含不安全路径或特殊文件");
        if (
          file.endsWith("/") ||
          file.startsWith("__MACOSX/") ||
          file.split("/").some((x) => x.startsWith("."))
        )
          continue;
        total += entry.uncompressedSize;
        if (total > 16 * 1024 ** 2) throw Error("解压后最多 16 MB");
        const dest = join(tmp, file);
        mkdirSync(dirname(dest), { recursive: true });
        const chunks: Buffer[] = [];
        for await (const chunk of await zip.openReadStreamPromise(entry))
          chunks.push(chunk);
        writeFileSync(dest, Buffer.concat(chunks), {
          flag: "wx",
          mode: (entry.externalFileAttributes >>> 16) & 0o111 ? 0o700 : 0o600,
        });
        if (file.split("/").at(-1) === "SKILL.md") {
          if (manifest) throw Error("一次只能导入一个技能");
          manifest = dest;
        }
      }
    } finally {
      zip.close();
    }
    if (!manifest) throw Error("缺少 SKILL.md");
    const { name } = metadata(readFileSync(manifest, "utf8"));
    if (existsSync(checked(name))) throw Error("已有同名技能");
    renameSync(dirname(manifest), checked(name));
    changed();
    return name;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
// Freeze only the skills explicitly attached to this message. Edits to the
// library do not silently change an already queued or interrupted task.
export function bindSkills(t: Task, id: string, names: unknown) {
  if (
    !Array.isArray(names) ||
    names.length > 8 ||
    new Set(names).size !== names.length
  )
    throw Error("每条消息最多选择 8 个不同的技能");
  const selected = names.map((name) => ({ name, body: skillText(name) }));
  if (selected.reduce((n, s) => n + s.body.length, 0) > 64000)
    throw Error("技能正文合计超过 64000 字符");
  for (const { name } of selected)
    cpSync(checked(name), dir(t, "skills", id, name), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  return names as string[];
}
export function expand(t: Task, id: string, names: string[], native: boolean) {
  return names
    .map((name) => {
      const text = readFileSync(dir(t, "skills", id, name, "SKILL.md"), "utf8");
      return (
        "\n手动指定技能 " +
        name +
        (native ? "" : "，资源目录 /skills/" + id + "/" + name) +
        "\n" +
        text +
        "\n"
      );
    })
    .join("");
}

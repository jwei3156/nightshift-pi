// Provision a single admin before starting the private service. Never overwrite an existing account.
import { hash } from "@node-rs/argon2";
import { db } from "./store.ts";
import { text } from "node:stream/consumers";

if (process.stdin.isTTY || !process.env.NS_DATA) {
  throw Error("请通过标准输入传入密码，并指定 NS_DATA");
}
const value = (await text(process.stdin)).trimEnd();
if (value.length < 12 || value.length > 200)
  throw Error("密码长度应为 12 到 200 个字符");
const result = db
  .prepare("INSERT OR IGNORE INTO kv(key,value) VALUES ('password',?)")
  .run(JSON.stringify(await hash(value)));
if (!result.changes) throw Error("管理员已存在，未修改");
db.close();

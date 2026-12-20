import { request } from "node:https";
import { readFileSync } from "node:fs";
import type { ModelView } from "../shared.ts";

export const providers = ["GATEWAY", "DEEPSEEK"] as const;
export const textOnly = process.env.NS_EXECUTOR !== "docker";
export const piOptions = {
  api: "openai-completions",
  contextWindow: 128000,
  maxTokens: 16384,
} as const;
export function profile(
  provider: ModelView["provider"],
  env = process.env,
): ModelView {
  const val = (field: string) => env[provider + "_" + field]?.trim() || "";
  const id = val("MODEL");
  let endpoint = "";
  try {
    const u = new URL(val("URL"));
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    )
      endpoint = u.origin;
  } catch {}
  const keyConfigured = !!val("KEY");
  return {
    provider,
    id,
    endpoint,
    keyConfigured,
    configured: !!(id && endpoint && keyConfigured),
    tls: val("CERT") ? "客户端证书" : val("CA") ? "自定义 CA" : "系统信任",
    ...piOptions,
  };
}
export function upstreamOptions(provider: string) {
  const val = (field: string) => process.env[provider + "_" + field];
  const file = (field: string) =>
    val(field) ? readFileSync(val(field)!) : undefined;
  return {
    ca: file("CA"),
    cert: file("CERT"),
    key: file("PRIVATE_KEY"),
    headers: { Authorization: "Bearer " + val("KEY") },
  };
}
export type Catalogue = { ok: boolean; message: string; ids?: string[] };
export function catalogueIds(data: unknown): string[] {
  if (!Array.isArray(data)) throw Error("无效列表");
  return [
    ...new Set(
      data
        .map((row) => row?.id)
        .filter(
          (id): id is string =>
            typeof id === "string" &&
            /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,159}$/.test(id) &&
            !id.includes("::") &&
            !id.startsWith("sk-"),
        ),
    ),
  ].slice(0, 500);
}
// Explicit admin action. Only query the configured model catalogue, never forward task contents or raw upstream errors.
export async function checkProvider(
  provider: ModelView["provider"],
): Promise<Catalogue> {
  const view = profile(provider);
  if (!view.configured) return { ok: false, message: "配置不完整" };
  try {
    return await new Promise<Catalogue>((resolve) => {
      const req = request(
        process.env[provider + "_URL"]!.replace(/\/$/, "") + "/models",
        { ...upstreamOptions(provider), signal: AbortSignal.timeout(12000) },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            resolve({
              ok: false,
              message: "模型列表返回 HTTP " + res.statusCode,
            });
            return;
          }
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
            if (data.length > 1000000) req.destroy(new Error());
          });
          res.on("error", () =>
            resolve({ ok: false, message: "读取模型列表失败" }),
          );
          res.on("end", () => {
            try {
              const ids = catalogueIds(JSON.parse(data).data);
              const ok = ids.includes(view.id);
              resolve({
                ok,
                ids,
                message: ok ? "连接成功，已找到模型" : "列表中没有该模型",
              });
            } catch {
              resolve({ ok: false, message: "模型列表格式不兼容" });
            }
          });
        },
      );
      req.on("error", () =>
        resolve({ ok: false, message: "连接失败，请检查网络或证书" }),
      );
      req.end();
    });
  } catch {
    return { ok: false, message: "无法读取连接配置" };
  }
}

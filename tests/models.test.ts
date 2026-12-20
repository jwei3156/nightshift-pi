import { test } from "node:test";
import assert from "node:assert/strict";
import { profile } from "../server/models.ts";
test("模型展示只保留公开元数据", () => {
  const card = profile("GATEWAY", {
    GATEWAY_MODEL: "test-model",
    GATEWAY_KEY: "demo-sensitive",
    GATEWAY_URL: "https://example.org/demo-sensitive",
    GATEWAY_CA: "/demo-sensitive",
  });
  assert.equal(card.configured, true);
  assert.equal(card.endpoint, "https://example.org");
  assert.equal(card.tls, "自定义 CA");
  assert.equal(JSON.stringify(card).includes("demo-sensitive"), false);
});
test("含凭据的接口和不完整配置不启用", () => {
  const base = { DEEPSEEK_KEY: "test", DEEPSEEK_MODEL: "test" };
  for (const url of [
    "",
    "https://name:demo@example.org",
    "https://example.org?key=demo",
    "http://example.org",
  ]) {
    const card = profile("DEEPSEEK", { ...base, DEEPSEEK_URL: url });
    assert.equal(card.configured, false);
    assert.equal(card.endpoint, "");
  }
});

import { catalogueIds } from "../server/models.ts";
import { modelId, modelKey, providerOf } from "../shared.ts";
test("切换具体模型时保持提供方和旧任务 ID 可用", () => {
  const c = profile("GATEWAY", { GATEWAY_MODEL: "test-model" });
  assert.equal(modelId(c, "GATEWAY"), "test-model");
  const key = modelKey(c, "other/model");
  assert.equal(providerOf(key), c.provider);
  assert.equal(modelId(c, key), "other/model");
  assert.deepEqual(
    catalogueIds([
      { id: "other/model" },
      { id: "other/model" },
      { id: "a::b" },
      { id: "bad\nname" },
    ]),
    ["other/model"],
  );
});

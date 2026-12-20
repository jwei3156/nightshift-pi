import WebSocket from "ws";
import { TOTP, Secret } from "otpauth";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const containerUploads = process.argv.includes("--container-uploads");
const port = "4857",
  url = "http://127.0.0.1:" + port;
const testData = mkdtempSync(tmpdir() + "/ns-web-");
const server = spawn(process.execPath, ["--import", "tsx", "server/main.ts"], {
  stdio: "inherit",
  env: {
    ...process.env,
    PORT: port,
    NS_ORIGIN: "",
    NS_DATA: testData,
    NS_EXECUTOR: containerUploads ? "docker" : "text",
    GATEWAY_MODEL: "test-model",
    GATEWAY_URL: "https://example.org/private-placeholder",
    GATEWAY_KEY: "private-placeholder",
    GATEWAY_CA: "/tmp/private-placeholder",
    DEEPSEEK_URL: "https://example.org",
    DEEPSEEK_CA: "/tmp/private-placeholder",
    DEEPSEEK_KEY: "private-placeholder",
    DEEPSEEK_MODEL: "example-fast",
  },
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (let i = 0; i < 40; i++) {
    if (await fetch(url + "/api/auth").catch(() => false)) break;
    await sleep(200);
  }
  const unauthorized = await new Promise((resolve, reject) => {
    const ws = new WebSocket(url.replace("http", "ws") + "/ws", {
      origin: url,
    });
    ws.on("unexpected-response", (_, r) => {
      resolve(r.statusCode);
      r.resume();
    });
    ws.on("open", () => {
      ws.close();
      reject(Error("unexpected connection"));
    });
    ws.on("error", reject);
  });
  assert.equal(unauthorized, 401);
  const page = await browser.newPage({
    viewport: { width: 1200, height: 780 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) console.log("http", r.status(), r.url());
  });
  page.setDefaultTimeout(13000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const snap = async (key) =>
    page.screenshot({ path: tmpdir() + "/ns-" + key + ".png" });
  assert.equal((await fetch(url + "/api/state")).status, 401);
  assert.equal(
    (await fetch(url + "/api/tasks/abc/file?path=test")).status,
    401,
  );
  await page.goto(url);
  await button("创建并进入工作台").waitFor();
  await sleep(500);
  await snap("login");
  const pass = randomUUID();
  await page.locator("[name=pass]").fill(pass);
  await page.locator("[name=again]").fill(pass);
  await button("创建并进入工作台").click();
  await button("设置").waitFor();
  await sleep(450);
  await snap("main");
  if (containerUploads) {
    // Test provider uploads without running an external model from a browser test.
    await button("设置").click();
    await page.getByLabel("自动调度").uncheck();
    await button("保存设置").click();
    await page.getByText("调度已关闭").waitFor();
    for (const provider of ["GATEWAY", "DEEPSEEK"]) {
      await page.getByLabel("模型", { exact: true }).selectOption(provider);
      const [picker] = await Promise.all([
        page.waitForEvent("filechooser"),
        button("上传附件").click(),
      ]);
      await picker.setFiles({
        name: "sample.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("item,value\na,123"),
      });
      await page.getByLabel("任务描述").fill("附件测试 " + provider);
      await button("发送").click();
      await page
        .locator("header strong")
        .filter({ hasText: provider })
        .waitFor();
      await page.locator(".file").filter({ hasText: "sample.csv" }).waitFor();
      const state = await page.request
        .get(url + "/api/state")
        .then((r) => r.json());
      const task = state.tasks.find((t) => t.model === provider);
      assert.equal(task.status, "queued");
      const file = await page.request.get(
        url + "/api/tasks/" + task.id + "/file?path=input%2Fsample.csv",
      );
      assert.equal(await file.text(), "item,value\na,123");
      await button("归档").click();
      await page.locator("header").getByText("已归档").waitFor();
      assert.equal(await page.locator(".composer").count(), 0);
      const denied = await page.request.post(url + "/api/action", {
        headers: { origin: url },
        data: { id: task.id, action: "resume", how: "now" },
      });
      assert.equal(denied.status(), 400);
      await button("取消归档").click();
      await page.locator("header").getByText("已暂停").waitFor();
      await button("新建任务").click();
    }
    console.log("Both provider upload flows passed");
  } else {
    const locked = button("附件不可用，查看原因");
    await locked.click();
    await page
      .locator("#upload-hint")
      .filter({ hasText: "粘贴到输入框" })
      .waitFor();
    assert.equal(await page.locator("[type=file]").isDisabled(), true);
    const dt = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(["example"], "drop.txt", { type: "text/plain" }));
      return data;
    });
    const drop = () =>
      page.locator(".composer").dispatchEvent("drop", { dataTransfer: dt });
    await drop();
    assert.equal(await page.locator(".chips button").count(), 0);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.locator(".scrim").click({ position: { x: 340, y: 30 } });
    await snap("upload-locked");
    await page.getByLabel("模型", { exact: true }).selectOption("本地演示");
    await drop();
    await button("drop.txt").waitFor();
    await snap("upload-enabled");
    await page.getByLabel("任务描述").fill("测试附件");
    await page.getByLabel("模型", { exact: true }).selectOption("DEEPSEEK");
    assert.ok(await button("发送").isDisabled());
    await button("drop.txt").click();
    assert.ok(await button("发送").isEnabled());
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const a = await locked.boundingBox(),
        b = await button("发送").boundingBox();
      assert.ok(Math.abs(a.y - b.y) < 5);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
    await dt.dispose();
    await page.setViewportSize({ width: 1200, height: 780 });
    await button("侧边栏").click();
  }
  const seed = new DatabaseSync(testData + "/nightshift.sqlite");
  seed.prepare("insert into kv values (?,?)").run(
    "catalogue:DEEPSEEK",
    JSON.stringify({
      endpoint: "https://example.org",
      ids: ["example-fast", "example-pro"],
    }),
  );
  seed.close();
  await page.reload();
  await button("模型配置").click();
  const gateway = page.getByLabel("自部署模型 · 模型 ID");
  await gateway.waitFor();
  assert.equal(await gateway.inputValue(), "test-model");
  await page.getByRole("radio", { name: "DeepSeek 官方" }).check();
  await page.getByLabel("DeepSeek 官方 · 模型 ID").selectOption("example-pro");
  await button("保存默认模型").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  assert.equal(
    await page.getByLabel("模型", { exact: true }).inputValue(),
    "DEEPSEEK::example-pro",
  );
  await button("模型配置").click();
  assert.ok(
    await page.getByRole("radio", { name: "DeepSeek 官方" }).isChecked(),
  );
  assert.equal(
    await page.getByLabel("DeepSeek 官方 · 模型 ID").inputValue(),
    "example-pro",
  );
  await page.getByRole("radio", { name: "自部署模型" }).check();
  await button("取消").click();
  assert.equal(
    await page.getByLabel("模型", { exact: true }).inputValue(),
    "DEEPSEEK::example-pro",
  );
  await button("模型配置").click();
  await gateway.waitFor();
  const publicState = await page.request
    .get(url + "/api/state")
    .then((r) => r.text());
  assert.ok(!publicState.includes("private-placeholder"));
  await snap("models");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page
      .locator(".modal")
      .evaluate((el) => el.scrollWidth === el.clientWidth),
    true,
  );
  await page.setViewportSize({ width: 1200, height: 780 });
  await button("关闭").click();
  await button("设置").click();
  await page.getByText("查看模型配置").click();
  await gateway.waitFor();
  await page.getByText("查看模型配置").click();
  await page.getByLabel("自动调度").uncheck();
  await button("保存设置").click();
  await page.getByText("调度已关闭").waitFor();
  const submit = async (name, now = false) => {
    await page.getByLabel("模型", { exact: true }).selectOption("本地演示");
    await page.getByLabel("任务描述").fill(name);
    if (now) await page.getByLabel("执行方式").selectOption("now");
    await button("发送").click();
    if (!now)
      await page.locator("header strong").filter({ hasText: name }).waitFor();
  };
  await page.getByLabel("模型", { exact: true }).selectOption("本地演示");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    button("上传附件").click(),
  ]);
  await chooser.setFiles({
    name: "工作清单.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("测试附件"),
  });
  await submit("整理工作清单");
  await button("新建任务").click();
  await submit("汇总项目周报");
  await button("汇总项目周报").dragTo(button("整理工作清单"));
  await sleep(500);
  assert.equal(
    (
      await page.request.get(url + "/api/state").then((r) => r.json())
    ).tasks.find((t) => t.status === "queued").title,
    "汇总项目周报",
  );
  await button("整理工作清单").click();
  await button("立即执行").click();
  await page.getByText("已完成", { exact: true }).first().waitFor();
  await page
    .locator(".metrics")
    .getByText(/用量未上报/)
    .waitFor();
  assert.doesNotMatch(await page.locator(".metrics").innerText(), /\b0 tokens/);
  await snap("detail");
  const [r] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(".file").last().click(),
  ]);
  if (!r) throw Error("没有下载");
  assert.equal(r.suggestedFilename(), "运行记录.md");
  await submit("继续处理", true);
  await page.locator(".file").nth(2).waitFor();
  await page.locator("header").getByText("已完成").waitFor();
  const menuButton = (name) =>
    page.getByRole("menu").getByRole("button", { name, exact: true });
  const right = async (name) => button(name).click({ button: "right" });
  await right("整理工作清单");
  await menuButton("置顶会话").click();
  await button("整理工作清单").locator(".pin-mark").waitFor();
  assert.equal(await page.locator("nav .unread").count(), 0);
  await button("最近会话").click();
  await button("整理工作清单").waitFor({ state: "hidden" });
  await button("最近会话").click();
  if (!containerUploads) {
    const field = page.getByLabel("任务描述");
    await button("新建任务").click();
    await button("技能库").click();
    await button("新建技能").click();
    await page
      .getByLabel("SKILL.md")
      .fill(
        "---\nname: check-files\ndescription: 检查文件\n---\n对照上传的文件。",
      );
    await button("保存技能").click();
    await page.getByText("检查文件", { exact: true }).waitFor();
    await button("关闭").click();
    await field.fill("/skill:check-files");
    await field.press("Enter");
    await page.locator(".chips").getByText("check-files").waitFor();
    await page.getByLabel("模型", { exact: true }).selectOption("本地演示");
    await page.getByLabel("执行方式").selectOption("now");
    await field.fill("测试插话。并检查报告");
    await field.press("Enter");
    await button("停止生成").waitFor();
    await field.fill("先检查输入");
    await field.press("Enter");
    await field.fill("最后再复核一次");
    await field.press("Alt+Enter");
    await page.locator(".pending").getByText("最后再复核一次").waitFor();
    await page.emulateMedia({ colorScheme: "dark" });
    await sleep(260);
    await snap("live");
    await page.locator("header").getByText("已完成").waitFor();
    await page.locator(".entry.user").getByText("最后再复核一次").waitFor();
    assert.equal(await page.locator(".entry.user").count(), 3);
    assert.equal(await page.locator(".entry.skills").count(), 1);
    assert.equal(await page.locator(".operation").count(), 3);
    assert.equal(await page.locator(".operation .error").count(), 0);
    await field.fill("尚未发送的草稿");
    await page.reload();
    await field.waitFor();
    assert.equal(await field.inputValue(), "尚未发送的草稿");

    await right("测试插话");
    await button("重命名").click();
    await page.getByLabel("任务名称").fill("测试会话");
    await page.getByLabel("任务名称").press("Enter");
    await button("测试会话").waitFor();
    await page
      .locator(".entry.user")
      .getByText("测试插话。并检查报告")
      .waitFor();
    await right("测试会话");
    await snap("context");
    await menuButton("归档").click();
    await page.locator("header").getByText("已归档").waitFor();
    assert.equal(await field.count(), 0);
    const taskId = await page.evaluate(() => sessionStorage.currentTask);
    const blocked = await page.request.post(url + "/api/tasks", {
      headers: { origin: url },
      multipart: {
        parent: taskId,
        message: "归档不可发送",
        model: "本地演示",
        how: "now",
      },
    });
    assert.equal(blocked.status(), 400);
    assert.match((await blocked.json()).error, /归档/);
    await button("已归档").click();
    await button("测试会话").waitFor();
    await snap("archive");
    await right("测试会话");
    await menuButton("取消归档").click();
    await page.locator("header").getByText("已完成").waitFor();
    await button("测试会话").click();
    await page.locator(".entry.user").first().waitFor();
    assert.equal(await field.inputValue(), "尚未发送的草稿");
    const data = await page.request
      .get(url + "/api/state")
      .then((res) => res.json());
    const tid = data.tasks.find((t) => t.title === "测试会话").id;
    const fixtures = new DatabaseSync(testData + "/nightshift.sqlite");
    const insert = fixtures.prepare(
      "insert into events(task,run,type,text,at) values(?,1,?,?,?)",
    );
    for (let i = 0; i < 6; i++) {
      insert.run(tid, "tool", 'bash {"command":"pytest -q"}', Date.now());
      insert.run(tid, "result", "All passed", Date.now());
    }
    insert.run(
      tid,
      "assistant",
      "## 稽核结果\n\n| 文件 | 状态 |\n|---|---|\n| report.csv | 通过 |\n\n```js\nconst valid = true;\n```\n<script>alert(1)</script>",
      Date.now(),
    );
    fixtures.close();
    await page.reload();
    await page.locator(".markdown table").waitFor();
    await page.locator(".hljs-keyword").first().waitFor();
    assert.equal(await page.locator(".markdown script").count(), 0);
    await button("展开 6 项操作").click();
    await page.locator(".operation summary").last().click();
    await page
      .locator(".operation pre")
      .last()
      .filter({ hasText: "All passed" })
      .waitFor();
    await page.locator(".markdown table").scrollIntoViewIfNeeded();
    await sleep(200);
    await snap("markdown");
    await right("测试会话");
    await menuButton("归档").click();
    await page.locator("header").getByText("已归档").waitFor();
    await button("已归档").click();
    await right("测试会话");
    page.once("dialog", (d) => d.accept());
    await button("彻底删除").click();
    await button("测试会话").waitFor({ state: "detached" });
    assert.equal(
      (await page.request.get(url + "/api/tasks/" + tid)).status(),
      400,
    );
    const check = new DatabaseSync(testData + "/nightshift.sqlite");
    assert.equal(
      check.prepare("select count(*) as n from events where task=?").get(tid).n,
      0,
    );
    assert.equal(
      check
        .prepare("select count(*) as n from kv where key like ?")
        .get("task:" + tid + ":%").n,
      0,
    );
    check.close();
    await button("整理工作清单").click();
    await button("新建任务").click();
    await submit("演示提问", true);
    await button("停止生成").waitFor();
    await button("整理工作清单").click();
    const unread = button("演示提问").locator(".unread");
    await unread.waitFor();
    await snap("unread");
    const tab = await browser.newPage({
      storageState: await page.context().storageState(),
    });
    await tab.goto(url);
    await tab.getByRole("button", { name: "演示提问", exact: true }).click();
    await unread.waitFor({ state: "hidden" });
    await tab.close();
    await page.reload();
    await button("演示提问").waitFor();
    assert.equal(await unread.count(), 0);
    console.log("V2.1 archive, pin, unread and cross-tab sync passed");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".scrim").click({ position: { x: 345, y: 40 } });
  await snap("mobile");
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await button("侧边栏").click();
  await button("设置").click();
  await button("退出登录").click();
  await button("登录").waitFor();
  await page.locator("[name=pass]").fill(pass);
  await button("登录").click();
  await button("侧边栏").click();
  await button("设置").click();
  const secret = new Secret({ size: 20 }).base32;
  // Inject a test-only OTP enrollment into the isolated database, then sign in again.
  const db = new DatabaseSync(testData + "/nightshift.sqlite");
  db.prepare("insert or replace into kv values (?,?)").run(
    "otp",
    JSON.stringify(secret),
  );
  db.close();
  await button("退出登录").click();
  await page.locator("[name=pass]").fill(pass);
  await page.locator("[name=code]").fill(new TOTP({ secret }).generate());
  await button("登录").click();
  await page.locator("header strong").waitFor();
  assert.deepEqual(errors, []);
  console.log("Chrome flow passed");
} catch (e) {
  const page = browser.contexts()[0]?.pages()[0];
  if (page) await page.screenshot({ path: tmpdir() + "/ns-fail.png" });
  throw e;
} finally {
  await browser.close();
  server.kill();
}

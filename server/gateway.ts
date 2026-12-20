import { createServer, type ServerResponse } from "node:http";
import { request } from "node:https";
import { textOnly, upstreamOptions } from "./models.ts";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

// Exercise Pi's real streaming and extension paths with deterministic local responses.
async function demo(body: any, res: ServerResponse, turn: number) {
  const msgs = body.messages,
    last = msgs.at(-1),
    asked = last.role === "tool";
  const send = (delta: object, finish_reason: string | null = null) =>
    res.write(
      "data: " +
        JSON.stringify({
          id: "local",
          object: "chat.completion.chunk",
          created: Math.floor(Date.now() / 1000),
          model: body.model,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        "\n\n",
    );
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  send({ role: "assistant" });
  const question = /演示提问/.test(JSON.stringify(last.content));
  if (!asked) {
    await sleep(450);
    const fn = question ? "ask_user" : "deliver_file";
    send({
      tool_calls: [
        {
          index: 0,
          id: "call_" + randomUUID().slice(0, 8),
          type: "function",
          function: {
            name: fn,
            arguments: JSON.stringify(
              question
                ? { question: "你希望结果采用什么格式？" }
                : {
                    source: "demo",
                    filename:
                      turn === 1 ? "运行记录.md" : "运行记录-" + turn + ".md",
                  },
            ),
          },
        },
      ],
    });
    send({}, "tool_calls");
  } else {
    for (const content of [
      "已通过 Pi RPC 完成本地演示。",
      "这是模拟模型的回复，",
      "没有调用外部模型或处理真实数据。",
    ]) {
      await sleep(460);
      send({ content });
    }
    send({}, "stop");
  }
  res.end("data: [DONE]\n\n");
}
export async function gateway(
  key: string,
  model: string,
  allowed: () => boolean,
) {
  const simulated = key === "本地演示",
    local = simulated || textOnly,
    token = randomUUID();
  let demoTurn = 0;
  const server = createServer(async (req, res) => {
    const fail = (status: number) => {
      if (!res.headersSent) res.writeHead(status);
      res.end();
    };
    if (
      req.method !== "POST" ||
      req.url !== "/v1/chat/completions" ||
      req.headers.authorization !== "Bearer " + token
    )
      return fail(403);
    try {
      const chunks: Buffer[] = [];
      let n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        if (n > 32000000) return fail(413);
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks),
        body = JSON.parse(data.toString());
      if (!allowed()) return fail(409);
      if (simulated) return await demo(body, res, ++demoTurn);
      const env = (s: string) => process.env[key + "_" + s];
      if (body.model !== model) return fail(400);
      const options = upstreamOptions(key);
      const upstream = request(
        env("URL")!.replace(/\/$/, "") + "/chat/completions",
        {
          method: "POST",
          ...options,
          headers: {
            ...options.headers,
            "content-type": "application/json",
          },
          timeout: 180000,
        },
        (r) => {
          res.writeHead(r.statusCode || 502, {
            "content-type": r.headers["content-type"] || "text/event-stream",
          });
          r.pipe(res);
        },
      );
      upstream
        .on("timeout", () => upstream.destroy())
        .on("error", () => fail(502));
      res.on("close", () => upstream.destroy());
      upstream.end(data);
    } catch {
      fail(502);
    }
  });
  await new Promise<void>((ok, no) =>
    server
      .once("error", no)
      .listen(
        0,
        local ? "127.0.0.1" : process.env.NS_BRIDGE || "127.0.0.1",
        ok,
      ),
  );
  const addr = server.address() as { port: number };
  return {
    baseUrl:
      "http://" +
      (local ? "127.0.0.1" : "host.docker.internal") +
      ":" +
      addr.port +
      "/v1",
    apiKey: token,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}

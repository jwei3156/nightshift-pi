import fs from "node:fs";
import path from "node:path";
export default function register(pi) {
  const tool = (name, description, fields, run) =>
    pi.registerTool({
      name,
      label: name,
      description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          fields.map((k) => [k, { type: "string" }]),
        ),
        required: fields,
      },
      async execute(id, args) {
        const value = run(args);
        return { content: [{ type: "text", text: value }], details: { value } };
      },
    });
  tool(
    "ask_user",
    "仅在必须等待用户时提问，之后结束当前轮",
    ["question"],
    (a) => a.question,
  );
  tool(
    "save_progress",
    "记录已完成、下一步与数据断点",
    ["summary"],
    (a) => a.summary,
  );
  tool(
    "deliver_file",
    "从当前工作目录复制成果文件到本轮交付目录",
    ["source", "filename"],
    (a) => {
      const name = path.basename(a.filename);
      if (!name || name.startsWith(".")) throw Error("文件名无效");
      const dest = path.join(process.env.NS_OUTPUT, name);
      if (process.env.NS_DEMO === "1")
        fs.writeFileSync(
          dest,
          "# nightshift 本地演示\n\nPi RPC 和文件交付已连通。未执行真实业务测试或数据处理。\n",
          { flag: "wx" },
        );
      else {
        const src = fs.realpathSync(a.source);
        if (
          !src.startsWith(process.cwd() + path.sep) ||
          !fs.statSync(src).isFile()
        )
          throw Error("请选择工作目录内的普通文件");
        fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
      }
      return name;
    },
  );
}

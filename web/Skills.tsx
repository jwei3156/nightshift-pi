import { useState, useEffect, useRef } from "react";
import { Check, FileUp, Plus, Trash2, Pencil, Blocks } from "lucide-react";
import type { Skill } from "../shared";
import { api, warn, Overlay } from "./ui";
export function Instructions() {
  const [text, set] = useState<string>();
  useEffect(() => {
    api("instructions")
      .then((r) => set(r.text))
      .catch(warn);
  }, []);
  return (
    <section>
      <details className="config-details">
        <summary>个人指令 · AGENTS.md</summary>
        <small>每轮启动时会发送给当前模型。请勿填入密钥。</small>
        <textarea
          className="editor"
          placeholder="例如，默认用中文回答，先列出测试结论。"
          aria-label="个人指令"
          value={text ?? ""}
          disabled={text === undefined}
          maxLength={16000}
          onChange={(e) => set(e.target.value)}
        />
        <button
          disabled={text === undefined}
          onClick={() =>
            api("instructions", { text })
              .then(() => warn("个人指令已保存"))
              .catch(warn)
          }
        >
          保存个人指令
        </button>
      </details>
    </section>
  );
}
const example =
  "---\nname: my-skill\ndescription: 简要说明用途\n---\n\n在这里写下执行步骤。";
export function SkillPanel({
  list,
  chosen,
  toggle,
  close,
}: {
  list: Skill[];
  chosen?: string[];
  toggle: (name: string) => void;
  close: () => void;
}) {
  const [edit, show] = useState<{ previous?: string; text: string }>(),
    [query, search] = useState(""),
    [busy, wait] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  async function save(data: FormData | object) {
    wait(true);
    try {
      const result = await api("skills", data);
      show(undefined);
      search("");
      warn(result.name ? "已保存 " + result.name : "技能已删除");
    } catch (e) {
      warn(e);
    } finally {
      wait(false);
    }
  }
  const matches = list.filter((s) =>
    (s.name + " " + s.description).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Overlay
      title={
        edit
          ? edit.previous
            ? "编辑技能"
            : "新建技能"
          : chosen
            ? "选择技能"
            : "技能库"
      }
      close={close}
    >
      {edit ? (
        <>
          <small>
            修改 name 可重命名。使用小写字母、数字和连字符，原有资源会保留。
          </small>
          <textarea
            className="editor"
            aria-label="SKILL.md"
            value={edit.text}
            maxLength={32000}
            onChange={(e) => show({ ...edit, text: e.target.value })}
          />
          <div className="line">
            <button onClick={() => show(undefined)}>取消</button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => save(edit)}
            >
              保存技能
            </button>
          </div>
        </>
      ) : (
        <>
          <small>
            只使用你手动选中的技能。ZIP 可包含脚本、模板和一个
            SKILL.md，请仅导入可信内容。
          </small>
          <input
            aria-label="搜索技能"
            placeholder="搜索名称或说明"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="skill-list">
            {matches.map((s) => (
              <div className="skill-row" key={s.name}>
                <button
                  disabled={!chosen}
                  aria-pressed={chosen?.includes(s.name)}
                  onClick={() => toggle(s.name)}
                >
                  {chosen?.includes(s.name) ? <Check /> : <Blocks />}
                  <span>
                    {s.name}
                    <small>{s.description}</small>
                  </span>
                </button>
                <button
                  title="编辑技能"
                  onClick={() =>
                    api("skills/" + s.name)
                      .then((r) => show({ previous: s.name, text: r.text }))
                      .catch(warn)
                  }
                >
                  <Pencil />
                </button>
                <button
                  title="删除技能"
                  disabled={busy}
                  onClick={() =>
                    confirm(
                      "从技能库删除 " +
                        s.name +
                        " 和附带资源？已提交的任务会保留副本。",
                    ) && save({ remove: s.name })
                  }
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {!matches.length && (
              <p>{query ? "没有匹配的技能" : "技能库为空"}</p>
            )}
          </div>
          <input
            hidden
            ref={file}
            type="file"
            accept=".zip,.md"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const form = new FormData();
              form.append("file", f);
              e.target.value = "";
              save(form);
            }}
          />
          <div className="line">
            <button onClick={() => show({ text: example })}>
              <Plus />
              新建技能
            </button>
            <button disabled={busy} onClick={() => file.current?.click()}>
              <FileUp />
              导入 MD / ZIP
            </button>
            {chosen && (
              <button className="primary" onClick={close}>
                完成
              </button>
            )}
          </div>
        </>
      )}
    </Overlay>
  );
}

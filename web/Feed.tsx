import React, {
  useLayoutEffect,
  useEffect,
  useState,
  useRef,
  memo,
  lazy,
  Suspense,
  useMemo,
} from "react";
import {
  ArrowDown,
  Check,
  ChevronRight,
  Copy,
  LoaderCircle,
  X,
  Minus,
  Blocks,
} from "lucide-react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import type { Task, Detail, Entry, ToolCall, Finish } from "../shared";
import { Files, warn } from "./ui";

const Highlight = lazy(() => import("./Highlight"));
function CopyText({ text }: { text: string }) {
  const [done, set] = useState(false);
  return (
    <button
      className="copy"
      title={done ? "已复制" : "复制"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set(true);
          setTimeout(() => set(false), 1500);
        } catch {
          warn("复制失败，请手动选择文本");
        }
      }}
    >
      {done ? <Check /> : <Copy />}
    </button>
  );
}
const Reply = memo(function Reply({
  text,
  stream = false,
}: {
  text: string;
  stream?: boolean;
}) {
  return (
    <div className="markdown">
      <Markdown
        remarkPlugins={[gfm]}
        skipHtml
        components={{
          a: ({ href, children }) =>
            /^https?:\/\//i.test(href || "") ? (
              <a target="_blank" href={href} rel="noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ alt }) => <span>{alt}</span>,
          table: ({ children }) => (
            <div className="tablebox">
              <table>{children}</table>
            </div>
          ),
          pre: ({ children }) => {
            if (
              !React.isValidElement<{ className?: string; children?: string }>(
                children,
              )
            )
              return <pre>{children}</pre>;
            const lang =
              children.props.className?.replace("language-", "") || "";
            const text = String(children.props.children || "").replace(
              /\n$/,
              "",
            );
            return (
              <div className="codebox">
                <div className="line">
                  {lang || "text"}
                  <CopyText text={text} />
                </div>
                <pre>
                  <code>
                    {lang && text.length < 40000 && !stream ? (
                      <Suspense fallback={text}>
                        <Highlight text={text} lang={lang} />
                      </Suspense>
                    ) : (
                      text
                    )}
                  </code>
                </pre>
              </div>
            );
          },
        }}
      >
        {text}
      </Markdown>
      {!stream && <CopyText text={text} />}
    </div>
  );
});
type Step = { entry: Entry; call: ToolCall; finish?: Finish; end?: number };
type Row = { entry: Entry; steps?: Step[] };
function parse(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
export function timeline(events: Entry[]) {
  const rows: Row[] = [],
    byId = new Map<string, Step>(),
    old: Step[] = [];
  for (const entry of events) {
    const { run, type, text } = entry;
    if (type === "call" || type === "tool") {
      const call: ToolCall =
        type === "call"
          ? parse(text)
          : {
              id: String(entry.seq),
              name: text.split(" ")[0],
              args: text.slice(text.indexOf(" ") + 1),
            };
      const step = { entry, call };
      if (type === "tool") old.push(step);
      else byId.set(run + ":" + call.id, step);
      const last = rows.at(-1);
      if (last?.steps && last.entry.run === run) last.steps.push(step);
      else rows.push({ entry, steps: [step] });
      continue;
    }
    if (type === "finish") {
      const finish: Finish = parse(text),
        step = byId.get(run + ":" + finish.id);
      if (step) {
        step.finish = finish;
        step.end = entry.at;
      }
      continue;
    }
    if (["error", "result", "question", "progress"].includes(type)) {
      const i = old.findIndex((x) => x.entry.run === run);
      if (i >= 0) {
        const [step] = old.splice(i, 1);
        step.finish = {
          id: step.call.id,
          failed: type === "error",
          output: text,
        };
        step.end = entry.at;
        if (type === "result" || type === "error") continue;
      }
    }
    rows.push({ entry });
  }
  return rows;
}
function describe(call: ToolCall) {
  const a = parse(call.args),
    file = a?.path || a?.file_path || a?.filename || "";
  const labels: Record<string, string> = {
    bash: "运行",
    read: "读取",
    edit: "编辑",
    write: "写入",
    find: "查找",
    grep: "搜索",
    ls: "浏览",
    save_progress: "保存进度",
    ask_user: "请求确认",
    deliver_file: "交付",
  };
  return (
    (labels[call.name] || call.name) +
    " " +
    String(a?.command || a?.pattern || file || "")
      .replace(/\s+/g, " ")
      .slice(0, 120)
  );
}
function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s >= 60 ? Math.floor(s / 60) + " 分 " + (s % 60) + " 秒" : s + " 秒";
}
function Timer({ since }: { since: number }) {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{duration(now - since)}</>;
}
export function Metrics({
  d,
  contextWindow,
}: {
  d: Detail;
  contextWindow?: number;
}) {
  const a = d.activity,
    u = d.usage;
  // Pi reports context occupancy independently of provider billing statistics.
  const context =
    u?.percent == null
      ? ""
      : "上下文 " +
        (contextWindow && u.percent > 0
          ? "约 " +
            Math.round((contextWindow * u.percent) / 100).toLocaleString() +
            " tokens · "
          : "") +
        Number(u.percent.toFixed(1)) +
        "%";
  const reported = u && u.total > 0;

  return (
    <div className="metrics">
      {a ? (
        <>
          <LoaderCircle className="spin" />
          {a.phase} · <Timer since={a.since} />
        </>
      ) : d.elapsed ? (
        "本轮用时 " + duration(d.elapsed)
      ) : null}
      {u && (
        <span
          title={
            reported
              ? "输入 " + u.input + " · 输出 " + u.output
              : "模型未上报用量。上下文占用是 Pi 的估算值，无法据此计算累计消耗。"
          }
        >
          {reported
            ? "已上报 " + u.total.toLocaleString() + " tokens"
            : "用量未上报"}
          {context && " · " + context}
        </span>
      )}
    </div>
  );
}
function Operation({
  step,
  active,
  partial,
}: {
  step: Step;
  active: boolean;
  partial?: string;
}) {
  const { call, entry, finish, end } = step;
  const live = active && !finish;
  const a = parse(call.args);
  const summary = describe(call);
  return (
    <div className="operation">
      <details>
        <summary className={finish?.failed ? "error" : ""}>
          {live ? (
            <LoaderCircle className="spin" />
          ) : finish?.failed ? (
            <X />
          ) : finish ? (
            <Check />
          ) : (
            <Minus />
          )}
          <span title={summary}>{summary}</span>
          <ChevronRight className="chev" />
          <time>
            {live ? (
              <Timer since={entry.at} />
            ) : end ? (
              end - entry.at < 1000 ? (
                "<1 秒"
              ) : (
                duration(end - entry.at)
              )
            ) : (
              "已中断"
            )}
          </time>
        </summary>
        <pre>
          {String(a?.command || call.args)}
          {(finish?.output || partial) && "\n\n" + (finish?.output || partial)}
        </pre>
      </details>
      {live && partial && (
        <pre className="tail">
          {partial.trimEnd().split("\n").slice(-3).join("\n")}
        </pre>
      )}
    </div>
  );
}
function Operations({ steps, d, t }: { steps: Step[]; d: Detail; t: Task }) {
  const [all, set] = useState(false);
  const n = steps.length;
  const folded = n >= 4 && !all;
  const visible = folded
    ? steps.filter((s, i) => i === n - 1 || !s.finish || s.finish.failed)
    : steps;
  return (
    <div className="ops">
      {n >= 4 && (
        <button onClick={() => set(!all)} aria-expanded={all}>
          <ChevronRight className={all ? "down" : ""} />
          {all ? "收起" : "展开"} {n} 项操作
        </button>
      )}
      {visible.map((s) => (
        <Operation
          key={s.entry.seq}
          step={s}
          active={!!d.activity && s.entry.run === t.run}
          partial={d.activity?.partial[s.call.id]}
        />
      ))}
    </div>
  );
}
export function Feed({ d, t }: { d: Detail; t: Task }) {
  const view = useRef<HTMLDivElement>(null),
    column = useRef<HTMLDivElement>(null),
    stick = useRef(true);
  const [back, button] = useState(false);
  const rows = useMemo(() => timeline(d.events), [d.events]);
  useLayoutEffect(() => {
    const el = view.current!;
    const resize = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    resize.observe(column.current!);
    resize.observe(el);
    el.scrollTop = el.scrollHeight;
    return () => resize.disconnect();
  }, []);
  return (
    <div className="feedwrap">
      <div
        className="feed"
        ref={view}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70;
          button(!stick.current);
        }}
      >
        <div className="column" ref={column}>
          <Files
            id={t.id}
            files={d.files.filter((f) => f.path.startsWith("input"))}
          />
          {rows.map(({ steps, entry: e }) =>
            steps ? (
              <Operations key={e.seq} steps={steps} t={t} d={d} />
            ) : e.type === "assistant" ? (
              <Reply key={e.seq} text={e.text} />
            ) : (
              <div key={e.seq} className={"entry " + e.type}>
                {e.type === "skills" && <Blocks />}
                {e.text}
                {e.type === "info" && (
                  <time>
                    {new Date(e.at).toLocaleTimeString("zh-CN", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                )}
              </div>
            ),
          )}
          {d.activity?.stream && <Reply stream text={d.activity.stream} />}
          <Files
            id={t.id}
            files={d.files.filter((f) => f.path.startsWith("output")).reverse()}
          />
        </div>
      </div>
      {back && (
        <button
          className="bottom"
          title="回到底部"
          onClick={() => {
            stick.current = true;
            view.current!.scrollTop = view.current!.scrollHeight;
          }}
        >
          <ArrowDown />
        </button>
      )}
    </div>
  );
}

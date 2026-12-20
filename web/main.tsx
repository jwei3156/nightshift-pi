import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Archive,
  ArchiveRestore,
  ArrowUp,
  Cpu,
  Cable,
  ChevronRight,
  Clock3,
  Blocks,
  Square,
  SquarePen,
  FolderOpen,
  LockKeyhole,
  LogOut,
  Moon,
  FileUp,
  Pause,
  Play,
  Plus,
  Settings2,
  ShieldCheck,
  X,
  PanelLeft,
  Sun,
  Monitor,
  ArrowUpToLine,
} from "lucide-react";
import { Overlay, Files, useUI, api, warn } from "./ui";
import { TaskList } from "./Tasks";
import { Feed, Metrics } from "./Feed";
import { SkillPanel, Instructions } from "./Skills";
import { motion } from "motion/react";

import {
  statuses,
  providerOf,
  modelId,
  modelKey,
  type State,
  type Detail,
  type Schedule,
} from "../shared";
import "./style.css";

const brand = (
  <div className="brand">
    <span className="logo">
      <Moon fill="white" size={18} />
    </span>
    nightshift
  </div>
);
const icon = (status: string) => <i className={"dot " + status} />;
const label = (k: string) =>
  (({ GATEWAY: "自部署模型", DEEPSEEK: "DeepSeek 官方" }) as any)[
    providerOf(k)
  ] || k;
function modelLabel(state: State, key: string) {
  const c = state.modelConfigs.find((c) => c.provider === providerOf(key));
  return c ? label(key) + " · " + modelId(c, key) : key;
}
function Login({ setup, totp }: { setup: boolean; totp: boolean }) {
  const [pending, set] = useState(false);
  return (
    <div className="login">
      <div className="stars" />
      <motion.form
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        onSubmit={async (e) => {
          e.preventDefault();
          set(true);
          const f = new FormData(e.currentTarget);
          try {
            if (setup && f.get("pass") !== f.get("again"))
              throw Error("两次密码不一致");
            await api("login", {
              pass: f.get("pass"),
              trust: f.has("trust"),
              code: f.get("code"),
            });
            location.reload();
          } catch (e) {
            warn(e);
            set(false);
          }
        }}
      >
        <span className="orb">
          <Moon size={34} strokeWidth={1.5} fill="white" />
        </span>
        <h1>nightshift</h1>
        <p>{setup ? "首次使用，设置管理员密码" : "登录你的工作台"}</p>
        <label>
          管理员
          <input readOnly value="admin" autoComplete="username" />
        </label>
        <label>
          密码
          <input
            type="password"
            name="pass"
            required
            minLength={12}
            maxLength={200}
            placeholder={setup ? "至少 12 个字符" : "输入密码"}
            autoComplete={setup ? "new-password" : "current-password"}
          />
        </label>
        {setup && (
          <input
            type="password"
            name="again"
            placeholder="再次输入密码"
            autoComplete="new-password"
            required
          />
        )}
        {totp && (
          <input
            name="code"
            placeholder="六位动态码"
            required
            autoComplete="one-time-code"
          />
        )}
        <label className="row">
          <input name="trust" type="checkbox" />
          信任此设备 30 天
        </label>
        <button disabled={pending} className="primary">
          {pending ? "请稍候…" : setup ? "创建并进入工作台" : "登录"}
          <ChevronRight size={16} />
        </button>
        <small>
          <LockKeyhole size={13} /> 仅限单人使用
        </small>
      </motion.form>
    </div>
  );
}
type PickerProps = {
  state: State;
  value: string;
  onChange: (key: string) => void;
};
function ModelCard({
  config: c,
  state,
  value,
  onChange,
}: PickerProps & { config: State["modelConfigs"][number] }) {
  const [checking, start] = useState(false);
  const [result, finish] = useState<{
    ok: boolean;
    message: string;
    ids?: string[];
  }>();
  const selected = providerOf(value) === c.provider;
  const [remember, setRemember] = useState(modelId(c, state.schedule.model));
  const id = selected ? modelId(c, value) : remember;
  const ids = [
    ...new Set([
      c.id,
      ...state.models
        .filter((k) => providerOf(k) === c.provider)
        .map((k) => modelId(c, k)),
      ...(result?.ids || []),
    ]),
  ].filter(Boolean);
  async function check() {
    start(true);
    try {
      finish(await api("models/check", { provider: c.provider }));
    } catch {
      finish({ ok: false, message: "检查未完成，请稍后重试" });
    } finally {
      start(false);
    }
  }
  useEffect(() => {
    if (c.configured) void check();
  }, [c.provider, c.configured]);
  function select(next: string) {
    setRemember(next);
    onChange(modelKey(c, next));
  }
  return (
    <article className={"provider" + (selected ? " chosen" : "")}>
      <div className="line">
        <label className="row provider-label">
          <input
            type="radio"
            name="preferred-provider"
            checked={selected}
            disabled={!c.configured}
            aria-label={label(c.provider)}
            onChange={() => select(id)}
          />
          <b>{label(c.provider)}</b>
        </label>
        <small>
          {icon(c.configured ? "running" : "paused")}
          {c.configured ? "已配置" : "配置不完整"}
        </small>
      </div>
      <select
        aria-label={label(c.provider) + " · 模型 ID"}
        className="model-id"
        disabled={!c.configured}
        value={id}
        onChange={(e) => select(e.target.value)}
      >
        {ids.length ? (
          ids.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))
        ) : (
          <option value="">未设置模型 ID</option>
        )}
      </select>
      <details className="model-info">
        <summary>连接与参数</summary>
        <dl>
          <dt>接口主机</dt>
          <dd>{c.endpoint || "未设置"}</dd>
          <dt>Pi 协议</dt>
          <dd>{c.api}</dd>
          <dt>API Key</dt>
          <dd>{c.keyConfigured ? "已设置 · 不显示明文" : "未设置"}</dd>
          <dt>证书</dt>
          <dd>{c.tls}</dd>
          <dt>上下文 / 输出</dt>
          <dd>
            {c.contextWindow.toLocaleString()} / {c.maxTokens.toLocaleString()}{" "}
            tokens
          </dd>
        </dl>
      </details>
      <div className="line">
        <small
          role="status"
          className={result && !result.ids?.includes(id) ? "error" : ""}
        >
          {checking
            ? "正在读取模型列表…"
            : result?.ids?.length
              ? result.ids.includes(id)
                ? "已连接 · " + result.ids.length + " 个可选模型"
                : "列表中没有该模型"
              : result?.message || "仅读取模型列表"}
        </small>
        <button disabled={!c.configured || checking} onClick={check}>
          <Cable />
          检查连接
        </button>
      </div>
    </article>
  );
}
function ModelPanel({ state, value, onChange }: PickerProps) {
  return (
    <div className="profiles">
      <small>选择新任务的默认模型。已有任务和会话保留原模型。</small>
      {state.modelConfigs.map((c) => (
        <ModelCard
          key={c.provider}
          config={c}
          state={state}
          value={value}
          onChange={onChange}
        />
      ))}
      <label className="row provider-label demo-option">
        <input
          type="radio"
          name="preferred-provider"
          checked={value === "本地演示"}
          onChange={() => onChange("本地演示")}
        />
        本地演示 <small>模拟回复</small>
      </label>
      <small>
        {state.textOnly
          ? "真实模型当前仅支持文本。"
          : "真实任务使用 Docker 执行。"}
        切换提供方续聊时，历史消息可能会一同发送。
      </small>
    </div>
  );
}
function DefaultModel({
  state,
  close,
  apply,
}: {
  state: State;
  close: () => void;
  apply: (schedule: Schedule) => void;
}) {
  const [value, select] = useState(state.schedule.model);
  const [saving, wait] = useState(false);
  async function save() {
    wait(true);
    try {
      const result = await api("models/default", { model: value });
      apply(result);
      close();
      warn("默认模型已更新 · " + modelLabel(state, value));
    } catch (e) {
      warn(e);
    } finally {
      wait(false);
    }
  }
  return (
    <Overlay title="模型配置" close={close}>
      <ModelPanel state={state} value={value} onChange={select} />
      <div className="line model-footer">
        <button onClick={close}>取消</button>
        <button
          className="primary"
          disabled={value === state.schedule.model || saving}
          onClick={save}
        >
          {saving ? "正在保存…" : "保存默认模型"}
        </button>
      </div>
    </Overlay>
  );
}
function Preferences({ state, close }: { state: State; close: () => void }) {
  const [expanded, expand] = useState(false);
  const [s, set] = useState<Schedule>(state.schedule),
    [qr, setQr] = useState(""),
    [code, setCode] = useState(""),
    [theme, themeSet] = useState(localStorage.theme || "auto");
  return (
    <Overlay title="设置" close={close}>
      <section>
        <div className="line">
          <b>自动调度</b>
          <input
            aria-label="自动调度"
            type="checkbox"
            checked={s.enabled}
            onChange={(e) => set({ ...s, enabled: e.target.checked })}
          />
        </div>
        {(["weekday", "weekend"] as const).map((k) => {
          const [m, a, b] = s[k];
          function change(i: number, value: string) {
            set({ ...s, [k]: s[k].map((x, n) => (n === i ? value : x)) });
          }
          return (
            <div key={k} className="line">
              <span>{k === "weekday" ? "周一至周五" : "周六、周日"}</span>
              <div className="row">
                <select value={m} onChange={(e) => change(0, e.target.value)}>
                  <option value="hours">时段</option>
                  <option value="all">全天</option>
                  <option value="off">关闭</option>
                </select>
                {m === "hours" && (
                  <>
                    <input
                      type="time"
                      value={a}
                      onChange={(e) => change(1, e.target.value)}
                    />
                    至{a > b ? "次日" : ""}
                    <input
                      type="time"
                      value={b}
                      onChange={(e) => change(2, e.target.value)}
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
        <small>
          北京时间 · 所有模型共用。到点后等待当前操作结束并保存进度。
        </small>
      </section>
      <section>
        <div className="line">
          默认模型
          <select
            className="provider-select"
            value={s.model}
            onChange={(e) => set({ ...s, model: e.target.value })}
          >
            {state.models.map((k) => (
              <option key={k} value={k}>
                {modelLabel(state, k)}
              </option>
            ))}
          </select>
        </div>
        <details
          className="config-details"
          onToggle={(e) => expand(e.currentTarget.open)}
        >
          <summary>查看模型配置</summary>
          {expanded && (
            <ModelPanel
              state={state}
              value={s.model}
              onChange={(model) => set({ ...s, model })}
            />
          )}
        </details>
        <div className="line">
          外观
          <div className="row">
            {[Monitor, Sun, Moon].map((I, i) => {
              const t = ["auto", "light", "dark"][i];
              return (
                <button
                  key={i}
                  className={theme === t ? "active" : ""}
                  title={["跟随系统", "浅色", "深色"][i]}
                  onClick={() => {
                    themeSet(t);
                    document.documentElement.dataset.theme =
                      localStorage.theme = t;
                  }}
                >
                  <I />
                </button>
              );
            })}
          </div>
        </div>
        <div className="line">
          磁盘使用量<span>{state.disk}%</span>
        </div>
      </section>
      <Instructions />
      <section>
        <details>
          <summary>更改管理员密码</summary>
          <form
            className="password"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (f.get("next") !== f.get("again"))
                return warn("两次密码不一致");
              api("password", Object.fromEntries(f))
                .then(() => location.reload())
                .catch(warn);
            }}
          >
            <input
              type="password"
              name="previous"
              required
              placeholder="当前密码"
              autoComplete="current-password"
            />
            <input
              type="password"
              name="next"
              required
              minLength={12}
              placeholder="新密码（至少 12 个字符）"
              autoComplete="new-password"
            />
            <input
              type="password"
              name="again"
              required
              minLength={12}
              placeholder="再次输入新密码"
              autoComplete="new-password"
            />
            <button>修改并退出所有设备</button>
          </form>
        </details>
        <div className="line">
          <span className="row">
            <ShieldCheck />
            动态验证码
          </span>
          {state.totp ? (
            "已开启"
          ) : (
            <button
              onClick={() =>
                api("totp", {})
                  .then((x) => setQr(x.qr))
                  .catch(warn)
              }
            >
              设置
            </button>
          )}
        </div>
        {qr && !state.totp && (
          <>
            <small>用身份验证器扫码，保存后再登录需要动态码。</small>
            <img width={160} src={qr} />
            <div className="row">
              <input
                placeholder="六位动态码"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
              <button
                onClick={() =>
                  api("totp", { code })
                    .then(() => setQr(""))
                    .catch(warn)
                }
              >
                确认开启
              </button>
            </div>
          </>
        )}
      </section>
      <div className="line">
        <button
          onClick={() =>
            api("logout", {}).then(() => {
              sessionStorage.clear();
              location.reload();
            })
          }
        >
          <LogOut />
          退出登录
        </button>
        <button
          className="primary"
          onClick={() => api("settings", s).then(close).catch(warn)}
        >
          保存设置
        </button>
      </div>
    </Overlay>
  );
}
function Library({ state, close }: { state: State; close: () => void }) {
  const [list, set] = useState<any[]>([]);
  useEffect(() => {
    api("files").then(set).catch(warn);
  }, []);
  return (
    <Overlay title="文件中心" close={close}>
      {list.length ? (
        list.map((t) => (
          <section key={t.id}>
            <b>{t.title}</b>
            <Files id={t.id} files={t.files} />
          </section>
        ))
      ) : (
        <p>暂无文件</p>
      )}
    </Overlay>
  );
}
function Work() {
  const [state, set] = useState<State>(),
    [id, select] = useState<string>(() => sessionStorage.currentTask || ""),
    [detail, show] = useState<Detail>(),
    [modal, open] = useState(""),
    [side, toggle] = useState(innerWidth > 760),
    [online, connect] = useState(false);
  const drafts = useRef(
    new Map<
      string,
      {
        message: string;
        attachments: File[];
        skills: string[];
        source: string;
        model: string;
      }
    >(),
  );
  const [skills, pin] = useState<string[]>([]),
    [delivery, deliver] = useState("steer");
  const [message, write] = useState<string>(
      () => sessionStorage.getItem("draft:" + id) || "",
    ),
    [model, choose] = useState(""),
    [mode, change] = useState("normal"),
    [attachments, attach] = useState<File[]>([]),
    [source, pick] = useState(""),
    [pending, wait] = useState(false);
  useEffect(() => {
    sessionStorage.currentTask = id;
    sessionStorage.setItem("draft:" + id, message);
  }, [id, message]);
  const [decision, decide] = useState<((v: string) => void) | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const [uploadHelp, explainUpload] = useState(false);
  useEffect(() => explainUpload(false), [model, id, state?.schedule.model]);
  useEffect(() => {
    let disposed = false,
      ws: WebSocket,
      retry: number,
      fetching = false,
      again = false,
      events: Detail["events"] = [];
    async function refresh() {
      if (disposed) return;
      if (fetching) {
        again = true;
        return;
      }
      fetching = true;
      try {
        const [a, b] = await Promise.all([
          api("state"),
          id
            ? api("tasks/" + id + "?after=" + (events.at(-1)?.seq || 0)).catch(
                () => null,
              )
            : undefined,
        ]);
        if (!disposed) {
          set(a);
          if (id && !a.tasks.some((t: { id: string }) => t.id === id)) {
            select("");
            show(undefined);
            write("");
            pin([]);
            attach([]);
            pick("");
            choose("");
            return;
          }
          if (b) {
            if (b.events.length) events = events.concat(b.events);
            show({ ...b, events });
          } else if (id) warn("读取会话失败");
        }
      } catch (e) {
        if (!disposed) warn(e);
      } finally {
        fetching = false;
        if (again) {
          again = false;
          void refresh();
        }
      }
    }
    function start() {
      ws = new WebSocket(location.origin.replace("http", "ws") + "/ws");
      ws.onopen = () => {
        connect(true);
        refresh();
      };
      ws.onmessage = refresh;
      ws.onclose = () => {
        if (!disposed) {
          connect(false);
          retry = window.setTimeout(start, 1800);
        }
      };
    }
    refresh();
    const poll = setInterval(refresh, 15000);
    start();
    return () => {
      disposed = true;
      clearTimeout(retry);
      clearInterval(poll);
      ws.close();
    };
  }, [id]);
  // A sidebar refresh or file preview must never acknowledge unseen messages.
  useEffect(() => {
    const run = detail?.unreadRun;
    if (!id || run == null) return;
    const acknowledge = () => {
      if (document.visibilityState === "visible")
        api("action", { id, action: "read", run }).catch(warn);
    };
    acknowledge();
    document.addEventListener("visibilitychange", acknowledge);
    return () => document.removeEventListener("visibilitychange", acknowledge);
  }, [id, detail]);
  if (!state) return <div className="loading">nightshift</div>;
  const { tasks, windowOpen, schedule } = state;
  const current = tasks.find((t) => t.id === id),
    running = tasks.find((t) => ["running", "pausing"].includes(t.status)),
    queue = tasks.filter((t) => t.status === "queued");
  const contextWindow =
    current &&
    state.modelConfigs.find((c) => c.provider === providerOf(current.model))
      ?.contextWindow;
  const active = current?.status === "running";
  const selected = active
    ? current.model
    : model || current?.model || schedule.model;
  const toggleSkill = (name: string) =>
    pin((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    );
  const textOnly = state.textOnly && selected !== "本地演示";
  const uploadReason =
    "服务器当前使用 Pi 纯文本模式，暂不支持上传附件。可将所需文本粘贴到输入框。";
  const incompatible = textOnly && !!(attachments.length || source);
  const conflictReason =
    "当前为纯文本模式，请移除已选附件或目录，或切回原来的模式。";
  function addFiles(list: FileList | null) {
    if (!list?.length || pending) return;
    if (active) return warn("请在本轮结束后添加附件");
    if (textOnly) return explainUpload(true);
    const incoming = Array.from(list);
    attach((prev) => [...prev, ...incoming]);
  }
  function go(v: string, sent = false) {
    if (pending && !sent) return;
    if (v !== id) {
      if (!sent)
        drafts.current.set(id, { message, attachments, source, skills, model });
      else {
        drafts.current.delete(id);
        sessionStorage.removeItem("draft:" + id);
      }
      const d = drafts.current.get(v);
      show(undefined);
      select(v);
      write(d?.message ?? sessionStorage.getItem("draft:" + v) ?? "");
      choose(d?.model || "");
      attach(d?.attachments || []);
      pin(d?.skills || []);
      pick(d?.source || "");
      change("normal");
      deliver("steer");
    }
    if (innerWidth <= 760) toggle(false);
  }
  function action(action: string, how = "normal", order?: string[]) {
    return api("action", { id, action, how, order }).catch(warn);
  }
  function disambiguate(fn: (how: string) => void) {
    if (running) decide(() => fn);
    else fn("now");
  }
  async function send(how: string) {
    if (!message.trim() || pending) return;
    let content = message;
    const attached = [...skills];
    while (content.startsWith("/skill:")) {
      const match = /^\/skill:([a-z0-9-]+)(?:\s+|$)/.exec(content);
      if (!match || !state?.skills.some((s) => s.name === match[1]))
        return warn("请从技能库选择已存在的技能");
      if (!attached.includes(match[1])) attached.push(match[1]);
      content = content.slice(match[0].length);
    }
    if (!content.trim()) {
      pin(attached);
      write("");
      return;
    }
    if (active) {
      if (attachments.length || source) return warn("请在本轮结束后添加附件");
      wait(true);
      try {
        await api("action", {
          id,
          action: how,
          text: content,
          skills: attached,
        });
        write("");
        pin([]);
        deliver("steer");
      } catch (e) {
        warn(e);
      } finally {
        wait(false);
      }
      return;
    }
    if (incompatible) return warn(conflictReason);
    if (
      current &&
      current.model !== selected &&
      selected !== "本地演示" &&
      !window.confirm(
        "继续后，将向" + label(selected) + "发送本会话的历史消息。是否继续？",
      )
    )
      return;
    const form = new FormData();
    for (const [k, v] of Object.entries({
      message: content,
      how,
      parent: id,
      skills: JSON.stringify(attached),
      model: selected,
      source,
    }))
      form.set(k, v);
    attachments.forEach((f) => form.append("file", f));
    wait(true);
    try {
      const r = await api("tasks", form);
      if (r.id === id) {
        write("");
        attach([]);
        pin([]);
        pick("");
        change("normal");
        set(await api("state"));
      } else {
        set(await api("state"));
        go(r.id, true);
      }
    } catch (e) {
      warn(e);
    } finally {
      wait(false);
    }
  }
  function sort(from: string, to: string) {
    const ids = queue.map((t) => t.id);
    if (!ids.includes(from)) return;
    const i = ids.indexOf(to);
    ids.splice(ids.indexOf(from), 1);
    ids.splice(i, 0, from);
    action("sort", "", ids);
  }
  const commands = [
    { cmd: "/skill", label: "选择技能", run: () => open("pick") },
    ...state.skills.map((s) => ({
      cmd: "/skill:" + s.name,
      label: s.description,
      run: () => toggleSkill(s.name),
    })),
    { cmd: "/model", label: "模型配置", run: () => open("models") },
    ...(current
      ? [{ cmd: "/session", label: "会话详情", run: () => open("session") }]
      : []),
    ...(current?.status === "review"
      ? [
          {
            cmd: "/compact",
            label: "压缩会话上下文",
            run: () => disambiguate((h) => action("compact", h)),
          },
        ]
      : []),
  ];
  const matches = message.startsWith("/")
    ? commands.filter(
        (c) => c.cmd.startsWith(message.trim()) && !/[\s]/.test(message),
      )
    : [];
  function submit(alt = false) {
    if (matches.length) {
      const c = matches.find((c) => c.cmd === message) || matches[0];
      c.run();
      write("");
      return;
    }
    if (active) send(alt ? "follow_up" : delivery);
    else if (mode === "now") disambiguate(send);
    else send(mode);
  }
  const canSend =
    !current?.archivedAt &&
    ((active && detail?.activity?.phase !== "压缩上下文") ||
      !current ||
      ["review", "waiting", "paused", "failed"].includes(current.status));
  return (
    <div className={"app " + (side ? "withSide" : "")}>
      {side && (
        <>
          <div className="scrim" onClick={() => toggle(false)} />
          <aside>
            {brand}
            <button className="new" onClick={() => go("")}>
              <SquarePen />
              新建任务
            </button>
            <TaskList
              tasks={tasks}
              current={id}
              go={go}
              sort={sort}
              immediate={(target) =>
                disambiguate((how) =>
                  api("action", { id: target, action: "resume", how }).catch(
                    warn,
                  ),
                )
              }
            />
            <button onClick={() => open("skills")}>
              <Blocks />
              技能库
            </button>
            <button onClick={() => open("files")}>
              <FolderOpen />
              文件中心
            </button>
            <button onClick={() => open("models")}>
              <Cpu />
              模型配置
            </button>
            <button onClick={() => open("settings")}>
              <Settings2 />
              设置
            </button>
          </aside>
        </>
      )}
      <main>
        <header>
          <button aria-label="侧边栏" onClick={() => toggle(!side)}>
            <PanelLeft />
          </button>
          <strong>{current?.title || "新建任务"}</strong>
          {current?.archivedAt ? (
            <>
              <small>
                <Archive size={15} />
                已归档
              </small>
              <button onClick={() => action("unarchive")}>
                <ArchiveRestore />
                取消归档
              </button>
            </>
          ) : (
            current && (
              <>
                <small>
                  {icon(current.status)}
                  {statuses[current.status]}
                </small>
                {["running", "queued"].includes(current.status) && (
                  <button onClick={() => action("pause")}>
                    <Pause />
                    暂停
                  </button>
                )}
                {["queued", "paused", "failed"].includes(current.status) && (
                  <button
                    onClick={() => disambiguate((h) => action("resume", h))}
                  >
                    <Play />
                    立即执行
                  </button>
                )}
                {["paused", "failed"].includes(current.status) && (
                  <button onClick={() => action("resume")}>恢复排队</button>
                )}
                {current.status === "queued" && (
                  <button
                    title="移到队首"
                    onClick={() => sort(id, queue[0].id)}
                  >
                    <ArrowUpToLine />
                  </button>
                )}
                {!["running", "pausing"].includes(current.status) && (
                  <button
                    aria-label="归档"
                    title="归档"
                    onClick={() => action("archive")}
                  >
                    <Archive />
                  </button>
                )}
              </>
            )
          )}
          {!current && (
            <button className="badge" onClick={() => open("settings")}>
              {icon(online ? (windowOpen ? "running" : "waiting") : "failed")}
              {online
                ? windowOpen
                  ? "执行窗口已开启"
                  : schedule.enabled
                    ? "等待执行窗口"
                    : "调度已关闭"
                : "重新连接中"}
            </button>
          )}
        </header>
        {current && detail ? (
          <Feed key={current.id} t={current} d={detail} />
        ) : (
          <div className="spacer" />
        )}
        {current?.archivedAt ? (
          <div className="archive-footer">
            此会话已归档，取消归档后可继续对话
          </div>
        ) : null}
        {canSend && (
          <div className={"column dock " + (!current ? "center" : "")}>
            {!current && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="welcome"
              >
                <h1>今天想完成什么？</h1>
              </motion.div>
            )}
            {detail && current && (
              <Metrics d={detail} contextWindow={contextWindow} />
            )}
            {!!detail?.notes.length && (
              <div className="pending">
                {detail.notes.map((n) => (
                  <div key={n.id}>
                    <small>
                      {n.mode === "steer" ? "插话" : "追加"} ·{" "}
                      {detail.activity?.queued
                        ? "已排队"
                        : active
                          ? "待发送"
                          : "恢复后发送"}
                    </small>
                    <span>{n.text}</span>
                  </div>
                ))}
              </div>
            )}
            <div
              className="composer"
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) e.preventDefault();
              }}
              onDrop={(e) => {
                if (!e.dataTransfer.files.length) return;
                e.preventDefault();
                addFiles(e.dataTransfer.files);
              }}
            >
              {!!matches.length && (
                <div className="commands">
                  {matches.map((c) => (
                    <button
                      key={c.cmd}
                      onClick={() => {
                        c.run();
                        write("");
                      }}
                    >
                      {c.cmd}
                      <small>{c.label}</small>
                    </button>
                  ))}
                </div>
              )}
              <textarea
                aria-label="任务描述"
                maxLength={20000}
                readOnly={pending}
                placeholder={
                  active
                    ? "补充要求，或输入 / 选择技能…"
                    : current
                      ? "补充要求，继续对话…"
                      : "给 Pi 分配任务，输入 / 查看命令"
                }
                value={message}
                onChange={(e) => write(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || pending) return;
                  if (e.key === "Escape" && active && !message) {
                    e.preventDefault();
                    action("abort");
                  }
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit(e.altKey);
                  }
                }}
              />
              <div className="chips">
                {skills.map((name) => (
                  <button key={name} onClick={() => toggleSkill(name)}>
                    <Blocks />
                    {name}
                    <X />
                  </button>
                ))}
                {attachments.map((f, i) => (
                  <button
                    key={i}
                    onClick={() =>
                      attach(attachments.filter((_, j) => j !== i))
                    }
                  >
                    <span>{f.name}</span>
                    <X />
                  </button>
                ))}
              </div>
              <div className="bar">
                <button
                  aria-label="选择技能"
                  title="选择技能"
                  onClick={() => open("pick")}
                >
                  <Blocks />
                </button>
                {!active && (
                  <>
                    <input
                      hidden
                      ref={file}
                      type="file"
                      disabled={textOnly || pending}
                      multiple
                      onChange={(e) => {
                        addFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <button
                      className="upload-action"
                      disabled={pending}
                      aria-label={
                        textOnly ? "附件不可用，查看原因" : "上传附件"
                      }
                      aria-describedby="upload-hint"
                      title={
                        textOnly ? uploadReason : "选择文件，发送任务时上传"
                      }
                      onClick={() =>
                        textOnly
                          ? explainUpload(!uploadHelp)
                          : file.current?.click()
                      }
                    >
                      <FileUp aria-hidden="true" />
                      {textOnly ? (
                        <>
                          <span>附件不可用</span>
                          <LockKeyhole
                            className="upload-lock"
                            aria-hidden="true"
                          />
                        </>
                      ) : (
                        <span>添加附件</span>
                      )}
                    </button>
                    {state.imports.length > 0 && (
                      <select
                        disabled={textOnly && !source}
                        value={source}
                        onChange={(e) => pick(e.target.value)}
                      >
                        <option value="">导入目录</option>
                        {state.imports.map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    )}
                  </>
                )}
                <select
                  disabled={active}
                  className="provider-select"
                  aria-label="模型"
                  value={selected}
                  onChange={(e) => choose(e.target.value)}
                >
                  {state.models.map((k) => (
                    <option key={k} value={k}>
                      {modelLabel(state, k)}
                    </option>
                  ))}
                </select>
                <div className="grow" />
                {active ? (
                  <>
                    <select
                      aria-label="发送方式"
                      value={delivery}
                      onChange={(e) => deliver(e.target.value)}
                    >
                      <option value="steer">插话</option>
                      <option value="follow_up">完成后追加</option>
                    </select>
                    <button
                      className="stop"
                      aria-label="停止生成"
                      title="立即停止生成，保留会话"
                      onClick={() => action("abort")}
                    >
                      <Square fill="currentColor" />
                    </button>
                  </>
                ) : (
                  <>
                    <Clock3 size={15} />
                    <select
                      aria-label="执行方式"
                      value={mode}
                      onChange={(e) => change(e.target.value)}
                    >
                      <option value="normal">加入队列</option>
                      <option value="now">立即执行</option>
                    </select>
                  </>
                )}
                <button
                  aria-label="发送"
                  className="send"
                  disabled={!message.trim() || pending || incompatible}
                  onClick={() => submit()}
                >
                  <ArrowUp />
                </button>
              </div>
            </div>
            <small id="upload-hint" className="hint" aria-live="polite">
              {active
                ? "Enter 发送 · Alt + Enter 完成后追加 · Shift + Enter 换行"
                : incompatible
                  ? conflictReason
                  : pending
                    ? "正在上传…"
                    : selected === "本地演示"
                      ? "演示模式可试传文件，模拟回复不会读取附件内容。"
                      : textOnly
                        ? uploadHelp
                          ? uploadReason
                          : "Pi 纯文本模式 · 暂不支持上传附件或执行代码"
                        : "Enter 发送 · Shift + Enter 换行"}
            </small>
          </div>
        )}
        {!current && <div className="spacer" />}
      </main>
      {(modal === "skills" || modal === "pick") && (
        <SkillPanel
          list={state.skills}
          chosen={modal === "pick" ? skills : undefined}
          toggle={toggleSkill}
          close={() => open("")}
        />
      )}
      {modal === "session" && current && detail && (
        <Overlay title="会话详情" close={() => open("")}>
          <b>{current.title}</b>
          <p>
            {modelLabel(state, current.model)} · 第 {current.run} 轮
          </p>
          <Metrics d={detail} contextWindow={contextWindow} />
          <Files id={id} files={detail.files} />
        </Overlay>
      )}
      {modal === "models" && (
        <DefaultModel
          state={state}
          close={() => open("")}
          apply={(next) => {
            set((prev) => prev && { ...prev, schedule: next });
            if (!current) choose("");
          }}
        />
      )}
      {modal === "settings" && (
        <Preferences state={state} close={() => open("")} />
      )}
      {modal === "files" && <Library state={state} close={() => open("")} />}
      {decision && (
        <Overlay title="已有任务正在执行" close={() => decide(null)}>
          <p>{running?.title}</p>
          <button
            className="primary"
            onClick={() => {
              decision("interrupt");
              decide(null);
            }}
          >
            保存进度并暂停当前任务
          </button>
          <button
            onClick={() => {
              decision("next");
              decide(null);
            }}
          >
            插入队首，等待当前任务完成
          </button>
          <button onClick={() => decide(null)}>取消</button>
        </Overlay>
      )}
    </div>
  );
}
function Root() {
  const [auth, set] = useState<any>(),
    toast = useUI((x) => x.toast);
  useEffect(() => {
    api("auth").then(set).catch(warn);
  }, []);
  return (
    <>
      {auth && (auth.signed ? <Work /> : <Login {...auth} />)}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
document.documentElement.dataset.theme = localStorage.theme || "auto";
createRoot(document.getElementById("root")!).render(<Root />);

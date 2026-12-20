import { useState, useEffect, useRef } from "react";
import {
  Ellipsis,
  Pin,
  PinOff,
  ChevronDown,
  ArrowLeft,
  GripVertical,
  MessageSquare,
  Pencil,
  Trash2,
  Play,
  Pause,
  Archive,
  RotateCcw,
  FolderOpen,
  ArrowUpToLine,
  Search,
} from "lucide-react";
import { statuses, type Task, type Status, type Asset } from "../shared";
import { api, warn, Overlay, Files } from "./ui";
type Props = {
  tasks: Task[];
  current: string;
  go: (id: string) => void;
  sort: (a: string, b: string) => void;
  immediate: (id: string) => void;
};
const groups: { key: string; label: string; statuses: Status[] }[] = [
  { key: "live", label: "正在执行", statuses: ["running", "pausing"] },
  { key: "queued", label: "执行队列", statuses: ["queued"] },
  {
    key: "attention",
    label: "需要关注",
    statuses: ["waiting", "failed", "paused"],
  },
  { key: "recent", label: "最近会话", statuses: ["review"] },
];
function timeLabel(at: number) {
  const date = new Date(at),
    now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
    : date.getMonth() + 1 + "/" + date.getDate();
}
export function TaskList({ tasks, current, go, sort, immediate }: Props) {
  const [menu, popup] = useState<{ id: string; x: number; y: number }>(),
    [edit, rename] = useState(""),
    [q, search] = useState("");
  const [files, show] = useState<{ t: Task; files: Asset[] }>();
  const currentArchived = !!tasks.find((t) => t.id === current)?.archivedAt;
  const [archiveMode, setArchive] = useState(currentArchived);
  const [folded, fold] = useState<Record<string, boolean>>({});
  const archived = tasks.filter((t) => t.archivedAt);
  const listGroups = archiveMode
    ? [{ key: "archive", label: "已归档", statuses: [] as Status[] }]
    : groups;
  const visible = tasks.filter(
    (t) =>
      !!t.archivedAt === archiveMode &&
      t.title.toLowerCase().includes(q.toLowerCase()),
  );
  function switchList(archive: boolean) {
    search("");
    setArchive(archive);
  }
  useEffect(() => {
    if (!current || !currentArchived) setArchive(false);
  }, [current, currentArchived]);
  const timer = useRef<number>(0);
  const t = tasks.find((t) => t.id === menu?.id);
  useEffect(() => {
    const close = () => popup(undefined);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", close);
      clearTimeout(timer.current);
    };
  }, []);
  async function act(id: string, action: string, extra = {}) {
    try {
      await api("action", { id, action, ...extra });
      if (action === "purge") {
        sessionStorage.removeItem("draft:" + id);
        if (current === id) go("");
      }
      if (action === "archive") warn("已归档，可在侧栏的「已归档」中查看");
      if (action === "unarchive") switchList(false);
    } catch (e) {
      warn(e);
    }
  }
  const busy = t && ["running", "pausing"].includes(t.status);
  const cancel = () => clearTimeout(timer.current);
  return (
    <>
      {archiveMode && (
        <button onClick={() => switchList(false)}>
          <ArrowLeft />
          返回会话
        </button>
      )}
      {!!tasks.length && (
        <label className="task-search">
          <Search />
          <input
            placeholder="搜索任务"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              fold({});
            }}
          />
        </label>
      )}
      <nav>
        {listGroups.map(({ key: k, label, statuses: group }) => {
          const list = visible.filter(
            (t) => archiveMode || group.includes(t.status),
          );
          if (!list.length) return null;
          if (archiveMode) list.sort((a, b) => b.archivedAt! - a.archivedAt!);
          else if (k !== "queued")
            list.sort(
              (a, b) =>
                (b.pinnedAt || 0) - (a.pinnedAt || 0) || b.updated - a.updated,
            );
          const expanded = !folded[k];
          return (
            <div key={k} className="session-group">
              <button
                className="group-toggle"
                aria-label={label}
                aria-expanded={expanded}
                onClick={() => fold({ ...folded, [k]: !folded[k] })}
              >
                {label}
                <span>{list.length}</span>
                <ChevronDown />
              </button>
              {expanded &&
                list.map((row) =>
                  edit === row.id ? (
                    <input
                      className="rename"
                      key={row.id}
                      defaultValue={row.title}
                      aria-label="任务名称"
                      maxLength={100}
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      onBlur={() => rename("")}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === "Escape") rename("");
                        if (e.key === "Enter") {
                          act(row.id, "rename", {
                            title: e.currentTarget.value,
                          });
                          rename("");
                        }
                      }}
                    />
                  ) : (
                    <div
                      key={row.id}
                      className={
                        "taskrow " + (row.id === current ? "active" : "")
                      }
                      onContextMenu={(e) => {
                        e.preventDefault();
                        popup({ id: row.id, x: e.clientX, y: e.clientY });
                      }}
                      onTouchStart={(e) => {
                        const { clientX: x, clientY: y } = e.touches[0];
                        cancel();
                        timer.current = window.setTimeout(
                          () => popup({ id: row.id, x, y }),
                          550,
                        );
                      }}
                      onTouchEnd={cancel}
                      onTouchMove={cancel}
                      onTouchCancel={cancel}
                      onDragOver={(e) => k === "queued" && e.preventDefault()}
                      onDrop={(e) =>
                        k === "queued" &&
                        sort(e.dataTransfer.getData("text/plain"), row.id)
                      }
                    >
                      <button
                        className="tasklink"
                        draggable={k === "queued"}
                        onDragStart={(e) =>
                          e.dataTransfer.setData("text/plain", row.id)
                        }
                        onClick={() => {
                          if (!menu) go(row.id);
                        }}
                        onDoubleClick={() => !archiveMode && rename(row.id)}
                        title={row.title}
                        aria-description={
                          row.unreadRun != null ? "未读" : undefined
                        }
                      >
                        {k === "queued" && <GripVertical />}
                        {k === "live" && <i className={"dot " + row.status} />}
                        {row.unreadRun != null && (
                          <i
                            aria-hidden="true"
                            title="未读"
                            className="dot unread"
                          />
                        )}
                        {row.pinnedAt && !archiveMode ? (
                          <Pin className="pin-mark" aria-hidden="true" />
                        ) : null}
                        <span>{row.title}</span>
                        <small
                          aria-hidden="true"
                          className={"row-meta meta-" + row.status}
                        >
                          {k === "attention" || k === "live"
                            ? statuses[row.status]
                            : k === "queued"
                              ? ""
                              : timeLabel(row.archivedAt || row.updated)}
                        </small>
                      </button>
                      <button
                        className="more"
                        aria-label={"更多操作 · " + row.title}
                        onClick={(e) => {
                          const a = e.currentTarget.getBoundingClientRect();
                          popup({ id: row.id, x: a.left, y: a.bottom });
                        }}
                      >
                        <Ellipsis />
                      </button>
                    </div>
                  ),
                )}
            </div>
          );
        })}
        {!visible.length && (
          <div className="empty">
            <MessageSquare />
            {q
              ? "没有匹配的会话"
              : archiveMode
                ? "暂无已归档会话"
                : "任务会显示在这里"}
          </div>
        )}
      </nav>
      {!archiveMode && (
        <button
          className="archives"
          aria-label="已归档"
          onClick={() => switchList(true)}
        >
          <Archive />
          已归档<small>{archived.length || ""}</small>
        </button>
      )}
      {t && menu && (
        <div
          className="dismiss"
          onPointerDown={() => popup(undefined)}
          onContextMenu={(e) => {
            e.preventDefault();
            popup(undefined);
          }}
        >
          <div
            className="popover"
            role="menu"
            style={{
              left: Math.max(5, Math.min(innerWidth - 222, menu.x)),
              top: Math.max(5, Math.min(innerHeight - 358, menu.y)),
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => popup(undefined)}
          >
            <button
              onClick={() =>
                api("tasks/" + t.id)
                  .then((d) => show({ t, files: d.files }))
                  .catch(warn)
              }
            >
              <FolderOpen />
              任务文件
            </button>
            {t.archivedAt ? (
              <>
                <button onClick={() => act(t.id, "unarchive")}>
                  <RotateCcw />
                  取消归档
                </button>
                <button
                  className="error"
                  onClick={() =>
                    confirm(
                      "彻底删除「" +
                        t.title +
                        "」及所有会话、快照、附件和成果？无法撤销。",
                    ) && act(t.id, "purge", { confirm: t.id })
                  }
                >
                  <Trash2 />
                  彻底删除
                </button>
              </>
            ) : (
              <>
                <button onClick={() => rename(t.id)}>
                  <Pencil />
                  重命名
                </button>
                <button onClick={() => act(t.id, t.pinnedAt ? "unpin" : "pin")}>
                  {t.pinnedAt ? <PinOff /> : <Pin />}
                  {t.pinnedAt ? "取消置顶" : "置顶会话"}
                </button>
                {["queued", "paused", "failed"].includes(t.status) && (
                  <button onClick={() => immediate(t.id)}>
                    <Play />
                    立即执行
                  </button>
                )}
                {t.status === "queued" && (
                  <button
                    onClick={() =>
                      sort(t.id, tasks.find((x) => x.status === "queued")!.id)
                    }
                  >
                    <ArrowUpToLine />
                    移到队首
                  </button>
                )}
                {["running", "queued"].includes(t.status) && (
                  <button onClick={() => act(t.id, "pause")}>
                    <Pause />
                    暂停
                  </button>
                )}
                {["paused", "failed"].includes(t.status) && (
                  <button
                    onClick={() => act(t.id, "resume", { how: "normal" })}
                  >
                    <RotateCcw />
                    恢复排队
                  </button>
                )}
                <button disabled={busy} onClick={() => act(t.id, "archive")}>
                  <Archive />
                  {busy ? "暂停后可归档" : "归档"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {files && (
        <Overlay title="任务文件" close={() => show(undefined)}>
          {files.files.length ? (
            <Files id={files.t.id} files={files.files} />
          ) : (
            <p>暂无文件</p>
          )}
        </Overlay>
      )}
    </>
  );
}

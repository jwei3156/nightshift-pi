import React from "react";
import { FileText, Download, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { create } from "zustand";
import type { Asset } from "../shared";
export const useUI = create<{ toast: string }>(() => ({ toast: "" }));
let timer: number;
export function warn(error: unknown) {
  useUI.setState({ toast: String(error).replace("Error: ", "") });
  clearTimeout(timer);
  timer = window.setTimeout(() => useUI.setState({ toast: "" }), 4200);
}
export async function api(path: string, body?: any) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          ...(body instanceof FormData
            ? { body }
            : {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              }),
        },
  );
  if (r.status === 401) location.reload();
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "请求失败");
  return data;
}
export function Overlay({
  title,
  children,
  close,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
}) {
  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content aria-describedby={undefined} className="modal">
          <Dialog.Title>{title}</Dialog.Title>
          <button aria-label="关闭" className="cross" onClick={close}>
            <X />
          </button>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
const url = (id: string, f: Asset) =>
  "/api/tasks/" + id + "/file?path=" + encodeURIComponent(f.path);
export function Files({ id, files }: { id: string; files: Asset[] }) {
  return (
    <>
      {files.map((f) => (
        <a key={f.path} href={url(id, f)} className="file" download>
          <FileText />
          <span>
            {f.name}
            <small>
              {f.path.startsWith("output")
                ? "成果 · 第 " + f.path.split("/")[1] + " 轮"
                : "输入文件"}{" "}
              · {Math.ceil(f.size / 1024)} KB
            </small>
          </span>
          <Download />
        </a>
      ))}
    </>
  );
}

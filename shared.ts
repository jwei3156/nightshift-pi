export const statuses = {
  queued: "排队中",
  running: "执行中",
  pausing: "正在暂停",
  paused: "已暂停",
  waiting: "等你回复",
  review: "已完成",
  failed: "执行失败",
} as const;
export type Status = keyof typeof statuses;
export type Task = {
  id: string;
  title: string;
  status: Status;
  model: string;
  run: number;
  reason: string;
  immediate: boolean;
  updated: number;
  archivedAt?: number;
  pinnedAt?: number;
  unreadRun?: number;
};
export type Entry = {
  seq: number;
  type: string;
  text: string;
  at: number;
  run: number;
};
export type Asset = { name: string; size: number; path: string };
export type Schedule = {
  enabled: boolean;
  weekday: string[];
  weekend: string[];
  model: string;
};
export type State = {
  tasks: Task[];
  skills: Skill[];
  schedule: Schedule;
  windowOpen: boolean;
  models: string[];
  modelConfigs: ModelView[];
  textOnly: boolean;
  imports: string[];
  totp: boolean;
  disk: number;
};
export type ModelView = {
  provider: "GATEWAY" | "DEEPSEEK";
  id: string;
  endpoint: string;
  api: string;
  keyConfigured: boolean;
  tls: string;
  configured: boolean;
  contextWindow: number;
  maxTokens: number;
};

// Keep the original provider keys valid for existing tasks and schedules.
export function providerOf(key: string) {
  return key.split("::", 1)[0];
}
export function modelKey(config: ModelView, id: string) {
  return id === config.id ? config.provider : config.provider + "::" + id;
}
export function modelId(config: ModelView, key: string) {
  return key.startsWith(config.provider + "::")
    ? key.slice(config.provider.length + 2)
    : config.id;
}

export type Skill = { name: string; description: string };
export type Note = {
  id: string;
  text: string;
  mode: "steer" | "follow_up";
  skills: string[];
};
export type Usage = {
  total: number;
  input: number;
  output: number;
  percent: number | null;
};
export type ToolCall = { id: string; name: string; args: string };
export type Finish = { id: string; failed: boolean; output: string };
export type Activity = {
  phase: string;
  since: number;
  partial: Record<string, string>;
  queued: number;
  stream: string;
};
export type Detail = {
  unreadRun?: number;
  events: Entry[];
  files: Asset[];
  activity?: Activity;
  notes: Note[];
  usage?: Usage;
  elapsed?: number;
};

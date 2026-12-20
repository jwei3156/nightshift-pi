# Nightshift

[简体中文](README.zh-CN.md) · [MIT](LICENSE) · [Pi](https://github.com/earendil-works/pi)

Queue work during the day and give [Pi](https://github.com/earendil-works/pi) the night shift. Nightshift is a self-hosted, single-user web app for running one agent task at a time during the hours you choose. The interface is currently in Simplified Chinese.

![Nightshift showing queued work, an unread question, and a sales reconciliation report](assets/workspace.png)

*Illustrative session using synthetic data. The local demo generates a sample file.*

## Try it locally

Use macOS or Linux with Git, Node.js 22.22+ and npm. The script installs the locked dependencies, including Pi, and builds the UI. The first run needs internet access. No API key or Docker required for the demo.

```sh
git clone https://github.com/jwei3156/nightshift-pi.git
cd nightshift-pi
./start.sh
```

1. Open [127.0.0.1:4821](http://127.0.0.1:4821) and set the administrator password on first use. Use at least 12 characters.
2. Choose **本地演示** (local demo), type a short task and select **立即执行** (run now). Download the sample Markdown file. Try `演示提问` to see a task wait for a reply.
3. In **设置** (settings), select weekday and weekend hours. **加入队列** (queue) respects that schedule. Defaults are 20:00–08:00 on weekdays and all weekend, in UTC+8. Keep the server running and the host awake. You can close the browser.

## How work runs

- Drag tasks to reorder the queue. Each task keeps its own Pi conversation, files and working directory. Pinning a conversation leaves the execution order unchanged.
- Watch streaming replies and expand tool output. Press Enter to steer a running task or Alt+Enter to follow up. Attach skills explicitly with `/skill`.
- At the end of a scheduled window, current work can finish before pausing. Resuming reuses the session and workspace. It cannot restore process memory or undo external actions.
- A blue dot marks a new result, question or failure. Open the conversation to mark it read. Continue completed conversations at any time. Archived conversations are read-only until restored. Permanent deletion requires confirmation.

## Connect a model

Copy [the example](.env.example) to `.env` and restart with `./start.sh`. Configure one provider using all three variables in its row.

| Provider | HTTPS API base | Model ID | Secret |
| --- | --- | --- | --- |
| OpenAI-compatible gateway | `GATEWAY_URL` | `GATEWAY_MODEL` | `GATEWAY_KEY` |
| DeepSeek | `DEEPSEEK_URL` | `DEEPSEEK_MODEL` | `DEEPSEEK_KEY` |

The app appends `/chat/completions` to the base URL. For a private CA use `GATEWAY_CA`. For mutual TLS also set `GATEWAY_CERT` and `GATEWAY_PRIVATE_KEY` to local file paths. Choose the default model in **模型配置**.

Real providers default to text only. For code execution, spreadsheet processing and headless Chromium on a Linux host with Docker Engine, build the worker and check the default bridge address.

```sh
docker build -t nightshift-agent agent
docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'
```

Set `NS_EXECUTOR=docker` and `NS_BRIDGE` to that private gateway address in `.env`, then restart. The server account must be allowed to run Docker. The [deployment templates](deploy/) include a separate systemd worker for administrators.

## Before using real data

Run your own instance on a trusted machine. Keep the app on loopback. For remote deployment, provision the administrator first, use HTTPS, set `NS_ORIGIN` to the exact external origin and enable two-factor authentication. Never expose the Docker socket.

Workers have network access. Use trusted tasks, attachments and skills only. Prompts, tool output and conversation history can reach the selected provider. Keep secrets out of prompts and Git. Stop the service before backing up `.data/`, which contains private conversations, files and account data.

## Development

Run `pnpm test` for the server tests and `pnpm build && pnpm test:browser` for the Chrome flow. Use pnpm 11.25.0, Chrome and the zip utility. The tests use temporary storage and simulated model responses.

Released under the [MIT License](LICENSE). Dependencies retain their own licenses.

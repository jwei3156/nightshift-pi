# Nightshift

[English](README.md) · [MIT 许可证](LICENSE) · [Pi](https://github.com/earendil-works/pi)

白天把任务排好，晚上让 Pi 接着做。Nightshift 是一个可自托管的单人 AI 工作台。你可以把软件测试、表格核对等任务安排在模型空闲时段，第二天打开网页查看结果、下载文件或继续对话。

![工作台展示执行队列、未读提问和月度销售核对报告](assets/workspace.png)

*截图使用虚构数据展示会话效果。本地演示只生成示例文件。*

## 快速体验

准备一台安装了 Git、Node.js 22.22 及以上版本和 npm 的 macOS 或 Linux 电脑。首次启动需要联网，脚本会按锁文件安装依赖和 Pi，再构建网页。体验演示无需 API Key 或 Docker。

```sh
git clone https://github.com/jwei3156/nightshift-pi.git
cd nightshift-pi
./start.sh
```

1. 打开 [本地工作台](http://127.0.0.1:4821)，首次访问时设置至少 12 个字符的管理员密码。
2. 选择 **本地演示**，输入任务描述，选择 **立即执行**。等待回复后下载示例 Markdown 文件。输入「演示提问」可以体验等待人工回复的流程。
3. 在 **设置** 中分别配置工作日和周末的时段。选择 **加入队列** 后，任务会按时段依次执行。默认使用北京时间，工作日晚上 8 点到次日早上 8 点，周末全天。可以关闭浏览器，运行服务的电脑需要保持开机且不休眠。

## 日常使用

- **排任务**　每次运行一个任务，拖拽调整队列顺序。每个任务独享 Pi 会话、附件和工作目录。置顶会话不会改变执行顺序。
- **看进度**　实时查看回复，展开操作行查看命令和输出。运行中按 Enter 插话，Alt + Enter 在本轮完成后追加。输入 `/skill` 手动选择技能。
- **暂停与恢复**　时段结束后，当前请求或工具可以先收尾。恢复时沿用会话和工作目录。快照不保存进程内存，也不能撤销已执行的外部操作。
- **看结果**　新结果、提问或失败会显示蓝点，打开即已读。已完成的任务可以继续对话。归档后只可查看和下载，取消归档后可以继续。彻底删除需要在归档列表中再次确认。

## 接入自己的模型

将 [配置示例](.env.example) 复制为 `.env`，任选一行填好三项配置，再运行 `./start.sh` 重启。

| 提供方 | HTTPS 接口基址 | 模型 ID | 密钥 |
| --- | --- | --- | --- |
| 兼容 OpenAI 的自部署网关 | `GATEWAY_URL` | `GATEWAY_MODEL` | `GATEWAY_KEY` |
| DeepSeek 官方 | `DEEPSEEK_URL` | `DEEPSEEK_MODEL` | `DEEPSEEK_KEY` |

服务会在基址后追加 `/chat/completions`。使用自签发 CA 时，通过 `GATEWAY_CA` 指定证书路径。双向认证还需要设置 `GATEWAY_CERT` 和 `GATEWAY_PRIVATE_KEY` 的本地路径。启动后在「模型配置」中选择默认模型。

真实模型默认只处理文本。要运行代码、处理 Excel 或使用无头 Chromium，请在安装 Docker Engine 的 Linux 主机上构建执行镜像，并查询默认网桥地址。

```sh
docker build -t nightshift-agent agent
docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'
```

在 `.env` 中设置 `NS_EXECUTOR=docker`，将 `NS_BRIDGE` 设为上一步查到的私有网关地址，重启服务。直接运行容器时服务账号需要 Docker 权限。[部署模板](deploy/) 也提供独立的 systemd 执行器，供管理员按需配置。

## 使用真实数据前

建议每人独立部署到可信设备，默认仅限本机访问。远程部署前先初始化管理员，配置 HTTPS 和与访问地址完全一致的 `NS_ORIGIN`，开启双因素认证。不要对外开放 Docker 套接字。

容器可以访问网络，请只使用可信任务、附件和技能。提示词、工具输出和历史消息可能发送给选定的模型提供方。不要把密钥写进任务或提交到 Git。账户、会话和文件默认保存在 `.data/`，备份前请先停止服务。

## 开发与测试

准备 pnpm 11.25.0、Chrome 和 zip。运行 `pnpm test` 测试后端，运行 `pnpm build && pnpm test:browser` 验证浏览器流程。测试使用独立临时目录和模拟模型。

本项目采用 [MIT 许可证](LICENSE)，第三方依赖遵循各自的许可证。

# 本仓说明（本地 fork）

本仓是 [basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas) 的本地 fork，
用于把本机 ComfyUI 接入无限画布。上游 MIT，本仓同名同协议。

## 基线

| 项 | 值 |
| --- | --- |
| 上游 | `https://github.com/basketikun/infinite-canvas`（remote `upstream`） |
| 本地分支 | `local`（日常开发）、`main`（跟随上游，不提交本地改动） |
| 基线提交 | `a848b46`（`v1.0.0` 之后 2 个 sponsor 提交，无功能差异） |
| 上游标签 | `v1.0.0` |
| 我们的 fork | `https://github.com/leon-o/infinite-canvas`（remote `origin`，SSH over 443） |
| SSH | `id_ed25519` 已是 GitHub 登记的那把；`~/.ssh/config` 里 `github.com` 指向 `ssh.github.com:443`（本机 fake-ip 环境下 22 端口不通） |
| 工具链 | Node 22.19.0 / pnpm 12.6.0（由 `packageManager` 字段锁定） |

## 常用命令

```bash
pnpm install --frozen-lockfile   # 首次
pnpm dev                         # CLI 本地版，http://127.0.0.1:17371
pnpm dev:web                     # 纯 Web 版，http://localhost:3000
pnpm build:web                   # 构建静态站点
pnpm test                        # 单元测试
```

数据目录：`C:\Users\Leon\.infinite-canvas\workspace`。MCP 地址：`http://127.0.0.1:17371/mcp`。

## 本机基线检查（搭环境时实测）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | ✅ 28s | 自动切到 pnpm 12.6.0 |
| `pnpm build:web` | ✅ 12s | 产出 `dist/` |
| `pnpm dev` 启动 | ✅ 5s 返回 200 | 端口 17371 |
| `pnpm test` | ❌ 4 项失败 | 上游自带：插件样例期望 `pnpm pack` 产物、`plugin.json` 临时目录路径在 Windows 上取不到 |
| `pnpm lint:boundaries` | ❌ 6 项 | 上游 `packages/shared` 越过自身边界引入 `fflate`/`crypto` |

也就是说这两项在上游 `v1.0.0` 就是红的，不是本机环境问题；改动前先对比基线，别把它们当成自己引入的回归。

## 与上游同步

```bash
git fetch upstream main
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout local && git merge main
git push origin main
```

上游 README 明确写了「不保证历史数据兼容」，所以升级只做手动 merge，不跟 `main` 自动合。

## ComfyUI 接入方向

上游 v1.0 的渠道支持「调用方式 = 调用脚本」：插件通过 `callScripts` 贡献脚本，脚本在 CLI/桌面版跑在本地
Node 进程里，直连 `http://127.0.0.1:8188` 没有跨域问题。ComfyUI 的 `POST /prompt` → 轮询 `/history`
→ `/view` 取图正好落在一段 `main(params)` 里，不需要额外的网关进程。

# Tela 本地引擎

用本机 [tela](https://github.com/sfumato-ai/tela)（MiniMax-H3 的 C++/CUDA 推理引擎）在画布里生图、生视频。

插件贡献两个调用方式（`tela:image`、`tela:video`），它们只跟本机的 **tela-bridge** 说话。桥负责拉起 `tela serve`、按模型切换 preset、把素材落盘、串行排队，再把产物按 URL 回给画布。

## 启动

```powershell
node plugins\tela\bridge\tela-bridge.mjs --tela-root E:\AI\tela
```

不需要手动 `tela serve`：桥在**第一次请求**时按所选模型启动它，之后复用；换模型时自动停掉重启。

桥的默认值都从 `--tela-root` 推出来：

| 项 | 默认 |
| --- | --- |
| 可执行文件 | `<root>\bin\bin\tela.exe` |
| 模型（presets） | `<root>\bin\presets\*.txt` |
| ffmpeg | `<root>\tools\ffmpeg-7.0.2-essentials_build\bin`（自动加进 PATH 和 `H3_CODEC_FFMPEG`） |
| 内部 serve | `127.0.0.1:8765` |
| 桥自己 | `127.0.0.1:8766` |

`--tela-root` 也可以用环境变量 `TELA_ROOT`；不填时默认找桥旁边（`E:\AI\canvas\plugins\tela\bridge` → `E:\AI\tela`）。

## 模型就是 presets

`bin\presets\*.txt` 的文件名就是模型 ID。Tela 渠道通过桥的 `GET /presets` 列出可用预设。桥从可识别的 checkpoint 文件名判断图片或视频用途。

加一个模型就是加一个 preset 文件，例如 `bin\presets\my-image.txt`：

```ini
checkpoint=minimax_h3_image_pruned_int8_convrot.safetensors
quant=dit=int8
image-vae=auto
```

模型的 checkpoint 由预设决定。用途无法识别时，勾选后在模型行选择对应的调用方式。

## 换模型会重启 serve

同一个模型复用同一个 tela serve；换模型 = 停掉再按新 preset 拉起，权重重新加载几十秒。连续出片尽量用同一个模型。

如果 8765 端口上已经有别人启动的 tela serve，桥会**改为连接模式**（不接管、不能切模型），日志里会提示；想让桥接管，先停掉那个进程。

## 渠道配置

1. 启用插件，在「设置 → 渠道」新增渠道，渠道类型选「Tela 本地引擎」。
2. 桥地址填 `http://127.0.0.1:8766`，在模型列表中勾选要使用的预设。
3. 在模型行确认调用方式。图片选「Tela 本地生图」，视频选「Tela 本地视频」。

## 提示词

tela 不会自动改写提示词：参考图在提示词里用 `<Picture 1>`、`<Picture 2>` 引用，引导视频用 `<Video 1>`，音频用 `<Audio 1>`。换脸等 Ref2VA 场景建议按 tela 文档写完整的分段描述，短句容易被原样吐回。

## 参数怎么传

| 画布 | tela |
| --- | --- |
| `size`（如 `1024x1024`） | `width` / `height` |
| `ratio` + `resolution`（画布给自动尺寸时） | 按短边档位换算宽高 |
| `seconds`（视频） | `frames`，取最接近的 17k+5（24fps） |
| `mode=frames` | `first_frame` / `last_frame` |
| `mode=reference` | `refs`（图片按 0.92mp 参考、视频作引导） |
| `generateAudio` | `audio: "generate"` / `"none"`；带音频素材时 `"forced"` |
| `count`（生图） | 脚本串行请求多次，最多 4 张 |
| `quality` / `watermark` / `background` | tela 没有对应字段，忽略 |

## 限制

- 视频是**任务队列**：提交后返回任务 id，画布按 2.5 秒查询一次，刷新页面可继续；桥重启会把未完成任务标为失败。
- 串行执行：一块卡同时只跑一个任务，后面的排队等待；换模型时额外多等一次权重加载。
- 12 GB 卡上 3 秒视频约 55–95 秒，画布的 120 次查询（约 5 分钟）只够短视频。
- 参考素材会以 data URL 传给桥并落盘；单次请求体上限 64 MB。
- 生图走同步请求，单张 15–20 秒，数量多时按顺序累加；产物同样落在 `files/`，脚本返回文件地址。

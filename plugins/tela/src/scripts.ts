import type { CallScript } from "@infinite-canvas/shared/models";

/**
 * 两个脚本都只跟 tela-bridge 说话：桥负责把 data URL 落盘、排队、调 tela。
 * 渠道里填桥地址（默认 http://127.0.0.1:8766），tela 不校验密钥，API Key 随意。
 */
const header = `/**
 * 由应用调用 main(params)，无需手动调用。
 * 渠道地址填 tela-bridge 地址，例如 http://127.0.0.1:8766；API Key 随意填，tela 不校验。
 * model 是桥列出的模型（tela 的 presets 文件名）；桥会按它启动或切换到对应的 tela serve。
 * 参数：model、baseUrl、apiKey、prompt、images/videos/audios（原始链接）、options、utils。
 * 素材不预先下载，需要字节时用 utils.toDataUrl / utils.toBlob；脚本只做参数映射和错误转述。
 */`;

const shared = `
    async function send(url, data, responseType) {
        const request = {
            url,
            responseType,
            timeout: 1800000,
            method: data === undefined ? "get" : "post",
        };
        if (data !== undefined) {
            request.headers = {
                "Content-Type": "application/json",
            };
            request.data = data;
        }
        try {
            return await utils.request(request);
        } catch (error) {
            throw new Error(await describe(error));
        }
    }

    async function describe(error) {
        const data = error?.response?.data;
        if (data instanceof Blob || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
            const text = data instanceof Blob ? await data.text() : new TextDecoder().decode(data);
            try {
                const parsed = JSON.parse(text);
                return parsed.error || parsed.message || text;
            } catch {
                return text || error.message;
            }
        }
        if (typeof data === "string" && data) return data;
        if (data && typeof data === "object") return data.error || data.message || error.message;
        return error?.message || "tela 请求失败";
    }`;

const imageBody = `    const {
        model,
        prompt,
        images,
        options,
        baseUrl,
        utils,
    } = params;
    const root = String(baseUrl || "").replace(/\\/+$/, "");
    const refs = [];
    for (const image of images) {
        refs.push({
            kind: "image",
            data: await utils.toDataUrl(image),
        });
    }
    // tela 一次只出一张；数量由脚本串行补齐，避免并发把单卡挤爆。
    const count = Math.max(1, Math.min(4, Math.floor(Number(options.count) || 1)));
    const results = [];
    for (let index = 0; index < count; index += 1) {
        const reply = await send("/render", {
            kind: "image",
            model,
            prompt,
            refs,
            size: options.size,
            ratio: options.ratio,
            resolution: options.resolution,
            returnUrl: true,
        }, "json");
        if (!reply?.url) {
            throw new Error("tela 没有返回图片地址");
        }
        results.push(root + reply.url);
    }
    return results;`;

const videoBody = `    const {
        model,
        prompt,
        images,
        videos,
        audios,
        taskId,
        options,
        baseUrl,
        utils,
    } = params;
    const root = String(baseUrl || "").replace(/\\/+$/, "");
    if (taskId) {
        const state = await send(\`/jobs/\${encodeURIComponent(taskId)}\`, undefined, "json");
        if (state.status === "failed") {
            return {
                status: "failed",
                message: state.message || "tela 生成失败",
            };
        }
        if (state.status === "completed" && state.url) {
            return {
                status: "completed",
                result: {
                    url: root + state.url,
                },
            };
        }
        return {
            status: "pending",
        };
    }
    // 首尾帧是 tela 的独立入口，不能和参考图、引导视频同时出现。
    const framesMode = options.mode === "frames" && images.length > 0;
    if (framesMode && videos.length) {
        throw new Error("首尾帧模式不支持视频参考");
    }
    const refs = [];
    if (!framesMode) {
        for (const image of images) {
            refs.push({
                kind: "image",
                data: await utils.toDataUrl(image),
                megapixels: 0.92,
            });
        }
        for (const video of videos) {
            refs.push({
                kind: "video",
                data: await utils.toDataUrl(video),
            });
        }
    }
    for (const audio of audios) {
        refs.push({
            kind: "audio",
            data: await utils.toDataUrl(audio),
        });
    }
    const job = await send("/jobs", {
        kind: "video",
        model,
        prompt,
        refs,
        firstFrame: framesMode ? await utils.toDataUrl(images[0]) : undefined,
        lastFrame: framesMode && images.length > 1 ? await utils.toDataUrl(images[1]) : undefined,
        size: options.size,
        ratio: options.ratio,
        resolution: options.resolution,
        seconds: options.seconds,
        audio: audios.length > 0 ? "forced" : options.generateAudio ? "generate" : "none",
    }, "json");
    if (!job?.id) {
        throw new Error("tela 没有返回任务标识");
    }
    return {
        id: job.id,
    };`;

function source(body: string) {
    return `${header}
async function main(params) {
${body}
${shared}
}
`;
}

export const telaScripts: CallScript[] = [
    {
        id: "tela:image",
        name: "Tela 本地生图",
        description: "本机 tela（MiniMax-H3-Image）生图与参考图编辑，经 tela-bridge 转发。\n模型是桥列出的 preset，桥会按它启动 tela serve。",
        capability: "image",
        source: source(imageBody),
    },
    {
        id: "tela:video",
        name: "Tela 本地视频",
        description: "本机 tela（Ref2VA / FL2VA）生视频：文生、首尾帧、参考图与换脸。\n模型是桥列出的 preset，桥按它启动 serve 并把任务排队。",
        capability: "video",
        source: source(videoBody),
    },
];

export function pluginScriptValue(script: CallScript) {
    const { id, ...value } = script;
    return { id, value };
}

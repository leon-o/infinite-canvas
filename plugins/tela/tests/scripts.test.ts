import assert from "node:assert/strict";
import { test } from "node:test";
import { telaScripts } from "../src/scripts";

type ScriptRequest = {
    method: string;
    url: string;
    data?: Record<string, unknown>;
    responseType?: string;
};

function call(id: string, input: Record<string, unknown> = {}, respond: (request: ScriptRequest) => unknown = () => ({})) {
    const script = telaScripts.find((item) => item.id === id);
    assert.ok(script, `缺少脚本 ${id}`);
    const requests: ScriptRequest[] = [];
    const main = new Function(`${script.source}\nreturn main;`)() as (params: unknown) => Promise<unknown>;
    const result = main({
        capability: script.capability,
        model: "tela",
        baseUrl: "http://127.0.0.1:8766/",
        apiKey: "test-key",
        prompt: "测试提示词",
        images: [],
        videos: [],
        audios: [],
        options: {},
        ...input,
        utils: {
            request: async (request: ScriptRequest) => {
                requests.push(request);
                return respond(request);
            },
            toDataUrl: async () => "data:image/png;base64,BB==",
        },
    });
    return { result, requests };
}

test("生图把参考图和尺寸交给桥，按数量串行出图并返回地址", async () => {
    const { result, requests } = call("tela:image", {
        images: ["https://cdn.example/ref.png"],
        options: { size: "1024x768", ratio: "4:3", resolution: "1K", count: 2 },
    }, () => ({ ok: true, url: "/files/abc.png" }));
    assert.deepEqual(await result, [
        "http://127.0.0.1:8766/files/abc.png",
        "http://127.0.0.1:8766/files/abc.png",
    ]);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, "/render");
    assert.equal(requests[0].method, "post");
    assert.equal(requests[0].responseType, "json");
    assert.deepEqual(requests[0].data, {
        kind: "image",
        model: "tela",
        prompt: "测试提示词",
        refs: [{ kind: "image", data: "data:image/png;base64,BB==" }],
        size: "1024x768",
        ratio: "4:3",
        resolution: "1K",
        returnUrl: true,
    });
});

test("文生视频提交任务并映射音频开关", async () => {
    const { result, requests } = call("tela:video", {
        options: { mode: "frames", seconds: "6", size: null, ratio: "16:9", resolution: "720p", generateAudio: true },
    }, () => ({ id: "job-1" }));
    assert.deepEqual(await result, { id: "job-1" });
    assert.equal(requests[0].url, "/jobs");
    assert.deepEqual(requests[0].data, {
        kind: "video",
        model: "tela",
        prompt: "测试提示词",
        refs: [],
        firstFrame: undefined,
        lastFrame: undefined,
        size: null,
        ratio: "16:9",
        resolution: "720p",
        seconds: "6",
        audio: "generate",
    });
});

test("首尾帧模式使用首尾帧字段，不产生参考图", async () => {
    const { result, requests } = call("tela:video", {
        images: ["https://cdn.example/first.png", "https://cdn.example/last.png"],
        options: { mode: "frames", seconds: "3", generateAudio: false },
    }, () => ({ id: "job-2" }));
    assert.deepEqual(await result, { id: "job-2" });
    const body = requests[0].data!;
    assert.deepEqual(body.refs, []);
    assert.equal(body.firstFrame, "data:image/png;base64,BB==");
    assert.equal(body.lastFrame, "data:image/png;base64,BB==");
    assert.equal(body.audio, "none");
});

test("参考模式把图片、视频、音频按顺序装进 refs", async () => {
    const { result, requests } = call("tela:video", {
        images: ["https://cdn.example/ref.png"],
        videos: ["https://cdn.example/guide.mp4"],
        audios: ["https://cdn.example/voice.mp3"],
        options: { mode: "reference", seconds: "3", generateAudio: false },
    }, () => ({ id: "job-3" }));
    assert.deepEqual(await result, { id: "job-3" });
    const body = requests[0].data!;
    assert.deepEqual(body.refs, [
        { kind: "image", data: "data:image/png;base64,BB==", megapixels: 0.92 },
        { kind: "video", data: "data:image/png;base64,BB==" },
        { kind: "audio", data: "data:image/png;base64,BB==" },
    ]);
    assert.equal(body.audio, "forced");
    assert.equal(body.firstFrame, undefined);
});

test("首尾帧模式拒绝视频参考", async () => {
    const { result } = call("tela:video", {
        images: ["https://cdn.example/first.png"],
        videos: ["https://cdn.example/guide.mp4"],
        options: { mode: "frames", seconds: "3" },
    });
    await assert.rejects(result, /首尾帧模式不支持视频参考/);
});

for (const [name, response, expected] of [
    ["查询仍在上游排队", { status: "pending" }, { status: "pending" }],
    ["查询完成", { status: "completed", url: "/files/abc.mp4" }, { status: "completed", result: { url: "http://127.0.0.1:8766/files/abc.mp4" } }],
    ["查询失败", { status: "failed", message: "显存不足" }, { status: "failed", message: "显存不足" }],
] as const) {
    test(name, async () => {
        const { result, requests } = call("tela:video", { taskId: "job-1" }, () => response);
        assert.deepEqual(await result, expected);
        assert.equal(requests[0].url, "/jobs/job-1");
        assert.equal(requests[0].method, "get");
    });
}

test("桥的错误说明原样抛出", async () => {
    const { result } = call("tela:video", {}, () => {
        throw Object.assign(new Error("Request failed"), { response: { data: { error: "连不上 tela serve" } } });
    });
    await assert.rejects(result, /连不上 tela serve/);
});

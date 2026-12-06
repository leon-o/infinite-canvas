import assert from "node:assert/strict";
import { test } from "node:test";
import { comfyVideoScriptSource } from "../src/model/video-script";

function harness(history: unknown) {
    const calls: { method: string; url: string; data?: unknown }[] = [];
    const utils = {
        toBlob: async () => new Blob(["png"]),
        request: async (config: { method: string; url: string; data?: unknown }) => {
            calls.push(config);
            if (config.url.endsWith("/prompt")) return { prompt_id: "v1" };
            if (config.url.includes("/history/")) return history;
            return {};
        },
    };
    const main = new Function(`${comfyVideoScriptSource}\nreturn main;`)() as (params: unknown) => Promise<unknown>;
    return { calls, main, utils };
}

const modelConfig = {
    workflow: { "6": { class_type: "CLIPTextEncode", inputs: { text: "旧" } } },
    mapping: { "6.text": "prompt" },
    primaryPrompt: "6.text",
    params: [],
    defaults: {},
};
const base = { baseUrl: "http://127.0.0.1:8188", modelConfig, prompt: "一段视频", images: [], options: {}, utils: null as never };

test("首次调用提交任务并返回编号", async () => {
    const { calls, main, utils } = harness({});
    const result = await main({ ...base, utils });
    assert.deepEqual(result, { id: "v1" });
    const sent = calls.find((call) => call.url.endsWith("/prompt"))!.data as { prompt: Record<string, { inputs: Record<string, unknown> }> };
    assert.equal(sent.prompt["6"].inputs.text, "一段视频");
});

test("查询未完成返回 pending，完成后返回视频地址", async () => {
    const pending = harness({});
    assert.deepEqual(await pending.main({ ...base, taskId: "v1", utils: pending.utils }), { status: "pending" });
    const done = harness({ v1: { status: { completed: true, status_str: "success" }, outputs: { "9": { images: [{ filename: "out.mp4", subfolder: "", type: "output" }] } } } });
    assert.deepEqual(await done.main({ ...base, taskId: "v1", utils: done.utils }), { status: "completed", result: { url: "http://127.0.0.1:8188/view?filename=out.mp4&subfolder=&type=output", mimeType: "video/mp4" } });
});

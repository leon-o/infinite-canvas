import assert from "node:assert/strict";
import { test } from "node:test";
import { comfyImageScriptSource } from "../src/model/script";

type Call = { method: string; url: string; data: unknown };

function harness(history: unknown) {
    const calls: Call[] = [];
    const utils = {
        toBlob: async () => new Blob(["png"]),
        sleep: async () => {},
        request: async (config: Call) => {
            calls.push(config);
            if (config.url.endsWith("/upload/image")) return { name: "uploaded.png" };
            if (config.url.endsWith("/prompt")) return { prompt_id: "p1" };
            if (config.url.includes("/history/")) return history;
            return {};
        },
    };
    const main = new Function(`${comfyImageScriptSource}\nreturn main;`)() as (params: unknown) => Promise<string[]>;
    return { calls, main, utils };
}

const workflow = {
    "6": { class_type: "CLIPTextEncode", inputs: { text: "旧正向" } },
    "7": { class_type: "LoadImage", inputs: { image: "旧图.png" } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: 512, height: 768 } },
};
const modelConfig = {
    workflow,
    mapping: { "6.text": "prompt", "7.image": "reference" },
    primaryPrompt: "6.text",
    params: [],
    defaults: { "5.height": 768 },
};

const completed = {
    p1: { status: { completed: true, status_str: "success" }, outputs: { "9": { images: [{ filename: "out.png", subfolder: "", type: "output" }] } } },
};

test("参考图上传后按角色写回，主提示词与参数覆盖工作流原值", async () => {
    const { calls, main, utils } = harness(completed);
    const result = await main({ baseUrl: "http://127.0.0.1:8188/", modelConfig, prompt: "新提示词", images: ["data:image/png;base64,AA=="], options: { params: { "5.width": 1024 } }, signal: undefined, utils });
    assert.equal(calls[0].url, "http://127.0.0.1:8188/upload/image");
    const sent = calls.find((call) => call.url.endsWith("/prompt"))?.data as { prompt: Record<string, { inputs: Record<string, unknown> }> };
    assert.equal(sent.prompt["7"].inputs.image, "uploaded.png");
    assert.equal(sent.prompt["6"].inputs.text, "新提示词");
    assert.equal(sent.prompt["5"].inputs.width, 1024);
    assert.equal(sent.prompt["5"].inputs.height, 768);
    assert.deepEqual(result, ["http://127.0.0.1:8188/view?filename=out.png&subfolder=&type=output"]);
});

test("ComfyUI 报错时抛出可读原因", async () => {
    const { main, utils } = harness({ p1: { status: { completed: true, status_str: "error", messages: { error: "OOM" } }, outputs: {} } });
    await assert.rejects(() => main({ baseUrl: "http://127.0.0.1:8188", modelConfig, prompt: "x", images: [], options: {}, signal: undefined, utils }), /OOM/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeParams, parseModelConfig } from "../src/model/config";
import type { ComfyWorkflow } from "../src/types";

const workflow: ComfyWorkflow = {
    id: "w1",
    name: "测试工作流",
    createdAt: 0,
    mapping: { "6.text": "prompt", "7.text": "prompt" },
    json: {
        "6": { class_type: "CLIPTextEncode", inputs: { text: "正向默认" } },
        "7": { class_type: "CLIPTextEncode", inputs: { text: "负向默认" } },
        "5": { class_type: "EmptyLatentImage", inputs: { width: 512, height: 768 } },
    },
};

test("配置缺少工作流引用时判定无效", () => {
    assert.equal(parseModelConfig({ params: [] }), null);
    assert.equal(parseModelConfig("nope"), null);
    const parsed = parseModelConfig({ workflowId: "w1", primaryPrompt: "6.text" });
    assert.equal(parsed?.workflowId, "w1");
    assert.deepEqual(parsed?.params, []);
    assert.equal(parsed?.primaryPrompt, "6.text");
});

test("参数表排除主提示词，其余提示词与数字输入都成为参数", () => {
    const params = describeParams(workflow, "6.text");
    const byKey = Object.fromEntries(params.map((param) => [param.key, param]));
    assert.equal(byKey["6.text"], undefined);
    assert.equal(byKey["7.text"]?.type, "text");
    assert.equal(byKey["7.text"]?.default, "负向默认");
    assert.equal(byKey["5.width"]?.type, "number");
    assert.equal(byKey["5.width"]?.default, 512);
});

test("未指定主提示词时，所有提示词输入都留在参数表里", () => {
    const keys = describeParams(workflow, undefined).map((param) => param.key);
    assert.deepEqual(keys.sort(), ["5.height", "5.width", "6.text", "7.text"].filter((key) => keys.includes(key)).sort());
    assert.equal(keys.includes("6.text"), true);
});

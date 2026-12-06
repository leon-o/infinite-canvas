import assert from "node:assert/strict";
import { test } from "node:test";
import type { ComfyWorkflow } from "../src/types";
import { inferOutputKind, validateWorkflow } from "../src/lib/workflow";

const workflow: ComfyWorkflow = {
    id: "w2",
    name: "build",
    createdAt: 1,
    mapping: { "11.prompt": "prompt", "12.text": "prompt", "21.image": "reference" },
    json: {
        "11": { class_type: "TextNode", inputs: { prompt: "old", steps: 6, batch_size: 1, seed: 10 } },
        "12": { class_type: "TextNode", inputs: { text: "keep" } },
        "21": { class_type: "ImageNode", inputs: { image: "default.png" } },
        "30": { class_type: "SaveImage", inputs: { images: ["11", 0] } },
    },
};

test("校验拒绝空的/断链的工作流，不硬拒自定义输出节点", () => {
    assert.throws(() => validateWorkflow({}));
    assert.throws(() => validateWorkflow({ "1": { class_type: "X", inputs: { image: ["9", 0] } } }));
    assert.doesNotThrow(() => validateWorkflow({ "1": { class_type: "SaveAnimatedWEBP", inputs: {} } }));
    assert.doesNotThrow(() => validateWorkflow(workflow.json));
});

test("输出类型优先看明显视频节点，其次图片节点，再看上次结果", () => {
    assert.equal(inferOutputKind({ "1": { class_type: "SaveVideo", inputs: {} } }), "video");
    assert.equal(inferOutputKind({ "1": { class_type: "SaveImage", inputs: {} } }), "image");
    assert.equal(inferOutputKind({ "1": { class_type: "CustomSink", inputs: {} } }, "video"), "video");
});

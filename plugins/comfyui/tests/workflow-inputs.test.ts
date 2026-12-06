import assert from "node:assert/strict";
import { test } from "node:test";
import type { ComfyWorkflow } from "../src/types";
import { analyzeWorkflow, sanitizeMapping } from "../src/lib/workflow";

const workflow: ComfyWorkflow = {
    id: "w1",
    name: "custom",
    createdAt: 1,
    json: {
        "11": {
            class_type: "MiniMaxH3ImageConditioning",
            _meta: { title: "Conditioning" },
            inputs: { prompt: "old prompt", style: "soft", steps: 6, enabled: true, clip: ["12", 0] },
        },
        "12": { class_type: "CLIPLoader", inputs: { clip_name: "clip.safetensors" } },
        "21": { class_type: "LoadImage", inputs: { image: "ref.png" } },
    },
    mapping: { "11.prompt": "prompt", "12.clip_name": "prompt", "21.image": "reference" },
};

test("用户角色决定提示词和参考图，不按类名或标题推断", () => {
    const analysis = analyzeWorkflow(workflow);
    assert.deepEqual(analysis.prompts.map((input) => input.key), ["11.prompt", "12.clip_name"]);
    assert.deepEqual(analysis.references.map((input) => input.key), ["21.image"]);
    assert.deepEqual(analysis.params.map((input) => input.key), ["11.style", "11.steps", "11.enabled"]);
    assert.equal(analysis.byKey["11.clip"], undefined);
    assert.equal(analysis.byKey["11.prompt"]?.label, "Conditioning · prompt");
});

test("没有角色映射时所有输入都是参数", () => {
    const analysis = analyzeWorkflow({ ...workflow, mapping: undefined });
    assert.equal(analysis.prompts.length, 0);
    assert.equal(analysis.references.length, 0);
    assert.equal(analysis.params.length, 6);
});

test("工作流修改后清理失效角色 key，新增输入默认参数", () => {
    const stale = { ...workflow, mapping: { "11.prompt": "prompt", "99.missing": "prompt" } } as ComfyWorkflow;
    assert.deepEqual(sanitizeMapping(stale), { "11.prompt": "prompt" });
    const analysis = analyzeWorkflow(stale);
    assert.deepEqual(analysis.params.map((input) => input.key), ["11.style", "11.steps", "11.enabled", "12.clip_name", "21.image"]);
});

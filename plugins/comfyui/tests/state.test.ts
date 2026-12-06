import assert from "node:assert/strict";
import { test } from "node:test";
import { getComfyState, updateWorkflowMapping } from "../src/state";

test("角色映射只更新目标工作流并保留 JSON", async () => {
    const state = { workflows: [{ id: "w", name: "W", json: { "1": { class_type: "X", inputs: {} } }, createdAt: 1 }] };
    const storage = {
        async get() { return structuredClone(state.workflows); },
        async set(_key: string, value: typeof state.workflows) { state.workflows = structuredClone(value); },
    };
    const updated = await updateWorkflowMapping(storage as never, "w", { "1.prompt": "prompt" });
    assert.deepEqual(updated.mapping, { "1.prompt": "prompt" });
    assert.deepEqual(state.workflows[0].json, { "1": { class_type: "X", inputs: {} } });
    assert.ok(updated.updatedAt);
    assert.deepEqual(getComfyState().workflows[0]?.mapping, { "1.prompt": "prompt" });
});

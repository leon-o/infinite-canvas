import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeObjectInfo } from "../src/lib/object-info";

test("节点定义摘要按关键词过滤，只保留输入/输出名和默认值", () => {
    const summary = summarizeObjectInfo({
        SaveImage: {
            display_name: "Save Image",
            category: "image",
            input: { required: { images: ["IMAGE"], filename_prefix: ["STRING", { default: "ComfyUI" }] }, optional: {} },
            output: ["IMAGE"],
        },
        KSampler: { display_name: "KSampler", category: "sampling", input: { required: { seed: ["INT"] } }, output: ["LATENT"] },
    }, "save", 10);
    assert.equal(summary.length, 1);
    assert.equal(summary[0].classType, "SaveImage");
    assert.deepEqual(summary[0].inputs.map((input) => input.name), ["images", "filename_prefix"]);
    assert.equal(summary[0].inputs[1].defaultValue, "ComfyUI");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { patchWorkflow } from "../src/lib/workflow-patch";

test("patch 支持 set/add/connect/remove，删除节点时清理引用", () => {
    const input = {
        "1": { class_type: "Text", inputs: { text: "hi" } },
        "2": { class_type: "Image", inputs: { image: "a.png" } },
    };
    const next = patchWorkflow(input, [
        { op: "set_input", nodeId: "1", input: "text", value: "changed" },
        { op: "add_node", nodeId: "3", classType: "Save", inputs: {} },
        { op: "connect", nodeId: "3", input: "images", sourceNodeId: "2", output: 0 },
    ]);
    assert.equal(next["1"].inputs?.text, "changed");
    assert.deepEqual(next["3"].inputs?.images, ["2", 0]);
    const removed = patchWorkflow(next, [{ op: "remove_node", nodeId: "2" }]);
    assert.equal(removed["2"], undefined);
    assert.equal(removed["3"].inputs?.images, undefined);
});

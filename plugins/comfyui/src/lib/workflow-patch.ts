import type { WorkflowJson } from "../types";
import { validateWorkflow } from "./workflow";

export type WorkflowPatch =
    | { op: "set_input"; nodeId: string; input: string; value: string | number | boolean }
    | { op: "add_node"; nodeId: string; classType: string; inputs?: Record<string, unknown>; title?: string }
    | { op: "remove_node"; nodeId: string }
    | { op: "connect"; nodeId: string; input: string; sourceNodeId: string; output?: number }
    | { op: "disconnect"; nodeId: string; input: string };

export function patchWorkflow(input: WorkflowJson, patches: WorkflowPatch[]): WorkflowJson {
    const next = structuredClone(input) as WorkflowJson;
    for (const patch of patches) {
        if (patch.op === "add_node") {
            if (next[patch.nodeId]) throw new Error(`节点 ${patch.nodeId} 已存在。`);
            if (!patch.classType.trim()) throw new Error("新节点缺少 class_type。");
            next[patch.nodeId] = {
                class_type: patch.classType,
                inputs: { ...(patch.inputs ?? {}) },
                ...(patch.title ? { _meta: { title: patch.title } } : {}),
            };
            continue;
        }
        const node = next[patch.nodeId];
        if (!node?.inputs) throw new Error(`节点 ${patch.nodeId} 不存在。`);
        if (patch.op === "set_input") {
            node.inputs[patch.input] = patch.value;
        } else if (patch.op === "remove_node") {
            delete next[patch.nodeId];
            for (const target of Object.values(next)) {
                if (!target.inputs) continue;
                for (const [name, value] of Object.entries(target.inputs)) {
                    if (Array.isArray(value) && value[0] === patch.nodeId) delete target.inputs[name];
                }
            }
        } else if (patch.op === "connect") {
            if (!next[patch.sourceNodeId]) throw new Error(`源节点 ${patch.sourceNodeId} 不存在。`);
            node.inputs[patch.input] = [patch.sourceNodeId, patch.output ?? 0];
        } else if (patch.op === "disconnect") {
            delete node.inputs[patch.input];
        }
    }
    validateWorkflow(next);
    return next;
}

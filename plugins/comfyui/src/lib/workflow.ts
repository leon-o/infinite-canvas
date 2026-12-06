import type { ComfyWorkflow, WorkflowAnalysis, WorkflowInput, WorkflowJson, WorkflowMapping } from "../types";

export type { WorkflowAnalysis, WorkflowInput, WorkflowJson, WorkflowMapping, WorkflowNode } from "../types";

const PARAM_MARK = /^\s*\[(?:param|参数)\]\s*/i;
const VIDEO_OUTPUT = /(?:SaveVideo|SaveWEBM|SaveAnimatedWEBP|VHS_VideoCombine|VideoCombine|SaveAnimatedPNG)/i;
const IMAGE_OUTPUT = /(?:SaveImage|PreviewImage|SaveAnimatedPNG)/i;

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPrimitive(value: unknown): value is string | number | boolean {
    return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

export function parseWorkflow(text: string): WorkflowJson {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error("JSON 解析失败，请确认文件是有效的 ComfyUI API 工作流。");
    }
    if (!isRecord(parsed)) throw new Error("工作流 JSON 必须是对象。");
    if (Array.isArray(parsed.nodes) || Array.isArray(parsed.links)) {
        throw new Error("这是 ComfyUI 界面格式，请在 ComfyUI 里用「工作流 → 导出 → 导出 API」保存。");
    }
    const entries = Object.entries(parsed);
    if (!entries.length || entries.some(([, node]) => !isRecord(node) || typeof node.class_type !== "string" || !isRecord(node.inputs))) {
        throw new Error("不是可执行的 API 工作流：每个节点需要 class_type 和 inputs。");
    }
    return parsed as WorkflowJson;
}

export function workflowInputLabel(input: WorkflowInput) {
    return `${input.nodeTitle || input.classType} · ${input.inputName}`;
}

export function workflowInputs(workflow: WorkflowJson): WorkflowInput[] {
    const inputs: WorkflowInput[] = [];
    for (const [nodeId, node] of Object.entries(workflow)) {
        if (!isRecord(node) || !isRecord(node.inputs)) continue;
        const classType = typeof node.class_type === "string" ? node.class_type : "";
        const rawTitle = typeof node._meta?.title === "string" ? node._meta.title.trim() : "";
        const nodeTitle = rawTitle.replace(PARAM_MARK, "").trim();
        for (const [inputName, value] of Object.entries(node.inputs)) {
            if (!isPrimitive(value)) continue;
            const type = typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
            inputs.push({
                key: `${nodeId}.${inputName}`,
                nodeId,
                inputName,
                classType,
                nodeTitle,
                label: `${nodeTitle || classType} · ${inputName}`,
                type,
                value,
            });
        }
    }
    return inputs;
}

export function sanitizeMapping(workflow: ComfyWorkflow): WorkflowMapping {
    const stringKeys = new Set(workflowInputs(workflow.json).filter((input) => input.type === "string").map((input) => input.key));
    const mapping: WorkflowMapping = {};
    for (const [key, role] of Object.entries(workflow.mapping ?? {})) {
        if (stringKeys.has(key) && (role === "prompt" || role === "reference")) mapping[key] = role;
    }
    return mapping;
}

export function analyzeWorkflow(workflow: ComfyWorkflow): WorkflowAnalysis {
    const inputs = workflowInputs(workflow.json);
    const mapping = sanitizeMapping(workflow);
    const byKey = Object.fromEntries(inputs.map((input) => [input.key, input]));
    const prompts: WorkflowInput[] = [];
    const references: WorkflowInput[] = [];
    const params: WorkflowInput[] = [];
    for (const input of inputs) {
        const role = mapping[input.key];
        if (role === "prompt") prompts.push(input);
        else if (role === "reference") references.push(input);
        else params.push(input);
    }
    return {
        inputs,
        byKey,
        prompts,
        references,
        params,
    };
}

export function validateWorkflow(json: WorkflowJson): void {
    if (!isRecord(json) || !Object.keys(json).length) throw new Error("工作流不能为空。");
    for (const [nodeId, node] of Object.entries(json)) {
        if (!isRecord(node) || typeof node.class_type !== "string" || !node.class_type.trim() || !isRecord(node.inputs)) {
            throw new Error(`节点 ${nodeId} 缺少 class_type 或 inputs。`);
        }
        for (const [inputName, value] of Object.entries(node.inputs)) {
            if (!Array.isArray(value)) continue;
            const [sourceId, outputIndex] = value;
            if (typeof sourceId !== "string" || !Number.isInteger(outputIndex) || outputIndex < 0) {
                throw new Error(`节点 ${nodeId}.${inputName} 的连线格式无效。`);
            }
            if (!isRecord(json[sourceId])) throw new Error(`节点 ${nodeId}.${inputName} 引用了不存在的节点 ${sourceId}。`);
        }
    }
}

export function inferOutputKind(json: WorkflowJson, previous?: "image" | "video"): "image" | "video" {
    const types = Object.values(json).map((node) => (typeof node?.class_type === "string" ? node.class_type : ""));
    if (types.some((type) => VIDEO_OUTPUT.test(type))) return "video";
    if (types.some((type) => IMAGE_OUTPUT.test(type))) return "image";
    return previous ?? "image";
}

export function summarizeWorkflow(workflow: ComfyWorkflow) {
    const analysis = analyzeWorkflow(workflow);
    return {
        id: workflow.id,
        name: workflow.name,
        imageInputs: analysis.references.length,
        params: analysis.params.map((input) => ({ key: input.key, label: input.label, type: input.type, value: input.value })),
    };
}

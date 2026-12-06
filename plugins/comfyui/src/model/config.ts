import type { CallScriptParam } from "@infinite-canvas/shared/models";
import type { ComfyWorkflow, WorkflowMapping } from "../types";
import { analyzeWorkflow, workflowInputLabel } from "../lib/workflow";

/** 渠道模型的 ComfyUI 配置；工作流本身仍按 workfloaId 引用插件库。 */
export type ComfyModelConfig = {
    workflowId: string;
    mapping: WorkflowMapping;
    primaryPrompt: string;
    params: CallScriptParam[];
    defaults: Record<string, unknown>;
};

function paramType(type: string): CallScriptParam["type"] {
    return type === "number" ? "number" : type === "boolean" ? "boolean" : "text";
}

/** 编辑器存下来的配置；缺工作流引用时判定无效。 */
export function parseModelConfig(value: unknown): ComfyModelConfig | null {
    if (!value || typeof value !== "object") return null;
    const config = value as Partial<ComfyModelConfig>;
    if (typeof config.workflowId !== "string" || !config.workflowId) return null;
    return {
        workflowId: config.workflowId,
        mapping: config.mapping && typeof config.mapping === "object" ? config.mapping : {},
        primaryPrompt: typeof config.primaryPrompt === "string" ? config.primaryPrompt : "",
        params: Array.isArray(config.params) ? config.params : [],
        defaults: config.defaults && typeof config.defaults === "object" ? config.defaults : {},
    };
}

/** 除主提示词之外的可填输入：其余提示词与未被标记的字符串、数字、布尔输入。 */
export function describeParams(workflow: ComfyWorkflow, primaryPrompt?: string): CallScriptParam[] {
    const analysis = analyzeWorkflow(workflow);
    return [...analysis.prompts, ...analysis.params]
        .filter((input) => input.key !== primaryPrompt)
        .map((input) => ({ key: input.key, label: workflowInputLabel(input), type: paramType(input.type), default: input.value }));
}

import { z } from "zod";
import { defineCommand, type PluginAgentTool, type PluginCommand } from "@infinite-canvas/plugin-sdk";
import { requirePluginContext } from "../plugin-context";
import { getComfyState, loadComfyState, saveComfyWorkflows, updateWorkflowMapping } from "../state";
import { analyzeWorkflow, inferOutputKind, sanitizeMapping, summarizeWorkflow, validateWorkflow } from "../lib/workflow";
import { patchWorkflow, type WorkflowPatch } from "../lib/workflow-patch";
import { createComfyRequest } from "../lib/comfy-client";
import { newId } from "../lib/id";
import { summarizeObjectInfo } from "../lib/object-info";
import type { ComfyWorkflow, WorkflowJson, WorkflowMapping } from "../types";

const primitive = z.union([z.string(), z.number(), z.boolean()]);
const workflowMapping = z.record(z.enum(["prompt", "reference"]));
const workflowJson = z.record(z.unknown());
const patchSchema = z.discriminatedUnion("op", [
    z.object({ op: z.literal("set_input"), nodeId: z.string(), input: z.string(), value: primitive }).strict(),
    z.object({ op: z.literal("add_node"), nodeId: z.string(), classType: z.string(), inputs: z.record(z.unknown()).optional(), title: z.string().optional() }).strict(),
    z.object({ op: z.literal("remove_node"), nodeId: z.string() }).strict(),
    z.object({ op: z.literal("connect"), nodeId: z.string(), input: z.string(), sourceNodeId: z.string(), output: z.number().int().min(0).optional() }).strict(),
    z.object({ op: z.literal("disconnect"), nodeId: z.string(), input: z.string() }).strict(),
]);

const workflowView = z.object({
    id: z.string(),
    name: z.string(),
    mapping: workflowMapping,
    workflow: workflowJson,
    inputs: z.array(z.object({
        key: z.string(),
        label: z.string(),
        type: z.enum(["string", "number", "boolean"]),
        value: primitive,
        role: z.enum(["prompt", "reference", "param"]),
    })),
    outputKind: z.enum(["image", "video"]),
});

const workflowSummary = z.object({
    id: z.string(),
    name: z.string(),
    imageInputs: z.number().int(),
    params: z.array(z.object({
        key: z.string(),
        label: z.string(),
        type: z.enum(["string", "number", "boolean"]),
        value: primitive,
    })),
});

export const listWorkflows = defineCommand({
    id: "comfyui:list-workflows",
    scope: "workspace",
    input: z.object({}).strict(),
    output: z.object({ workflows: z.array(workflowSummary) }),
});
export const getWorkflow = defineCommand({
    id: "comfyui:get-workflow",
    scope: "workspace",
    input: z.object({ workflowId: z.string() }).strict(),
    output: z.object({ workflow: workflowView }),
});
export const saveWorkflow = defineCommand({
    id: "comfyui:save-workflow",
    scope: "workspace",
    input: z.object({ workflowId: z.string().optional(), name: z.string().min(1), workflow: workflowJson, mapping: workflowMapping.optional() }).strict(),
    output: z.object({ workflowId: z.string() }),
});
export const patchWorkflowCommand = defineCommand({
    id: "comfyui:patch-workflow",
    scope: "workspace",
    input: z.object({ workflowId: z.string(), patches: z.array(patchSchema).min(1) }).strict(),
    output: z.object({ workflowId: z.string(), mapping: workflowMapping }),
});
export const setInputRoles = defineCommand({
    id: "comfyui:set-input-roles",
    scope: "workspace",
    input: z.object({ workflowId: z.string(), roles: z.record(z.enum(["prompt", "reference", "param"])) }).strict(),
    output: z.object({ workflowId: z.string(), mapping: workflowMapping }),
});
export const findNodeTypes = defineCommand({
    id: "comfyui:find-node-types",
    scope: "workspace",
    input: z.object({ keyword: z.string().optional(), limit: z.number().int().min(1).max(30).optional() }).strict(),
    output: z.object({ types: z.array(z.object({
        classType: z.string(),
        displayName: z.string(),
        category: z.string(),
        inputs: z.array(z.object({ name: z.string(), type: z.string(), defaultValue: primitive.optional() })),
        outputs: z.array(z.object({ name: z.string(), type: z.string() })),
    })) }),
});
function view(workflow: ComfyWorkflow) {
    const analysis = analyzeWorkflow(workflow);
    const mapping = sanitizeMapping(workflow);
    return {
        id: workflow.id,
        name: workflow.name,
        mapping,
        workflow: workflow.json,
        inputs: analysis.inputs.map((input) => ({
            key: input.key,
            label: input.label,
            type: input.type,
            value: input.value,
            role: mapping[input.key] ?? "param",
        })),
        outputKind: inferOutputKind(workflow.json),
    };
}

export const listCommand: PluginCommand<z.infer<typeof listWorkflows.input>, z.infer<typeof listWorkflows.output>> = {
    command: listWorkflows,
    title: "列出 ComfyUI 工作流",
    locations: [],
    run: async () => {
        const plugin = requirePluginContext();
        await loadComfyState(plugin.storage);
        return { workflows: getComfyState().workflows.map(summarizeWorkflow) };
    },
};

export const getWorkflowCommand: PluginCommand<z.infer<typeof getWorkflow.input>, z.infer<typeof getWorkflow.output>> = {
    command: getWorkflow,
    title: "读取 ComfyUI 工作流",
    locations: [],
    run: async (input) => {
        const plugin = requirePluginContext();
        await loadComfyState(plugin.storage);
        const workflow = getComfyState().workflows.find((item) => item.id === input.workflowId);
        if (!workflow) throw new Error("工作流不存在。");
        return { workflow: view(workflow) };
    },
};

export const saveWorkflowCommand: PluginCommand<z.infer<typeof saveWorkflow.input>, z.infer<typeof saveWorkflow.output>> = {
    command: saveWorkflow,
    title: "保存 ComfyUI 工作流",
    locations: [],
    run: async (input) => {
        const plugin = requirePluginContext();
        await loadComfyState(plugin.storage);
        const state = getComfyState();
        const current = input.workflowId ? state.workflows.find((item) => item.id === input.workflowId) : undefined;
        if (input.workflowId && !current) throw new Error("工作流不存在。");
        const json = input.workflow as WorkflowJson;
        validateWorkflow(json);
        const id = current?.id ?? newId();
        const workflow: ComfyWorkflow = {
            id,
            name: input.name.trim(),
            json,
            createdAt: current?.createdAt ?? Date.now(),
            updatedAt: Date.now(),
            mapping: (input.mapping ?? current?.mapping) as WorkflowMapping | undefined,
        };
        workflow.mapping = sanitizeMapping(workflow);
        await saveComfyWorkflows(plugin.storage, current ? state.workflows.map((item) => item.id === id ? workflow : item) : [...state.workflows, workflow]);
        return { workflowId: id };
    },
};

export const patchWorkflowCommandImpl: PluginCommand<z.infer<typeof patchWorkflowCommand.input>, z.infer<typeof patchWorkflowCommand.output>> = {
    command: patchWorkflowCommand,
    title: "修改 ComfyUI 工作流",
    locations: [],
    run: async (input) => {
        const plugin = requirePluginContext();
        await loadComfyState(plugin.storage);
        const state = getComfyState();
        const current = state.workflows.find((item) => item.id === input.workflowId);
        if (!current) throw new Error("工作流不存在。");
        const json = patchWorkflow(current.json, input.patches as WorkflowPatch[]);
        const workflow: ComfyWorkflow = { ...current, json, updatedAt: Date.now() };
        workflow.mapping = sanitizeMapping(workflow);
        await saveComfyWorkflows(plugin.storage, state.workflows.map((item) => item.id === workflow.id ? workflow : item));
        return { workflowId: workflow.id, mapping: workflow.mapping ?? {} };
    },
};

export const setInputRolesCommand: PluginCommand<z.infer<typeof setInputRoles.input>, z.infer<typeof setInputRoles.output>> = {
    command: setInputRoles,
    title: "设置 ComfyUI 输入角色",
    locations: [],
    run: async (input) => {
        const plugin = requirePluginContext();
        await loadComfyState(plugin.storage);
        const workflow = getComfyState().workflows.find((item) => item.id === input.workflowId);
        if (!workflow) throw new Error("工作流不存在。");
        const analysis = analyzeWorkflow(workflow);
        const mapping: WorkflowMapping = sanitizeMapping(workflow);
        for (const [key, role] of Object.entries(input.roles)) {
            const found = analysis.byKey[key];
            if (!found || found.type !== "string") throw new Error(`输入 ${key} 不是字符串，不能设置提示词或参考图角色。`);
            if (role === "param") delete mapping[key];
            else mapping[key] = role;
        }
        const updated = await updateWorkflowMapping(plugin.storage, workflow.id, mapping);
        return { workflowId: updated.id, mapping: sanitizeMapping(updated) };
    },
};

let objectInfoCache: { at: number; data: unknown } | null = null;

export const findNodeTypesCommand: PluginCommand<z.infer<typeof findNodeTypes.input>, z.infer<typeof findNodeTypes.output>> = {
    command: findNodeTypes,
    title: "查找 ComfyUI 节点类型",
    locations: [],
    run: async (input, context) => {
        const plugin = requirePluginContext();
        await loadComfyState(plugin.storage);
        if (!objectInfoCache || Date.now() - objectInfoCache.at > 5 * 60 * 1000) {
            const request = createComfyRequest(getComfyState().settings);
            const response = await request("/object_info", { signal: context.signal });
            if (!response.ok) throw new Error(`读取 ComfyUI 节点列表失败（HTTP ${response.status}）。`);
            objectInfoCache = { at: Date.now(), data: await response.json() };
        }
        return { types: summarizeObjectInfo(objectInfoCache.data, input.keyword ?? "", input.limit ?? 20) };
    },
};

export const listTool: PluginAgentTool<z.infer<typeof listWorkflows.input>, z.infer<typeof listWorkflows.output>> = {
    command: listWorkflows,
    readOnly: true,
    description: "列出已导入的 ComfyUI 工作流、参数和参考图输入数量。",
};
export const getWorkflowTool: PluginAgentTool<z.infer<typeof getWorkflow.input>, z.infer<typeof getWorkflow.output>> = {
    command: getWorkflow,
    readOnly: true,
    description: "读取一个 ComfyUI 工作流的输入 key、当前角色和输出类型。修改前先读它。",
};
export const saveWorkflowTool: PluginAgentTool<z.infer<typeof saveWorkflow.input>, z.infer<typeof saveWorkflow.output>> = {
    command: saveWorkflow,
    description: "保存 API 格式 ComfyUI 工作流；workflow 必须是节点 id 到 {class_type, inputs} 的对象。新工作流不传 workflowId。",
};
export const patchWorkflowTool: PluginAgentTool<z.infer<typeof patchWorkflowCommand.input>, z.infer<typeof patchWorkflowCommand.output>> = {
    command: patchWorkflowCommand,
    description: "用 set_input/add_node/remove_node/connect/disconnect 修改工作流，自动校验连线并清理失效角色。",
};
export const setInputRolesTool: PluginAgentTool<z.infer<typeof setInputRoles.input>, z.infer<typeof setInputRoles.output>> = {
    command: setInputRoles,
    description: "设置工作流输入角色：prompt/参考图/param。只能作用于字符串输入，param 会移除角色。",
};
export const findNodeTypesTool: PluginAgentTool<z.infer<typeof findNodeTypes.input>, z.infer<typeof findNodeTypes.output>> = {
    command: findNodeTypes,
    readOnly: true,
    description: "查询 ComfyUI 可用节点类型、输入和输出，用于构造或修改工作流。",
};

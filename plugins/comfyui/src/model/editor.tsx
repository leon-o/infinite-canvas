import { useMemo } from "react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { modelConfigEditors } from "@infinite-canvas/plugin-sdk/builtin";
import { contribute } from "@infinite-canvas/plugin-sdk";
import { analyzeWorkflow, sanitizeMapping, workflowInputLabel } from "../lib/workflow";
import { getComfyState, useComfyState } from "../state";
import { requirePluginContext } from "../plugin-context";
import { describeParams, parseModelConfig, type ComfyModelConfig } from "./config";

const roles = ["prompt", "reference", "param"] as const;
const roleLabels = { prompt: "提示词", reference: "参考图", param: "参数" };

function ComfyModelEditor({ value, onChange }: { value: unknown; onChange: (next: unknown) => void }) {
    // 设置页渲染时插件上下文可能还没建立，主题取不到就交给宿主样式。
    const theme = (() => { try { return requirePluginContext().theme; } catch { return null; } })();
    const { workflows } = useComfyState();
    const config = parseModelConfig(value);
    const workflow = workflows.find((item) => item.id === config?.workflowId);
    const analysis = useMemo(() => (workflow ? analyzeWorkflow(workflow) : null), [workflow]);

    const save = (next: ComfyModelConfig) => onChange(next);

    const pickWorkflow = (workflowId: string) => {
        const target = workflows.find((item) => item.id === workflowId);
        if (!target) return;
        const mapping = sanitizeMapping(target);
        const primary = Object.keys(mapping).find((key) => mapping[key] === "prompt") ?? "";
        save({ workflowId, mapping, primaryPrompt: primary, params: describeParams(target, primary), defaults: {} });
    };

    const setRole = (key: string, role: "prompt" | "reference" | "") => {
        if (!config) return;
        const mapping = { ...config.mapping };
        if (!role || mapping[key] === role) delete mapping[key];
        else mapping[key] = role;
        const primaryPrompt = mapping[config.primaryPrompt] === "prompt" ? config.primaryPrompt : Object.keys(mapping).find((item) => mapping[item] === "prompt") ?? "";
        save({ ...config, mapping, primaryPrompt, params: workflow ? describeParams(workflow, primaryPrompt) : config.params });
    };

    return (
        <div className="space-y-3 text-xs" style={{ color: theme?.node?.text }}>
            <div className="flex items-center gap-2">
                <span className="w-16 shrink-0" style={{ color: theme?.node?.muted }}>工作流</span>
                <select className="min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1.5" style={{ borderColor: theme?.toolbar?.border, color: theme?.node?.text }} value={config?.workflowId ?? ""} onChange={(event) => pickWorkflow(event.target.value)}>
                    <option value="">选择工作流</option>
                    {workflows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
            </div>
            {config && !workflow ? <div style={{ color: theme?.node?.muted }}>引用的工作流已不存在，请重新选择。</div> : null}
            {analysis ? <div className="space-y-2">
                <div style={{ color: theme?.node?.muted }}>把输入标成提示词或参考图，其余按参数在生成时填写。</div>
                {analysis.inputs.map((input) => {
                    const role = config?.mapping[input.key];
                    return <div key={input.key} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate" title={workflowInputLabel(input)}>{workflowInputLabel(input)}</span>
                        <span className="flex gap-1">
                            {roles.map((item) => <Button key={item} type="button" size="xs" variant={item === "param" ? (role ? "ghost" : "secondary") : role === item ? "secondary" : "ghost"} onClick={() => setRole(input.key, item === "param" ? "" : item)}>{roleLabels[item]}</Button>)}
                        </span>
                        {role === "prompt" ? <input type="radio" aria-label="设为主提示词" checked={config?.primaryPrompt === input.key} onChange={() => config && save({ ...config, primaryPrompt: input.key, params: describeParams(workflow!, input.key) })} /> : null}
                    </div>;
                })}
            </div> : null}
        </div>
    );
}

/** 调用前把工作流引用换成脚本能直接打补丁的 JSON。 */
async function resolveModelConfig(value: unknown) {
    const config = parseModelConfig(value);
    if (!config) throw new Error("ComfyUI 模型还没有配置工作流。");
    const { workflows } = getComfyState();
    const workflow = workflows.find((item) => item.id === config.workflowId);
    if (!workflow) throw new Error("ComfyUI 工作流已不存在，请重新绑定。");
    return { workflow: workflow.json, mapping: config.mapping, primaryPrompt: config.primaryPrompt, params: config.params, defaults: config.defaults };
}

const editor = { Content: ComfyModelEditor, resolve: resolveModelConfig };

export const comfyImageModelEditor = contribute(modelConfigEditors, {
    id: "comfyui:workflow-image-config",
    value: { ...editor, scriptId: "comfyui:workflow-image" },
});

export const comfyVideoModelEditor = contribute(modelConfigEditors, {
    id: "comfyui:workflow-video-config",
    value: { ...editor, scriptId: "comfyui:workflow-video" },
});

import { findGroupModel, resolveModelRequestConfig, type AiConfig } from "@workbench/stores/use-config-store";
import { modelConfigEditors } from "@infinite-canvas/plugin-sdk/builtin";
import { pluginRegistry, workspaceBinding } from "@workbench/lib/plugins/registry";
import { ModelExecutionError } from "@infinite-canvas/shared/model-http";

/** 调用前解析模型配置里的引用；没有解析钩子时原样返回。 */
export async function resolveModelCall(config: AiConfig, model: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const call = resolveModelRequestConfig(config, model);
    const editor = pluginRegistry.query(modelConfigEditors, workspaceBinding).find((entry) => entry.value.scriptId === call.scriptId);
    const resolve = editor?.value.resolve;
    if (!editor || !resolve) return call;
    const capability = findGroupModel(config, model)!.model!.capability;
    try {
        const modelConfig = await pluginRegistry.track(editor, () => resolve(call.modelConfig, { model: call.model, capability }));
        signal?.throwIfAborted();
        return { ...call, modelConfig };
    } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof ModelExecutionError || error instanceof DOMException && error.name === "AbortError") throw error;
        const detail = error instanceof Error ? error.message : typeof error === "string" ? error : undefined;
        throw new ModelExecutionError("MODEL_CONFIG_MISSING", detail || undefined);
    }
}

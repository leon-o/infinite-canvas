import type { AiConfig } from "@workbench/stores/use-config-store";
import { channelModelScriptId, findGroupModel } from "@workbench/stores/use-config-store";
import { listCallScripts } from "@workbench/stores/use-call-script-store";
import type { CallScript, CallScriptParam } from "@infinite-canvas/shared/models";

const paramTypes = ["text", "number", "boolean", "select"] as const;

function isParam(value: unknown): value is CallScriptParam {
    if (!value || typeof value !== "object") return false;
    const param = value as CallScriptParam;
    return typeof param.key === "string" && !!param.key && typeof param.label === "string" && paramTypes.includes(param.type);
}

/** 模型配置里的声明优先，其次才是脚本的静态声明；同名键只保留第一条。 */
export function resolveParams(script: CallScript | undefined, modelConfig: unknown): CallScriptParam[] {
    const configured = modelConfig && typeof modelConfig === "object" ? (modelConfig as { params?: unknown }).params : undefined;
    const declared = Array.isArray(configured) ? configured.filter(isParam) : script?.params ?? [];
    const seen = new Set<string>();
    return declared.filter((param) => (seen.has(param.key) ? false : (seen.add(param.key), true)));
}

/** 只保留声明里出现、且用户填过或有默认值的值；都没有时交给脚本自己的默认值。 */
export function pickParamValues(params: CallScriptParam[], values: Record<string, unknown> | undefined) {
    const picked: Record<string, unknown> = {};
    for (const param of params) {
        const value = values?.[param.key] ?? param.default;
        if (value !== undefined && value !== "") picked[param.key] = value;
    }
    return picked;
}

/** 按当前选中的模型找出它绑定脚本声明的参数。 */
export function paramsForModel(config: AiConfig, model: string): CallScriptParam[] {
    const found = findGroupModel(config, model);
    if (!found?.model) return [];
    const scriptId = channelModelScriptId(found.model, found.channel.kind);
    return resolveParams(listCallScripts().find((item) => item.id === scriptId), found.model.config);
}

import { contribute } from "@infinite-canvas/plugin-sdk";
import { channelTypes, type ChannelTypeModel } from "@infinite-canvas/plugin-sdk/builtin";
import type { ModelChannel } from "@infinite-canvas/shared/channels";
import type { PluginStorage } from "@infinite-canvas/shared/plugins";
import { getComfyState, loadComfyState } from "../state";
import { analyzeWorkflow, inferOutputKind, sanitizeMapping } from "../lib/workflow";
import { describeParams } from "./config";

/** 连接设置：只保留地址，工作流来自插件自己的工作流库。 */
function ComfyChannelContent({ channel, onChange }: { channel: ModelChannel; onChange: (next: ModelChannel) => void }) {
    return <div className="grid gap-2 text-xs">
        <label className="grid gap-1.5">
            <span className="font-medium">ComfyUI 地址</span>
            <input
                className="settings-network-field rounded-md border px-2 py-1.5"
                aria-label="ComfyUI 地址"
                value={channel.baseUrl}
                placeholder="http://127.0.0.1:8188"
                onChange={(event) => onChange({ ...channel, baseUrl: event.currentTarget.value })}
            />
        </label>
        <p className="text-(--channel-secondary)">工作流在「设置 → 插件 → ComfyUI」里导入；勾选下面的工作流即可作为模型使用，提示词与参数在模型行点「配置」调整。</p>
    </div>;
}

/** 工作流即模型：名称用工作流名，配置直接给出默认绑定。 */
async function listModels(_channel: ModelChannel, ctx: { signal: AbortSignal; storage: PluginStorage }): Promise<ChannelTypeModel[]> {
    await loadComfyState(ctx.storage);
    const { workflows, error } = getComfyState();
    if (error) throw new Error(error);
    return workflows.map((workflow) => {
        const mapping = sanitizeMapping(workflow);
        const primaryPrompt = Object.keys(mapping).find((key) => mapping[key] === "prompt") ?? "";
        const capability = inferOutputKind(workflow.json);
        return {
            name: workflow.name,
            label: `${workflow.name} · ${analyzeWorkflow(workflow).inputs.length} 个输入`,
            capability,
            scriptId: `comfyui:workflow-${capability}`,
            config: { workflowId: workflow.id, mapping, primaryPrompt, params: describeParams(workflow, primaryPrompt), defaults: {} },
        };
    });
}

export const comfyChannelType = contribute(channelTypes, {
    id: "comfyui:channel",
    value: { id: "comfyui", title: "ComfyUI", Content: ComfyChannelContent, listModels },
});

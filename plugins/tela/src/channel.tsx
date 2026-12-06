import { contribute } from "@infinite-canvas/plugin-sdk";
import { channelTypes, type ChannelTypeModel } from "@infinite-canvas/plugin-sdk/builtin";
import type { ModelChannel } from "@infinite-canvas/shared/channels";

/** 连接设置：桥地址，模型来自桥暴露的 presets。 */
function TelaChannelContent({ channel, onChange }: { channel: ModelChannel; onChange: (next: ModelChannel) => void }) {
    return <div className="grid gap-2 text-xs">
        <label className="grid gap-1.5">
            <span className="font-medium">tela-bridge 地址</span>
            <input
                className="settings-network-field rounded-md border px-2 py-1.5"
                aria-label="tela-bridge 地址"
                value={channel.baseUrl}
                placeholder="http://127.0.0.1:8766"
                onChange={(event) => onChange({ ...channel, baseUrl: event.currentTarget.value })}
            />
        </label>
        <p className="text-(--channel-secondary)">桥会按模型自动拉起 tela serve；勾选下面的 preset 即可作为模型使用。</p>
    </div>;
}

/** 桥能识别 checkpoint 用途时预选调用方式。 */
async function listModels(channel: ModelChannel, ctx: { signal: AbortSignal }): Promise<ChannelTypeModel[]> {
    const base = channel.baseUrl.trim().replace(/\/+$/, "");
    if (!base) throw new Error("先填写 tela-bridge 地址。");
    const response = await fetch(`${base}/presets`, { signal: ctx.signal });
    if (!response.ok) throw new Error(`桥没有返回 preset 列表（HTTP ${response.status}）。`);
    const body = (await response.json()) as { presets?: { name: string; label?: string; capability?: "image" | "video" }[] };
    return (body.presets ?? []).map(({ name, label, capability }) => ({
        name, label, capability, scriptId: capability ? `tela:${capability}` : undefined,
    }));
}

export const telaChannelType = contribute(channelTypes, {
    id: "tela:channel",
    value: { id: "tela", title: "Tela 本地引擎", Content: TelaChannelContent, listModels },
});

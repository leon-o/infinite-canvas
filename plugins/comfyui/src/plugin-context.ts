import type { PluginContext } from "@infinite-canvas/plugin-sdk";

let current: PluginContext | null = null;

export function setPluginContext(ctx: PluginContext | null) {
    current = ctx;
}

export function requirePluginContext() {
    if (!current) throw new Error("ComfyUI 插件尚未初始化。");
    return current;
}

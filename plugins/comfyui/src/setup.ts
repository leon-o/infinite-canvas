import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { setPluginContext } from "./plugin-context";
import { loadComfyState } from "./state";

export function setup(ctx: PluginContext) {
    setPluginContext(ctx);
    ctx.onDispose(() => setPluginContext(null));
    return loadComfyState(ctx.storage);
}

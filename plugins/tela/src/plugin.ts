import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { callScripts } from "@infinite-canvas/plugin-sdk/builtin";
import { telaChannelType } from "./channel";
import { pluginScriptValue, telaScripts } from "./scripts";

export default definePlugin({
    contributions: [telaChannelType, ...telaScripts.map((script) => contribute(callScripts, pluginScriptValue(script)))],
});

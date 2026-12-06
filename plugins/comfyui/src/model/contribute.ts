import { contribute } from "@infinite-canvas/plugin-sdk";
import { callScripts } from "@infinite-canvas/plugin-sdk/builtin";
import { comfyImageScriptSource } from "./script";
import { comfyVideoScriptSource } from "./video-script";

/** 工作流图片模型的调用方式；配置由 comfyui:workflow-image-config 编辑器维护。 */
export const comfyImageScript = contribute(callScripts, {
    id: "comfyui:workflow-image",
    value: {
        name: "ComfyUI 工作流（图片）",
        description: "把渠道模型绑定到一个 ComfyUI 工作流：参考图按角色上传，提示词与参数按绑定写回，一次提交一张。配置在渠道模型里点「配置」编辑。",
        capability: "image",
        source: comfyImageScriptSource,
    },
});

/** 工作流视频模型；提交返回编号，查询返回 pending/completed/failed。 */
export const comfyVideoScript = contribute(callScripts, {
    id: "comfyui:workflow-video",
    value: {
        name: "ComfyUI 工作流（视频）",
        description: "把渠道模型绑定到一个 ComfyUI 视频工作流：提交后按任务轮询，完成后返回视频地址。配置在渠道模型里点「配置」编辑。",
        capability: "video",
        source: comfyVideoScriptSource,
    },
});

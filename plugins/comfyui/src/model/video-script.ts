/**
 * ComfyUI 视频调用脚本的源码。
 * 提交时返回 { id }（ComfyUI 的 prompt_id），查询时返回 pending / completed / failed。
 * 一次只提交一条，批量由调用方展开。
 */
export const comfyVideoScriptSource = `function splitKey(key) {
    const index = key.indexOf(".");
    return index < 0 ? null : { nodeId: key.slice(0, index), inputName: key.slice(index + 1) };
}

function findFile(record) {
    const outputs = Object.values((record && record.outputs) || {});
    const files = outputs.flatMap((output) => [].concat(output.images || [], output.gifs || [], output.videos || []));
    return files.find((file) => /\\.(mp4|webm|mov|gif)$/i.test(file.filename || "")) || files[0] || null;
}

function viewUrl(root, file) {
    return root + "/view?filename=" + encodeURIComponent(file.filename) + "&subfolder=" + encodeURIComponent(file.subfolder || "") + "&type=" + encodeURIComponent(file.type || "output");
}

async function main(params) {
    const { taskId, baseUrl, modelConfig, prompt, images, options, utils } = params;
    const root = String(baseUrl || "").replace(/\\/+$/, "");

    if (taskId) {
        const history = await utils.request({ method: "get", url: root + "/history/" + encodeURIComponent(taskId), timeout: 60000 });
        const record = (history?.data ?? history)?.[taskId];
        if (!record) return { status: "pending" };
        const status = record.status || {};
        if (status.status_str === "error") return { status: "failed", message: "ComfyUI 生成失败：" + JSON.stringify(status.messages || {}).slice(0, 200) };
        const file = findFile(record);
        if (!file) return status.completed ? { status: "failed", message: "ComfyUI 没有返回视频" } : { status: "pending" };
        return { status: "completed", result: { url: viewUrl(root, file), mimeType: "video/mp4" } };
    }

    if (!modelConfig || !modelConfig.workflow) throw new Error("ComfyUI 模型还没有绑定工作流");
    const workflow = JSON.parse(JSON.stringify(modelConfig.workflow));
    const patch = (key, value) => {
        const target = splitKey(key);
        const node = target && workflow[target.nodeId];
        if (!node) throw new Error("工作流里找不到输入 " + key);
        node.inputs = node.inputs || {};
        node.inputs[target.inputName] = value;
    };

    const referenceKeys = Object.keys(modelConfig.mapping || {}).filter((key) => modelConfig.mapping[key] === "reference");
    for (const [index, image] of (images || []).entries()) {
        const key = referenceKeys[index];
        if (!key) break;
        const form = new FormData();
        form.append("image", await utils.toBlob(image), "reference-" + index + ".png");
        form.append("overwrite", "true");
        const uploaded = await utils.request({ method: "post", url: root + "/upload/image", data: form, headers: { "Content-Type": "multipart/form-data" }, timeout: 120000 });
        const name = uploaded?.data?.name ?? uploaded?.name;
        if (!name) throw new Error("ComfyUI 没有返回上传后的文件名");
        patch(key, name);
    }

    if (modelConfig.primaryPrompt) patch(modelConfig.primaryPrompt, prompt || "");
    const values = (options && options.params) || {};
    for (const [key, value] of Object.entries(modelConfig.defaults || {})) if (values[key] === undefined) patch(key, value);
    for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== "") patch(key, value);

    const submitted = await utils.request({ method: "post", url: root + "/prompt", data: { prompt: workflow, client_id: "canvas-" + Math.random().toString(36).slice(2) }, timeout: 60000 });
    const payload = submitted?.data ?? submitted;
    if (!payload || !payload.prompt_id) throw new Error("ComfyUI 没有返回任务编号；" + JSON.stringify(payload?.error ?? payload).slice(0, 200));
    return { id: payload.prompt_id };
}`;

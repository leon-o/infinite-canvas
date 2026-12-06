/**
 * ComfyUI 图片调用脚本的源码。
 * 脚本在沙箱里通过 new Function 执行，不能 import；与通道、上传图片相关的逻辑全部内联。
 * 一次只提交一张，批量由调用方展开；收到取消信号时向 ComfyUI 发 /interrupt。
 */
export const comfyImageScriptSource = `/**
 * 由应用调用 main(params)，无需手动调用。
 * modelConfig 由编辑器的 resolve 提供：{ workflow, mapping, primaryPrompt, params, defaults }。
 * 生成参数（含默认值）从 params.options.params 读取，按 "节点.输入名" 打补丁。
 */
function splitKey(key) {
    const index = key.indexOf(".");
    return index < 0 ? null : { nodeId: key.slice(0, index), inputName: key.slice(index + 1) };
}

async function main(params) {
    const { baseUrl, modelConfig, prompt, images, options, signal, utils } = params;
    if (!modelConfig || !modelConfig.workflow) {
        throw new Error("ComfyUI 模型还没有绑定工作流");
    }
    const root = String(baseUrl || "").replace(/\\/+$/, "");
    const workflow = JSON.parse(JSON.stringify(modelConfig.workflow));
    const patch = (key, value) => {
        const target = splitKey(key);
        const node = target && workflow[target.nodeId];
        if (!node) throw new Error("工作流里找不到输入 " + key);
        node.inputs = node.inputs || {};
        node.inputs[target.inputName] = value;
    };

    const referenceKeys = Object.keys(modelConfig.mapping || {}).filter((key) => modelConfig.mapping[key] === "reference");
    for (const [index, image] of images.entries()) {
        const key = referenceKeys[index];
        if (!key) break;
        const blob = await utils.toBlob(image);
        const form = new FormData();
        form.append("image", blob, "reference-" + index + ".png");
        form.append("overwrite", "true");
        const uploaded = await utils.request({ method: "post", url: root + "/upload/image", data: form, headers: { "Content-Type": "multipart/form-data" }, timeout: 120000 });
        const name = uploaded?.data?.name ?? uploaded?.name;
        if (!name) throw new Error("ComfyUI 没有返回上传后的文件名");
        patch(key, name);
    }

    if (modelConfig.primaryPrompt) patch(modelConfig.primaryPrompt, prompt || "");
    const values = (options && options.params) || {};
    for (const [key, value] of Object.entries(modelConfig.defaults || {})) {
        if (values[key] === undefined) patch(key, value);
    }
    for (const [key, value] of Object.entries(values)) {
        if (value !== undefined && value !== "") patch(key, value);
    }

    const clientId = "canvas-" + Math.random().toString(36).slice(2);
    const submitted = await utils.request({ method: "post", url: root + "/prompt", data: { prompt: workflow, client_id: clientId }, timeout: 60000 });
    const payload = submitted?.data ?? submitted;
    const promptId = payload?.prompt_id;
    if (!promptId) throw new Error("ComfyUI 没有返回任务编号；" + JSON.stringify(payload?.error ?? payload).slice(0, 200));

    const interrupt = () => { void utils.request({ method: "post", url: root + "/interrupt", data: {}, timeout: 10000 }).catch(() => {}); };
    signal?.addEventListener("abort", interrupt, { once: true });
    try {
        for (let attempt = 0; attempt < 600; attempt += 1) {
            if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
            await utils.sleep(1000);
            const history = await utils.request({ method: "get", url: root + "/history/" + promptId, timeout: 60000 });
            const record = (history?.data ?? history)?.[promptId];
            if (!record) continue;
            const status = record.status || {};
            if (status.status_str === "error") throw new Error("ComfyUI 生成失败：" + JSON.stringify(status.messages ?? {}).slice(0, 200));
            const files = Object.values(record.outputs || {}).flatMap((output) => output.images || []).filter((image) => image.type === "output" || !image.type);
            if (!files.length) {
                if (status.completed) throw new Error("ComfyUI 没有返回图片");
                continue;
            }
            return files.map((image) => {
                const query = "filename=" + encodeURIComponent(image.filename) + "&subfolder=" + encodeURIComponent(image.subfolder || "") + "&type=" + encodeURIComponent(image.type || "output");
                return root + "/view?" + query;
            });
        }
        throw new Error("ComfyUI 生成超时");
    } finally {
        signal?.removeEventListener("abort", interrupt);
    }
}`;

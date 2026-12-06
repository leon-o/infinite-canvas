import { useEffect, useRef, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import type { PluginContext, PluginSettings } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { DEFAULT_SETTINGS, type ComfyMode, type ComfySettings, type ComfyWorkflow } from "../types";
import { loadComfyState, saveComfySettings, saveComfyWorkflows, useComfyState } from "../state";
import { analyzeWorkflow, parseWorkflow } from "../lib/workflow";
import { testComfy } from "../lib/comfy-client";
import { newId } from "../lib/id";

function ComfySettingsPanel({ ctx }: { ctx: PluginContext }) {
    const state = useComfyState();
    const [settings, setSettings] = useState<ComfySettings>(DEFAULT_SETTINGS);
    const [notice, setNotice] = useState("");
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState("");
    const initialized = useRef(false);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!state.loaded) void loadComfyState(ctx.storage);
    }, [state.loaded, ctx.storage]);

    useEffect(() => {
        if (!state.loaded || initialized.current) return;
        initialized.current = true;
        setSettings(state.settings);
    }, [state.loaded, state.settings]);

    const save = async () => {
        try {
            await saveComfySettings(ctx.storage, settings);
            setNotice("连接设置已保存。");
        } catch (error) {
            setNotice(error instanceof Error ? error.message : String(error));
        }
    };

    const test = async () => {
        setTesting(true);
        setTestResult("");
        try {
            setTestResult(`已连接：${await testComfy(settings)}`);
        } catch (error) {
            setTestResult(error instanceof Error ? error.message : String(error));
        } finally {
            setTesting(false);
        }
    };

    const importWorkflow = async (file: File | undefined) => {
        if (!file) return;
        try {
            const text = await file.text();
            if (text.length > 2 * 1024 * 1024) throw new Error("工作流 JSON 超过 2 MB，暂不支持导入。");
            const json = parseWorkflow(text);
            const workflow: ComfyWorkflow = {
                id: newId(),
                name: file.name.replace(/\.json$/i, "").trim() || "未命名工作流",
                json,
                createdAt: Date.now(),
            };
            await saveComfyWorkflows(ctx.storage, [workflow, ...state.workflows]);
            setNotice(`已导入「${workflow.name}」。`);
        } catch (error) {
            setNotice(error instanceof Error ? error.message : String(error));
        } finally {
            if (fileRef.current) fileRef.current.value = "";
        }
    };

    const removeWorkflow = async (id: string) => {
        try {
            await saveComfyWorkflows(ctx.storage, state.workflows.filter((item) => item.id !== id));
            setNotice("工作流已删除。");
        } catch (error) {
            setNotice(error instanceof Error ? error.message : String(error));
        }
    };

    return <div className="flex flex-col gap-6 text-sm">
        <section className="flex flex-col gap-3">
            <div>
                <h3 className="text-sm font-semibold">连接</h3>
                <p className="text-muted-foreground">本地版默认走同源代理；纯 Web 需要填写代理地址，或让 ComfyUI 允许跨域。</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor="comfyui-base-url">ComfyUI 地址</Label>
                    <Input id="comfyui-base-url" value={settings.baseUrl} placeholder="http://127.0.0.1:8188" onChange={(event) => setSettings({ ...settings, baseUrl: event.currentTarget.value })} />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label>请求方式</Label>
                    <Select value={settings.mode} onValueChange={(value) => setSettings({ ...settings, mode: value as ComfyMode })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="auto">自动</SelectItem>
                            <SelectItem value="local">本地服务代理</SelectItem>
                            <SelectItem value="direct">直连</SelectItem>
                            <SelectItem value="proxy">自定义代理</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="comfyui-proxy-url">代理地址</Label>
                    <Input id="comfyui-proxy-url" value={settings.proxyUrl} placeholder="http://127.0.0.1:23210" onChange={(event) => setSettings({ ...settings, proxyUrl: event.currentTarget.value })} />
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" onClick={() => void save()}>保存</Button>
                <Button type="button" variant="outline" disabled={testing} onClick={() => void test()}>{testing ? "测试中…" : "测试连接"}</Button>
                {testResult ? <span role="status" className="text-muted-foreground text-xs">{testResult}</span> : null}
            </div>
            <p className="text-muted-foreground text-xs">纯 Web：HTTP 页面可运行 <code>npx @basketikun/canvas-proxy@latest</code>，把 <code>http://127.0.0.1:23210</code> 填到代理地址；也可以给 ComfyUI 开启 CORS 后选「直连」。HTTPS 页面需要 HTTPS 代理或隧道。</p>
        </section>

        <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                    <h3 className="text-sm font-semibold">工作流</h3>
                    <p className="text-muted-foreground">只支持 ComfyUI 的 API 格式 JSON（工作流 → 导出 → 导出 API）。</p>
                </div>
                <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}><Upload className="size-4" />导入 JSON</Button>
            </div>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(event) => void importWorkflow(event.currentTarget.files?.[0])} />
            {state.workflows.length ? <div className="flex flex-col divide-y rounded-lg border">
                {state.workflows.map((workflow) => {
                    const analysis = analyzeWorkflow(workflow);
                    return <div key={workflow.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                            <p className="truncate font-medium">{workflow.name}</p>
                            <p className="text-muted-foreground text-xs">{Object.keys(workflow.json).length} 个节点 · {analysis.prompts.length} 个提示词 · {analysis.references.length} 个参考图输入 · {analysis.params.length} 个参数</p>
                        </div>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`删除 ${workflow.name}`} onClick={() => void removeWorkflow(workflow.id)}><Trash2 className="size-4" /></Button>
                    </div>;
                })}
            </div> : <p className="text-muted-foreground text-xs">还没有工作流。导入 API 格式 JSON 后，即可在 ComfyUI 渠道中勾选。</p>}
        </section>

        {state.error ? <p role="status" className="text-xs" style={{ color: "var(--destructive)" }}>{state.error}</p> : null}
        {notice ? <p role="status" className="text-muted-foreground text-xs">{notice}</p> : null}
    </div>;
}

export const comfySettings: PluginSettings = { id: "comfyui:settings", title: "ComfyUI", Content: ComfySettingsPanel };

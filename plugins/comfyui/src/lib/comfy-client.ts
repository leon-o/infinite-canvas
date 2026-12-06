import type { ComfySettings } from "../types";
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
let localProbe: Promise<boolean> | null = null;

export function normalizeBaseUrl(value: string) {
    const trimmed = value.trim().replace(/\/+$/, "");
    if (!trimmed) return "http://127.0.0.1:8188";
    return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

async function isLocalServer() {
    if (!LOOPBACK.has(window.location.hostname)) return false;
    if (!localProbe) {
        localProbe = fetch("/health", { headers: { accept: "application/json" } })
            .then(async (response) => {
                if (!response.ok) return false;
                const type = response.headers.get("content-type") ?? "";
                if (!type.includes("application/json")) return false;
                const body = await response.json() as { ok?: boolean };
                return body.ok === true;
            })
            .catch(() => false);
    }
    return localProbe;
}

async function request(url: string, init: RequestInit, signal?: AbortSignal) {
    try {
        return await fetch(url, { ...init, signal });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new Error(window.location.protocol === "https:"
            ? "无法连接 ComfyUI。HTTPS 页面不能直接请求 http://127.0.0.1:8188，请在设置里填写代理地址。"
            : "无法连接 ComfyUI。请确认服务已启动，或在设置里填写代理地址。");
    }
}

async function comfyFetch(settings: ComfySettings, path: string, init: RequestInit = {}, signal?: AbortSignal) {
    const target = `${normalizeBaseUrl(settings.baseUrl)}${path.startsWith("/") ? path : `/${path}`}`;
    const proxy = settings.proxyUrl.trim().replace(/\/+$/, "");
    if (settings.mode === "proxy" && proxy) return request(`${proxy}/${target}`, init, signal);
    if (settings.mode === "direct") return request(target, init, signal);
    if (settings.mode === "local") return request(`/api/network?url=${encodeURIComponent(target)}`, init, signal);
    if (proxy) return request(`${proxy}/${target}`, init, signal);
    if (await isLocalServer()) return request(`/api/network?url=${encodeURIComponent(target)}`, init, signal);
    return request(target, init, signal);
}

export function createComfyRequest(settings: ComfySettings) {
    return (path: string, init?: RequestInit) => comfyFetch(settings, path, init ?? {}, init?.signal ?? undefined);
}

async function readJson(response: Response) {
    let body: Record<string, any> | null = null;
    try {
        body = await response.json() as Record<string, any>;
    } catch {
        body = null;
    }
    if (!response.ok) {
        const message = body?.error?.message ?? body?.error ?? `ComfyUI 请求失败（${response.status}）`;
        throw new Error(typeof message === "string" ? message : JSON.stringify(message));
    }
    return body;
}

export async function testComfy(settings: ComfySettings) {
    const response = await comfyFetch(settings, "/system_stats");
    const body = await readJson(response);
    const version = body?.system?.comfyui_version;
    return typeof version === "string" ? `ComfyUI ${version}` : "已连接";
}

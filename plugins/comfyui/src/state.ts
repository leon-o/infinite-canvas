import { useSyncExternalStore } from "react";
import type { PluginStorage } from "@infinite-canvas/plugin-sdk";
import { DEFAULT_SETTINGS, type ComfySettings, type ComfyWorkflow, type WorkflowJson, type WorkflowMapping } from "./types";

type ComfyState = {
    loaded: boolean;
    settings: ComfySettings;
    workflows: ComfyWorkflow[];
    error: string;
};

let state: ComfyState = { loaded: false, settings: DEFAULT_SETTINGS, workflows: [], error: "" };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const snapshot = () => state;

function emit(patch: Partial<ComfyState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
}

function normalizeSettings(value: unknown): ComfySettings {
    if (!value || typeof value !== "object") return { ...DEFAULT_SETTINGS };
    const input = value as Partial<ComfySettings>;
    const mode = input.mode === "local" || input.mode === "direct" || input.mode === "proxy" ? input.mode : "auto";
    return {
        baseUrl: typeof input.baseUrl === "string" && input.baseUrl.trim() ? input.baseUrl.trim() : DEFAULT_SETTINGS.baseUrl,
        mode,
        proxyUrl: typeof input.proxyUrl === "string" ? input.proxyUrl.trim() : "",
    };
}

function normalizeWorkflows(value: unknown): ComfyWorkflow[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as Partial<ComfyWorkflow>;
        if (typeof row.id !== "string" || typeof row.name !== "string" || !row.json || typeof row.json !== "object" || Array.isArray(row.json)) return [];
        const mapping: WorkflowMapping = {};
        if (row.mapping && typeof row.mapping === "object" && !Array.isArray(row.mapping)) {
            for (const [key, role] of Object.entries(row.mapping)) {
                if (role === "prompt" || role === "reference") mapping[key] = role;
            }
        }
        return [{
            id: row.id,
            name: row.name,
            json: row.json as WorkflowJson,
            createdAt: typeof row.createdAt === "number" ? row.createdAt : Date.now(),
            updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : undefined,
            mapping: Object.keys(mapping).length ? mapping : undefined,
        }];
    });
}

export function useComfyState() {
    return useSyncExternalStore(subscribe, snapshot);
}

export function getComfyState() {
    return state;
}

export async function loadComfyState(storage: PluginStorage) {
    if (state.loaded) return;
    if (loading) return loading;
    loading = (async () => {
        try {
            const [settings, workflows] = await Promise.all([
                storage.get<unknown>("settings"),
                storage.get<unknown>("workflows"),
            ]);
            emit({ loaded: true, settings: normalizeSettings(settings), workflows: normalizeWorkflows(workflows), error: "" });
        } catch (error) {
            emit({ loaded: true, error: error instanceof Error ? error.message : String(error) });
        } finally {
            loading = null;
        }
    })();
    return loading;
}

export async function saveComfySettings(storage: PluginStorage, settings: ComfySettings) {
    const next = normalizeSettings(settings);
    await storage.set("settings", next);
    emit({ settings: next, error: "" });
}

export async function saveComfyWorkflows(storage: PluginStorage, workflows: ComfyWorkflow[]) {
    await storage.set("workflows", workflows);
    emit({ workflows });
}

export async function updateWorkflowMapping(storage: PluginStorage, workflowId: string, mapping: WorkflowMapping) {
    const workflows = (await storage.get<ComfyWorkflow[]>("workflows")) ?? [];
    const current = workflows.find((workflow) => workflow.id === workflowId);
    if (!current) throw new Error("工作流不存在。");
    const updated: ComfyWorkflow = { ...current, mapping: { ...mapping }, updatedAt: Date.now() };
    await saveComfyWorkflows(storage, workflows.map((workflow) => workflow.id === workflowId ? updated : workflow));
    return updated;
}

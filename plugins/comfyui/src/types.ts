export type ComfyMode = "auto" | "local" | "direct" | "proxy";

export type ComfySettings = {
    baseUrl: string;
    mode: ComfyMode;
    proxyUrl: string;
};

export type WorkflowNode = {
    class_type?: string;
    inputs?: Record<string, unknown>;
    _meta?: { title?: string };
};
export type WorkflowJson = Record<string, WorkflowNode>;

export type WorkflowInputRole = "prompt" | "reference" | "param";
export type WorkflowMapping = Record<string, "prompt" | "reference">;

export type WorkflowInput = {
    key: string;
    nodeId: string;
    inputName: string;
    classType: string;
    nodeTitle: string;
    label: string;
    type: "string" | "number" | "boolean";
    value: string | number | boolean;
};

export type WorkflowAnalysis = {
    inputs: WorkflowInput[];
    byKey: Record<string, WorkflowInput>;
    prompts: WorkflowInput[];
    references: WorkflowInput[];
    params: WorkflowInput[];
};

export type ComfyWorkflow = {
    id: string;
    name: string;
    json: WorkflowJson;
    createdAt: number;
    updatedAt?: number;
    mapping?: WorkflowMapping;
};

export const DEFAULT_SETTINGS: ComfySettings = {
    baseUrl: "http://127.0.0.1:8188",
    mode: "auto",
    proxyUrl: "",
};

export const modelCapabilities = ["image", "video", "text", "audio"] as const;
export type ModelCapability = typeof modelCapabilities[number];

export type ModelOption = {
    /**
     * 调用时使用的模型标识。
     */
    value: string;
    /**
     * 模型的显示名称。
     */
    label: string;
};

/**
 * 调用脚本声明的生成参数；模型配置里也可以声明一份，渲染时优先用配置里的。
 */
export type CallScriptParam = {
    key: string;
    label: string;
    type: "text" | "number" | "boolean" | "select";
    options?: { value: string; label: string }[];
    default?: string | number | boolean;
    min?: number;
    max?: number;
    placeholder?: string;
};

export type CallScript = {
    /**
     * 脚本库中的唯一标识，模型通过它选择调用方式。
     */
    id: string;
    /**
     * 在选择面板展示的名称。
     */
    name: string;
    /**
     * 帮助用户选择的简短说明。
     */
    description: string;
    /**
     * 可选的 Logo 地址或 data URL。
     */
    logo?: string;
    /**
     * 单色 Logo 在深色主题下反色。
     */
    invertInDark?: boolean;
    /**
     * 脚本唯一适用的用途。
     */
    capability: ModelCapability;
    /**
     * 当前用途的完整可编辑源码。
     */
    source: string;
    /**
     * 与具体模型无关的固定生成参数；依赖模型配置的参数由模型配置声明。
     */
    params?: CallScriptParam[];
};

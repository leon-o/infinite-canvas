export type NodeTypeSummary = {
    classType: string;
    displayName: string;
    category: string;
    inputs: Array<{ name: string; type: string; defaultValue?: string | number | boolean }>;
    outputs: Array<{ name: string; type: string }>;
};

function typeName(value: unknown) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map((item) => typeof item === "string" ? item : "?").join("|");
    return "?";
}

export function summarizeObjectInfo(objectInfo: unknown, keyword: string, limit: number): NodeTypeSummary[] {
    if (!objectInfo || typeof objectInfo !== "object" || Array.isArray(objectInfo)) return [];
    const needle = keyword.trim().toLowerCase();
    const result: NodeTypeSummary[] = [];
    for (const [classType, raw] of Object.entries(objectInfo as Record<string, unknown>)) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const row = raw as { display_name?: unknown; category?: unknown; input?: { required?: unknown; optional?: unknown }; output?: unknown };
        const displayName = typeof row.display_name === "string" ? row.display_name : classType;
        const category = typeof row.category === "string" ? row.category : "";
        if (needle && !`${classType} ${displayName} ${category}`.toLowerCase().includes(needle)) continue;
        const inputs: NodeTypeSummary["inputs"] = [];
        for (const group of [row.input?.required, row.input?.optional]) {
            if (!group || typeof group !== "object" || Array.isArray(group)) continue;
            for (const [name, spec] of Object.entries(group as Record<string, unknown>)) {
                const parts = Array.isArray(spec) ? spec : [spec];
                const options = parts[1];
                const defaultValue = options && typeof options === "object" && !Array.isArray(options)
                    ? (options as { default?: unknown }).default
                    : undefined;
                inputs.push({
                    name,
                    type: typeName(parts[0]),
                    ...(typeof defaultValue === "string" || typeof defaultValue === "number" || typeof defaultValue === "boolean" ? { defaultValue } : {}),
                });
            }
        }
        const outputs = Array.isArray(row.output)
            ? row.output.flatMap((item) => {
                if (typeof item === "string") return [{ name: item, type: item }];
                if (item && typeof item === "object" && !Array.isArray(item)) {
                    const output = item as { name?: unknown; type?: unknown };
                    return [{ name: typeof output.name === "string" ? output.name : typeName(output.type), type: typeName(output.type) }];
                }
                return [];
            })
            : [];
        result.push({ classType, displayName, category, inputs, outputs });
        if (result.length >= limit) break;
    }
    return result;
}

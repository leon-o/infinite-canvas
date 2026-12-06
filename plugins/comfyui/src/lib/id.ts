export function newId() {
    const value = globalThis.crypto;
    if (value && typeof value.randomUUID === "function") {
        try {
            return value.randomUUID();
        } catch {
            // 非安全上下文可能没有 randomUUID，退回 getRandomValues。
        }
    }
    const bytes = new Uint8Array(16);
    if (value && typeof value.getRandomValues === "function") value.getRandomValues(bytes);
    else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

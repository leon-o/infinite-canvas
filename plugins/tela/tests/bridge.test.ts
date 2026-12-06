import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const { framesFor, listModels, listPresets, serveArgs, sizeOf } = await import("../bridge/tela-bridge.mjs");

test("帧数取最接近的 17k+5", () => {
    assert.equal(framesFor(3), 73);
    assert.equal(framesFor(5), 124);
    assert.equal(framesFor(10), 243);
    assert.equal(framesFor(0), 73);
});

test("尺寸优先用像素值", () => {
    assert.deepEqual(sizeOf("image", { size: "1024x768" }), { width: 1024, height: 768 });
    assert.deepEqual(sizeOf("video", { size: "736x1312" }), { width: 736, height: 1312 });
});

test("只有比例时按短边档位换算", () => {
    assert.deepEqual(sizeOf("video", { ratio: "16:9", resolution: "720p" }), { width: 1280, height: 720 });
    assert.deepEqual(sizeOf("video", { ratio: "9:16", resolution: "720p" }), { width: 720, height: 1280 });
    assert.deepEqual(sizeOf("image", { ratio: "1:1", resolution: "1K" }), { width: 1024, height: 1024 });
});

test("模型列表就是 presets 目录里的 txt 文件名", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tela-presets-"));
    try {
        await writeFile(join(dir, "w4a8.txt"), "checkpoint=MiniMax-h3_Singularity_ref2va_Pruned.safetensors\n");
        await writeFile(join(dir, "image.txt"), "checkpoint=minimax-h3-image-int4.safetensors\n");
        await writeFile(join(dir, "default.txt"), "checkpoint=custom.safetensors\n");
        await writeFile(join(dir, "notes.md"), "不是 preset");
        assert.deepEqual(await listModels(dir), ["default", "image", "w4a8"]);
        assert.deepEqual((await listPresets(dir)).map(({ capability }) => capability), [undefined, "image", "video"]);
        assert.deepEqual(await listModels(join(dir, "missing")), []);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test("serve 用 preset 指定模型", () => {
    assert.deepEqual(serveArgs("w4a8", join("presets"), "127.0.0.1:8765", ""), [
        "serve",
        "--preset",
        join("presets", "w4a8.txt"),
        "--listen",
        "127.0.0.1:8765",
    ]);
    assert.deepEqual(serveArgs("default", join("presets"), "127.0.0.1:9000", join("models")).slice(-2), ["--models", join("models")]);
});

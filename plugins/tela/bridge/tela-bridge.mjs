#!/usr/bin/env node
// tela-bridge：把 tela serve 的「本地路径进出」翻译成画布要的「HTTP 字节 + 任务队列」。
// 它同时负责 tela serve 的生命周期：模型就是 presets 里的文件，换模型自动重启 serve。
// 零依赖，Node 18 以上直接运行。

import { createServer, get as httpGet, request as httpRequest } from "node:http";
import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const FPS = 24;
const MAX_BODY = 64 * 1024 * 1024;
const DATA_URL = /^data:([^;,]+)(;base64)?,([\s\S]*)$/;

/** tela 只接受 17k+5 帧；按 24fps 取最接近的合法值。 */
export function framesFor(seconds) {
    const raw = Number(seconds);
    if (!Number.isFinite(raw) || raw <= 0) return 73;
    return Math.max(5, 17 * Math.round((raw * FPS - 5) / 17) + 5);
}

function ratioParts(ratio) {
    const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(ratio ?? ""));
    return match ? [Number(match[1]), Number(match[2])] : [1, 1];
}

/** 画布给的是像素尺寸或比例 + 档位，tela 要的是宽高。 */
export function sizeOf(kind, body) {
    const match = /^(\d+)x(\d+)$/i.exec(String(body.size ?? ""));
    if (match) return { width: Number(match[1]), height: Number(match[2]) };
    const [w, h] = ratioParts(body.ratio);
    const resolution = String(body.resolution ?? "").toUpperCase();
    const short = kind === "image"
        ? ({ "1K": 1024, "2K": 1536, "4K": 2048 })[resolution] ?? 1024
        : ({ "480P": 480, "720P": 720, "1080P": 1080 })[resolution] ?? 720;
    const long = Math.round((short * Math.max(w, h)) / Math.min(w, h) / 16) * 16;
    return w >= h ? { width: long, height: short } : { width: short, height: long };
}

function option(name, fallback) {
    const index = process.argv.indexOf(`--${name}`);
    return index > -1 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

/** 默认把桥旁边的 tela 目录当作引擎根：E:\AI\canvas\plugins\tela\bridge → E:\AI\tela。 */
function defaultRoot() {
    return process.env.TELA_HOME ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "tela");
}

const attachUrl = option("tela", process.env.TELA_SERVE ?? "");
const telaListen = option("tela-listen", "127.0.0.1:8765");
const telaUrl = (attachUrl || `http://${telaListen}`).replace(/\/+$/, "");
const telaRoot = option("tela-root", process.env.TELA_ROOT ?? defaultRoot());
const telaExe = option("exe", process.env.TELA_EXE ?? join(telaRoot, "bin", "bin", process.platform === "win32" ? "tela.exe" : "tela"));
const presetsDir = option("presets", process.env.TELA_PRESETS ?? join(telaRoot, "bin", "presets"));
const modelsDir = option("models", process.env.TELA_MODELS ?? "");
const ffmpegBin = option("ffmpeg", process.env.TELA_FFMPEG_BIN ?? join(telaRoot, "tools", "ffmpeg-7.0.2-essentials_build", "bin"));
const startTimeout = Number(option("start-timeout", "180000"));
const listen = option("listen", "127.0.0.1:8766");
const outDir = option("out", join(tmpdir(), "tela-bridge"));
const jobsDir = join(outDir, "jobs");
const filesDir = join(outDir, "files");
const refsDir = join(outDir, "refs");

const queue = [];
const waiters = new Map();
const telaLog = [];
let active = false;
let managed = null;
let external = Boolean(attachUrl);
let chain = Promise.resolve();

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendJson(response, status, body) {
    const payload = Buffer.from(JSON.stringify(body));
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": payload.length });
    response.end(payload);
}

function sendBytes(response, bytes, mime) {
    response.writeHead(200, { "Content-Type": mime, "Content-Length": bytes.length });
    response.end(bytes);
}

function readJson(request) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        request.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY) {
                reject(new Error("请求体超过 64 MB"));
                request.destroy();
                return;
            }
            chunks.push(chunk);
        });
        request.on("end", () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch {
                reject(new Error("请求体不是合法 JSON"));
            }
        });
        request.on("error", reject);
    });
}

function getJson(url, timeout = 2000) {
    return new Promise((resolve, reject) => {
        const request = httpGet(url, { timeout }, (response) => {
            const chunks = [];
            response.on("data", (chunk) => chunks.push(chunk));
            response.on("end", () => {
                try {
                    resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
                } catch {
                    reject(new Error(`${url} 返回的不是 JSON`));
                }
            });
        });
        request.on("error", reject);
        request.on("timeout", () => request.destroy(new Error(`${url} 超时`)));
    });
}

async function probe() {
    try {
        const health = await getJson(`${telaUrl}/health`, 1500);
        return Boolean(health.ok && health.ready);
    } catch {
        return false;
    }
}

/** 模型就是 presets 目录里的文件名（去掉 .txt）。 */
export async function listModels(dir = presetsDir) {
    try {
        const names = await readdir(dir);
        return names.filter((name) => name.endsWith(".txt")).map((name) => name.slice(0, -4)).sort();
    } catch {
        return [];
    }
}

export async function listPresets(dir = presetsDir) {
    return Promise.all((await listModels(dir)).map(async (name) => {
        const source = await readFile(join(dir, `${name}.txt`), "utf8");
        const checkpoint = /^[ \t]*checkpoint[ \t]*=[ \t]*([^\r\n]+)/mi.exec(source)?.[1] ?? "";
        const file = checkpoint.trim().split(/[\\/]/).pop();
        const kind = /(?:^|[-_])(ref2va|image)(?:[-_.]|$)/i.exec(file)?.[1]?.toLowerCase();
        return { name, label: name, capability: kind === "ref2va" ? "video" : kind };
    }));
}

async function resolveModel(requested) {
    const models = await listModels();
    if (!models.length) throw new Error(`没有可用的模型：${presetsDir} 下没有 preset 文件`);
    if (!requested) return models[0];
    if (!models.includes(requested)) throw new Error(`未知模型 ${requested}，可用：${models.join("、")}`);
    return requested;
}

function telaEnv() {
    const env = { ...process.env };
    if (!modelsDir) return env;
    env.TELA_MODELS = modelsDir;
    return env;
}

function ffmpegPath() {
    const name = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
    const path = join(ffmpegBin, name);
    return existsSync(path) ? path : "";
}

function capture(child) {
    const ingest = (chunk) => {
        for (const line of chunk.toString().split(/\r?\n/)) {
            if (!line.trim()) continue;
            telaLog.push(line);
            if (telaLog.length > 40) telaLog.shift();
            console.log(`[tela] ${line}`);
        }
    };
    child.stdout?.on("data", ingest);
    child.stderr?.on("data", ingest);
}

/** tela serve 的启动参数：模型对应 presets 里的一个文件。 */
export function serveArgs(model, presets = presetsDir, listen = telaListen, models = modelsDir) {
    const [host, port] = listen.split(":");
    const args = ["serve", "--preset", join(presets, `${model}.txt`), "--listen", `${host || "127.0.0.1"}:${port || "8765"}`];
    if (models) args.push("--models", models);
    return args;
}

async function startTela(model) {
    if (!existsSync(telaExe)) throw new Error(`找不到 tela 可执行文件：${telaExe}；用 --tela-root 或 --exe 指定`);
    const preset = join(presetsDir, `${model}.txt`);
    if (!existsSync(preset)) throw new Error(`找不到 preset：${preset}`);
    const args = serveArgs(model);
    const env = telaEnv();
    const ffmpeg = ffmpegPath();
    if (ffmpeg) {
        env.PATH = `${ffmpegBin}${delimiter}${env.PATH ?? ""}`;
        env.H3_CODEC_FFMPEG = ffmpeg;
    }
    console.log(`[bridge] 启动 tela serve：${model}`);
    const child = spawn(telaExe, args, { cwd: dirname(telaExe), env, stdio: ["ignore", "pipe", "pipe"] });
    capture(child);
    managed = { child, model };
    await waitReady(child);
    console.log(`[bridge] tela serve 就绪：${model}`);
}

async function waitReady(child) {
    const deadline = Date.now() + startTimeout;
    for (;;) {
        if (!child.pid || child.exitCode !== null) {
            throw new Error(`tela serve 启动失败：${telaLog.slice(-3).join(" / ") || "进程没有起来"}`);
        }
        if (await probe()) return;
        if (Date.now() > deadline) throw new Error(`tela serve ${Math.round(startTimeout / 1000)} 秒内没有就绪`);
        await delay(800);
    }
}

async function stopTela() {
    const current = managed;
    managed = null;
    if (!current) return;
    console.log(`[bridge] 停止 tela serve：${current.model}`);
    current.child.kill();
    await Promise.race([new Promise((resolve) => current.child.once("exit", resolve)), delay(8000)]);
    if (current.child.exitCode === null) current.child.kill("SIGKILL");
    await delay(300);
}

/** 串行切换，避免两个请求同时拉起两个 serve。 */
function ensureTela(model) {
    if (external) return Promise.resolve();
    const next = chain.then(async () => {
        if (managed?.model === model && managed.child.exitCode === null) return;
        await stopTela();
        await startTela(model);
    });
    chain = next.catch(() => {});
    return next;
}

async function writeRecord(record) {
    await writeFile(join(jobsDir, `${record.id}.json`), JSON.stringify(record));
}

async function readRecord(id) {
    try {
        return JSON.parse(await readFile(join(jobsDir, `${id}.json`), "utf8"));
    } catch {
        return null;
    }
}

/** 参考素材只有画布手里的 data URL，tela 只认本地路径，所以先落盘。 */
async function saveDataUrl(directory, name, value) {
    const match = DATA_URL.exec(String(value ?? ""));
    if (!match) throw new Error("参考素材必须是 data URL");
    const bytes = match[2] ? Buffer.from(match[3], "base64") : Buffer.from(decodeURIComponent(match[3]));
    const extension = match[1].includes("jpeg") ? "jpg" : (match[1].split("/")[1] || "bin").replace(/[^a-z0-9]/gi, "");
    const path = join(directory, `${name}.${extension}`);
    await writeFile(path, bytes);
    return path;
}

async function buildPayload(job, refDir) {
    const kind = job.kind;
    const size = sizeOf(kind, job);
    const payload = {
        prompt: String(job.prompt ?? "").trim(),
        out: join(filesDir, job.file),
        seed: Number.isInteger(job.seed) ? job.seed : -1,
    };
    if (!payload.prompt) throw new Error("提示词不能为空");
    if (job.negative) payload.prompt_neg = String(job.negative);
    if (Number.isFinite(job.cfg)) payload.cfg = job.cfg;
    if (job.sampler) payload.sampler = job.sampler;
    if (size) {
        payload.width = size.width;
        payload.height = size.height;
    }
    if (kind === "video") {
        payload.frames = Number.isInteger(job.frames) ? job.frames : framesFor(job.seconds);
        if (job.audio) payload.audio = job.audio;
    }
    const refs = [];
    for (const [index, ref] of (job.refs ?? []).entries()) {
        if (!ref?.data) continue;
        const path = await saveDataUrl(refDir, `ref-${index}`, ref.data);
        refs.push(ref.megapixels ? `${path}:${Number(ref.megapixels)}mp` : path);
    }
    if (refs.length) payload.refs = refs;
    if (job.firstFrame) payload.first_frame = await saveDataUrl(refDir, "first", job.firstFrame);
    if (job.lastFrame) payload.last_frame = await saveDataUrl(refDir, "last", job.lastFrame);
    return payload;
}

/** 用 node:http 而不是 fetch：tela 渲染期间不返回响应头，fetch 的默认 headers 超时会先断。 */
function postTela(payload) {
    const target = new URL("/render", telaUrl);
    const body = Buffer.from(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
        const request = httpRequest({
            hostname: target.hostname,
            port: target.port || 80,
            path: target.pathname + target.search,
            method: "POST",
            headers: { "Content-Type": "application/json", "Content-Length": body.length },
        }, (response) => {
            const chunks = [];
            response.on("data", (chunk) => chunks.push(chunk));
            response.on("end", () => {
                const text = Buffer.concat(chunks).toString("utf8");
                let parsed = {};
                try {
                    parsed = JSON.parse(text);
                } catch {
                    // tela 出错时可能返回纯文本。
                }
                if (response.statusCode >= 200 && response.statusCode < 300 && parsed.ok !== false) resolve(parsed);
                else reject(new Error(parsed.error || text.trim() || `tela 返回 ${response.statusCode}`));
            });
            response.on("error", reject);
        });
        request.on("error", reject);
        request.setTimeout(0);
        request.end(body);
    });
}

function describeError(error) {
    if (error?.code === "ECONNREFUSED") return `连不上 tela serve（${telaUrl}）`;
    return error instanceof Error ? error.message : String(error);
}

async function runJob(job) {
    const record = await readRecord(job.id);
    if (!record) return;
    record.status = "running";
    record.updatedAt = Date.now();
    await writeRecord(record);
    try {
        await ensureTela(job.model);
        const refDir = join(refsDir, job.id);
        await mkdir(refDir, { recursive: true });
        await postTela(await buildPayload(job, refDir));
        record.status = "completed";
        record.updatedAt = Date.now();
        await writeRecord(record);
        console.log(`[bridge] 任务完成 ${job.id} ${job.file}`);
        await rm(refDir, { recursive: true, force: true });
    } catch (error) {
        record.status = "failed";
        record.error = describeError(error);
        record.updatedAt = Date.now();
        await writeRecord(record);
    } finally {
        waiters.get(job.id)?.(record);
        waiters.delete(job.id);
    }
}

async function pump() {
    if (active) return;
    active = true;
    try {
        while (queue.length) await runJob(queue.shift());
    } finally {
        active = false;
    }
}

async function submit(spec) {
    const model = await resolveModel(spec.model);
    const kind = spec.kind === "image" ? "image" : "video";
    const id = randomUUID();
    const job = {
        ...spec,
        id,
        kind,
        model,
        file: `${id}.${kind === "image" ? "png" : "mp4"}`,
    };
    const now = Date.now();
    await writeRecord({ id, kind, model, status: "pending", file: job.file, createdAt: now, updatedAt: now });
    queue.push(job);
    void pump();
    return job;
}

async function render(spec, returnUrl) {
    const job = await submit(spec);
    const record = await new Promise((resolve) => {
        waiters.set(job.id, resolve);
        // 任务可能在等待者注册前就结束，补一次终态检查。
        void readRecord(job.id).then((current) => {
            if (!current || current.status === "pending" || current.status === "running") return;
            waiters.delete(job.id);
            resolve(current);
        });
    });
    if (record.status !== "completed") throw new Error(record.error || "tela 渲染失败");
    if (returnUrl) return { file: job.file, kind: job.kind };
    return { file: job.file, kind: job.kind, bytes: await readFile(join(filesDir, job.file)), mime: job.kind === "image" ? "image/png" : "video/mp4" };
}

async function start() {
    await mkdir(filesDir, { recursive: true });
    await mkdir(jobsDir, { recursive: true });
    await mkdir(refsDir, { recursive: true });
    // 上次退出时没跑完的任务直接标失败，避免画布一直轮询。
    for (const name of await readdir(jobsDir)) {
        if (!name.endsWith(".json")) continue;
        const record = JSON.parse(await readFile(join(jobsDir, name), "utf8"));
        if (record.status !== "pending" && record.status !== "running") continue;
        await writeRecord({ ...record, status: "failed", error: "桥已重启，任务中断", updatedAt: Date.now() });
    }
    if (!external && (await probe())) {
        external = true;
        console.warn(`[bridge] ${telaUrl} 已有 tela serve 在运行，改用连接模式：模型切换不可用，先停掉它再让桥接管`);
    }
    const [host, port] = listen.split(":");
    createServer(async (request, response) => {
        response.setHeader("Access-Control-Allow-Origin", "*");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type");
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        response.setHeader("Cache-Control", "no-store");
        if (request.method === "OPTIONS") {
            response.writeHead(204);
            response.end();
            return;
        }
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        try {
            if (request.method === "GET" && url.pathname === "/health") {
                return sendJson(response, 200, {
                    ok: true,
                    managed: !external,
                    model: managed?.model ?? null,
                    ready: await probe(),
                    tela: telaUrl,
                    active,
                    queued: queue.length,
                });
            }
            if (request.method === "GET" && url.pathname === "/presets") {
                return sendJson(response, 200, { presets: await listPresets() });
            }
            if (request.method === "GET" && url.pathname === "/v1/models") {
                const models = await listModels();
                return sendJson(response, 200, {
                    object: "list",
                    data: models.map((id) => ({ id, object: "model", created: 0, owned_by: "tela" })),
                });
            }
            if (request.method === "POST" && url.pathname === "/jobs") {
                const spec = await readJson(request);
                const job = await submit(spec);
                console.log(`[bridge] 任务 ${job.id} ${job.kind}/${job.model}`);
                return sendJson(response, 202, { id: job.id, model: job.model });
            }
            if (request.method === "POST" && url.pathname === "/render") {
                const spec = await readJson(request);
                const started = Date.now();
                console.log(`[bridge] 渲染 ${spec.kind ?? "image"}/${spec.model ?? "-"} 进入队列`);
                const result = await render(spec, Boolean(spec.returnUrl));
                console.log(`[bridge] 完成 ${result.file} ${Date.now() - started}ms`);
                if (spec.returnUrl) return sendJson(response, 200, { ok: true, url: `/files/${result.file}` });
                return sendBytes(response, result.bytes, result.mime);
            }
            const job = /^\/jobs\/([0-9a-f-]{36})$/.exec(url.pathname);
            if (request.method === "GET" && job) {
                const record = await readRecord(job[1]);
                if (!record) return sendJson(response, 404, { status: "failed", message: "任务不存在或桥已清理" });
                if (record.status === "completed") return sendJson(response, 200, { status: "completed", url: `/files/${record.file}` });
                if (record.status === "failed") return sendJson(response, 200, { status: "failed", message: record.error });
                return sendJson(response, 200, { status: "pending" });
            }
            const file = /^\/files\/([0-9a-f-]{36}\.(png|mp4))$/.exec(url.pathname);
            if (request.method === "GET" && file) {
                return sendBytes(response, await readFile(join(filesDir, file[1])), file[2] === "png" ? "image/png" : "video/mp4");
            }
            return sendJson(response, 404, { error: "Not Found" });
        } catch (error) {
            return sendJson(response, 400, { error: describeError(error) });
        }
    }).listen(Number(port || 8766), host || "127.0.0.1", () => {
        console.log(`tela-bridge 已启动：http://${host || "127.0.0.1"}:${port || 8766}`);
        console.log(`tela 引擎：${telaExe}（${external ? "连接模式" : "由桥托管"}）`);
        console.log(`模型（presets）：${presetsDir}`);
        console.log(`产物目录：${filesDir}`);
    });
    for (const signal of ["SIGINT", "SIGTERM"]) {
        process.on(signal, () => {
            void stopTela().finally(() => process.exit(0));
        });
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await start();
}

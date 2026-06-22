const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const https = require("https");

const root = __dirname;

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && !process.env[key]) process.env[key] = value;
  }
}

loadDotEnv(path.join(root, ".env"));

const workspace = path.resolve(root, "local-data");
const modelCache = process.env.WHISPER_CACHE || path.join(workspace, "hf-cache");
const uploads = path.join(workspace, "uploads");
const exportsDir = path.join(workspace, "exports");
const scriptsDir = path.join(root, "tools");
const port = Number(process.env.PORT) || 8787;

const python = process.env.PYTHON_PATH || path.resolve(root, "..", "..", "work", "ai_env", "Scripts", "python.exe");
const ffmpegCandidates = [
  process.env.FFMPEG_PATH,
  "C:\\Program Files (x86)\\HitPaw\\HitPaw Edimakor\\ffmpeg.exe",
  "ffmpeg",
].filter(Boolean);
const ffprobeCandidates = [
  process.env.FFPROBE_PATH,
  "C:\\Program Files (x86)\\HitPaw\\HitPaw Edimakor\\ffprobe.exe",
  "ffprobe",
].filter(Boolean);

for (const dir of [workspace, uploads, exportsDir, scriptsDir, modelCache]) {
  fs.mkdirSync(dir, { recursive: true });
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".srt": "text/plain; charset=utf-8",
  ".vtt": "text/vtt; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

function send(res, code, body, contentType = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": contentType });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function safeName(name) {
  return String(name || "file").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const body = await readBody(req);
  return body.length ? JSON.parse(body.toString("utf8")) : {};
}

function saveEnvValue(key, value) {
  const allowed = new Set(["DEEPGRAM_API_KEY"]);
  if (!allowed.has(key)) throw new Error("This key is not allowed.");
  const envPath = path.join(root, ".env");
  const lines = exists(envPath) ? fs.readFileSync(envPath, "utf8").split(/\r?\n/) : [];
  let found = false;
  const nextLines = lines.map((line) => {
    if (line.trim().startsWith(`${key}=`)) {
      found = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!found) nextLines.push(`${key}=${value}`);
  fs.writeFileSync(envPath, nextLines.join("\n").replace(/\n{3,}/g, "\n\n"), "utf8");
  process.env[key] = value;
}

function exists(file) {
  try {
    return fs.existsSync(file);
  } catch {
    return false;
  }
}

function findFfmpeg() {
  return ffmpegCandidates.find((candidate) => candidate === "ffmpeg" || exists(candidate)) || null;
}

function findFfprobe() {
  return ffprobeCandidates.find((candidate) => candidate === "ffprobe" || exists(candidate)) || null;
}

function findPython() {
  return exists(python) ? python : (process.env.PYTHON_PATH || "python3");
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      ...options,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
        ...(options.env || {}),
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (data) => (stdout += data.toString()));
    child.stderr?.on("data", (data) => (stderr += data.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr || stdout || `${command} exited with ${code}`));
    });
  });
}

function mediaUrl(filePath) {
  return `/media/${path.basename(filePath)}`;
}

function chunkArray(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function buildVoicePart(ffmpeg, clips, partIndex) {
  const output = path.join(exportsDir, `timeline-part-${Date.now()}-${partIndex}.wav`);
  const args = ["-y"];
  for (const clip of clips) {
    args.push("-i", path.join(exportsDir, clip.fileId));
  }

  const delayed = clips
    .map((clip, index) => {
      const delayMs = Math.round(clip.start * 1000);
      const slotDuration = Math.max(0.12, Number(clip.end) > Number(clip.start) ? Number(clip.end) - Number(clip.start) : Number(clip.duration) || 1);
      return `[${index}:a]atrim=0:${slotDuration.toFixed(3)},asetpts=PTS-STARTPTS,apad=pad_dur=${slotDuration.toFixed(3)},atrim=0:${slotDuration.toFixed(3)},adelay=${delayMs}|${delayMs},volume=1.0[a${index}]`;
    })
    .join(";");
  const inputs = clips.map((_, index) => `[a${index}]`).join("");
  const filter = `${delayed};${inputs}amix=inputs=${clips.length}:duration=longest:normalize=0[aout]`;

  args.push("-filter_complex", filter, "-map", "[aout]", "-c:a", "pcm_s16le", "-ar", "44100", output);
  await run(ffmpeg, args);
  return output;
}

async function buildTimelineAudio(ffmpeg, clips) {
  const sorted = [...clips].sort((a, b) => a.start - b.start);
  const parts = [];
  const groups = chunkArray(sorted, 45);

  for (let index = 0; index < groups.length; index += 1) {
    parts.push(await buildVoicePart(ffmpeg, groups[index], index + 1));
  }

  if (parts.length === 1) return parts[0];

  const output = path.join(exportsDir, `timeline-voice-${Date.now()}.wav`);
  const args = ["-y"];
  for (const part of parts) {
    args.push("-i", part);
  }
  const inputs = parts.map((_, index) => `[${index}:a]`).join("");
  args.push(
    "-filter_complex",
    `${inputs}amix=inputs=${parts.length}:duration=longest:normalize=0[aout]`,
    "-map",
    "[aout]",
    "-c:a",
    "pcm_s16le",
    "-ar",
    "44100",
    output
  );
  await run(ffmpeg, args);
  return output;
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (data += chunk));
        response.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch (error) {
            reject(new Error(data || error.message));
          }
        });
      })
      .on("error", reject);
  });
}

function getText(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (data += chunk));
        response.on("end", () => resolve(data));
      })
      .on("error", reject);
  });
}

function postDeepgram(audioPath, language) {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) throw new Error("DEEPGRAM_API_KEY is not set on the server.");
  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_MODEL || "nova-3",
    smart_format: "true",
    utterances: "true",
    punctuate: "true",
    diarize: "true",
  });
  const deepgramLanguage = {
    "zh-CN": "zh",
    zh: "zh",
    ja: "ja",
    km: "km",
    en: "en",
    th: "th",
  }[language] || language;
  if (deepgramLanguage && deepgramLanguage !== "auto") params.set("language", deepgramLanguage);

  const audio = fs.readFileSync(audioPath);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        method: "POST",
        hostname: "api.deepgram.com",
        path: `/v1/listen?${params.toString()}`,
        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": "audio/wav",
          "Content-Length": audio.length,
        },
      },
      (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (data += chunk));
        response.on("end", () => {
          try {
            const payload = JSON.parse(data || "{}");
            if (response.statusCode >= 400) {
              reject(new Error(payload.err_msg || payload.message || data || `Deepgram error ${response.statusCode}`));
            } else {
              resolve(payload);
            }
          } catch (error) {
            reject(new Error(data || error.message));
          }
        });
      }
    );
    req.on("error", reject);
    req.write(audio);
    req.end();
  });
}

function deepgramToSegments(payload) {
  const alternative = payload?.results?.channels?.[0]?.alternatives?.[0] || {};
  const utterances = payload?.results?.utterances || [];
  if (utterances.length) {
    return utterances
      .filter((item) => item.transcript && item.transcript.trim())
      .map((item) => ({
        start: item.start || 0,
        end: item.end || item.start || 0,
        text: item.transcript.trim(),
        speaker: item.speaker,
      }));
  }

  const words = alternative.words || [];
  if (!words.length) {
    const transcript = alternative.transcript || "";
    return transcript.trim() ? [{ start: 0, end: 3, text: transcript.trim() }] : [];
  }

  const segments = [];
  let current = [];
  let start = words[0].start || 0;
  for (const word of words) {
    current.push(word.punctuated_word || word.word || "");
    const text = current.join(" ").trim();
    const end = word.end || start + 1;
    if (text.length > 70 || /[.!?。！？]$/.test(text)) {
      segments.push({ start, end, text });
      current = [];
      start = end;
    }
  }
  if (current.length) segments.push({ start, end: words.at(-1).end || start + 1, text: current.join(" ").trim() });
  return segments;
}

async function apiStatus(res) {
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfprobe();
  const tools = {
    python: exists(python) || Boolean(process.env.PYTHON_PATH),
    ffmpeg: Boolean(ffmpeg),
    ffmpegPath: ffmpeg,
    ffprobe: Boolean(ffprobe),
    ffprobePath: ffprobe,
    deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
    fasterWhisper: false,
    edgeTts: false,
  };
  if (tools.python) {
    try {
      const result = await run(python, [
        "-c",
        "import importlib.util as u, json; print(json.dumps({'fasterWhisper': bool(u.find_spec('faster_whisper')), 'edgeTts': bool(u.find_spec('edge_tts'))}))",
      ]);
      Object.assign(tools, JSON.parse(result.stdout));
    } catch (error) {
      tools.pythonError = error.message;
    }
  }
  send(res, 200, { ok: true, tools });
}

async function saveKey(req, res) {
  const { key = "", value = "" } = await readJson(req);
  const cleanKey = String(key).trim();
  const cleanValue = String(value).trim();
  if (!cleanValue) return send(res, 400, { ok: false, error: "Key value is empty." });
  saveEnvValue(cleanKey, cleanValue);
  send(res, 200, { ok: true, key: cleanKey });
}

async function upload(req, res) {
  const url = new URL(req.url, `http://localhost:${port}`);
  const name = safeName(url.searchParams.get("name"));
  const id = `${Date.now()}-${name}`;
  const filePath = path.join(uploads, id);
  const body = await readBody(req);
  fs.writeFileSync(filePath, body);
  send(res, 200, { ok: true, fileId: id, name, bytes: body.length, url: mediaUrl(filePath) });
}

async function extractAudio(req, res) {
  const { fileId } = await readJson(req);
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return send(res, 400, { ok: false, error: "FFmpeg not found." });
  const input = path.join(uploads, safeName(fileId));
  if (!exists(input)) return send(res, 404, { ok: false, error: "Uploaded file not found." });
  const output = path.join(exportsDir, `${path.parse(fileId).name}.wav`);
  await run(ffmpeg, ["-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", output]);
  send(res, 200, { ok: true, fileId: path.basename(output), url: mediaUrl(output) });
}

async function transcribe(req, res) {
  const { fileId, language = "auto", model = "tiny", maxSeconds = 60, startSeconds = 0, speedMode = "draft", engine = "local" } = await readJson(req);
  const input = path.join(uploads, safeName(fileId));
  if (!exists(input)) return send(res, 404, { ok: false, error: "Uploaded file not found." });
  const ffmpeg = findFfmpeg();
  const script = path.join(scriptsDir, "transcribe.py");
  let transcribeInput = input;
  const limit = Number(maxSeconds) || 0;
  const start = Math.max(0, Number(startSeconds) || 0);
  if (limit > 0 || engine === "deepgram") {
    if (!ffmpeg) return send(res, 400, { ok: false, error: "FFmpeg not found for trimming long video." });
    transcribeInput = path.join(exportsDir, `transcribe-${Date.now()}.wav`);
    const args = ["-y", "-ss", String(start)];
    if (limit > 0) args.push("-t", String(limit));
    args.push("-i", input, "-vn", "-ac", "1", "-ar", "16000", transcribeInput);
    await run(ffmpeg, args);
  }

  if (engine === "deepgram") {
    const payload = await postDeepgram(transcribeInput, language);
    return send(res, 200, {
      ok: true,
      language: payload?.results?.channels?.[0]?.detected_language || language || "",
      languageProbability: 1,
      startOffset: start,
      segments: deepgramToSegments(payload),
      engine: "deepgram",
    });
  }

  if (!exists(python) && !process.env.PYTHON_PATH) return send(res, 400, { ok: false, error: "Python environment not found." });
  const args = [script, transcribeInput, model, language === "auto" ? "" : language, speedMode];
  const result = await run(findPython(), args, {
    env: {
      HF_HOME: modelCache,
      WHISPER_CACHE: modelCache,
      HF_HUB_DISABLE_XET: "1",
    },
  });
  const payload = JSON.parse(result.stdout);
  payload.startOffset = limit > 0 ? start : 0;
  send(res, 200, payload);
}

async function tts(req, res) {
  const payload = await readJson(req);
  if (!exists(python) && !process.env.PYTHON_PATH) return send(res, 400, { ok: false, error: "Python environment not found." });
  const script = path.join(scriptsDir, "tts.py");
  const inputJson = path.join(exportsDir, `tts-${Date.now()}.json`);
  fs.writeFileSync(inputJson, JSON.stringify(payload), "utf8");
  const result = await run(findPython(), [script, inputJson, exportsDir]);
  if (!result.stdout.trim()) {
    throw new Error(result.stderr.trim() || "TTS did not return data. Check Edge TTS / internet connection.");
  }
  let data;
  try {
    data = JSON.parse(result.stdout);
  } catch {
    throw new Error(`TTS returned invalid data: ${result.stdout.slice(0, 200)}`);
  }
  if (data.ok === false) {
    return send(res, 400, data);
  }
  const ffprobe = findFfprobe();
  if (ffprobe && Array.isArray(data.outputs)) {
    for (const output of data.outputs) {
      const audioPath = path.join(exportsDir, safeName(output.fileId));
      try {
        const probe = await run(ffprobe, [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=noprint_wrappers=1:nokey=1",
          audioPath,
        ]);
        output.duration = Number(probe.stdout.trim()) || 0;
      } catch {
        output.duration = 0;
      }
    }
  }
  send(res, 200, data);
}

function inferLanguage(text) {
  if (/[\u4e00-\u9fff]/.test(text)) return "zh-CN";
  if (/[\u1780-\u17ff]/.test(text)) return "km";
  if (/[\u0e00-\u0e7f]/.test(text)) return "th";
  return "en";
}

const translateCache = new Map();

async function translateOne(text, target, source) {
  const from = source || inferLanguage(text);
  if (from === target) return text;

  const cacheKey = `${from}|${target}|${text}`;
  if (translateCache.has(cacheKey)) return translateCache.get(cacheKey);

  const langpair = `${from}|${target}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(langpair)}`;
  const payload = await getJson(url);
  const translated = payload.responseData?.translatedText || "";
  translateCache.set(cacheKey, translated);
  return translated;
}

function chunkItems(items, maxItems = 40, maxChars = 4200) {
  const chunks = [];
  let current = [];
  let chars = 0;
  for (const item of items) {
    const nextChars = item.text.length + 16;
    if (current.length && (current.length >= maxItems || chars + nextChars > maxChars)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += nextChars;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

async function googleTranslateBatch(items, target, source) {
  const input = items.map((item, index) => `[${index}] ${item.text}`).join("\n");
  const params = new URLSearchParams({
    client: "gtx",
    sl: source || inferLanguage(input),
    tl: target,
    dt: "t",
    q: input,
  });
  const raw = await getText(`https://translate.googleapis.com/translate_a/single?${params.toString()}`);
  const payload = JSON.parse(raw);
  const translatedText = (payload[0] || []).map((part) => part[0] || "").join("");
  const lines = translatedText.split(/\n+/);
  const output = new Array(items.length).fill("");

  for (const line of lines) {
    const match = line.match(/^\s*\[(\d+)\]\s*(.*)$/);
    if (!match) continue;
    const index = Number(match[1]);
    if (index >= 0 && index < output.length) output[index] = match[2].trim();
  }

  return output;
}

async function mapWithLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function translate(req, res) {
  const { rows = [], target = "zh-CN", source = "" } = await readJson(req);
  const engine = "google";
  const translations = new Array(rows.length).fill("");
  const jobs = rows
    .map((row, index) => ({ index, text: String(row.text || "").trim() }))
    .filter((job) => job.text);

  const grouped = new Map();
  for (const job of jobs) {
    const from = source || inferLanguage(job.text);
    if (from === target) {
      translations[job.index] = job.text;
      continue;
    }
    const key = from;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(job);
  }

  for (const [from, group] of grouped.entries()) {
    const uncached = [];
    for (const job of group) {
      const cacheKey = `${from}|${target}|${job.text}`;
      if (translateCache.has(cacheKey)) {
        translations[job.index] = translateCache.get(cacheKey);
      } else {
        uncached.push(job);
      }
    }

    const chunks = chunkItems(uncached);
    const chunkResults = await mapWithLimit(chunks, 4, async (chunk) => {
      try {
        return await googleTranslateBatch(chunk, target, from);
      } catch {
        return mapWithLimit(chunk, 8, (item) => translateOne(item.text, target, from));
      }
    });

    chunks.forEach((chunk, chunkIndex) => {
      const results = chunkResults[chunkIndex] || [];
      chunk.forEach((job, index) => {
        const translated = results[index] || "";
        translations[job.index] = translated;
        if (translated) translateCache.set(`${from}|${target}|${job.text}`, translated);
      });
    });

    const missed = group.filter((job) => !translations[job.index]);
    if (missed.length) {
      const fallback = await mapWithLimit(missed, 8, (job) => translateOne(job.text, target, from));
      missed.forEach((job, index) => {
        translations[job.index] = fallback[index] || "";
      });
    }
  }

  send(res, 200, { ok: true, target, translations });
}

async function exportVideo(req, res) {
  const { fileId, srt, mode = "soft", audioMode = "replace", voiceOutputs = [], startSeconds = 0, endSeconds = 0 } = await readJson(req);
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return send(res, 400, { ok: false, error: "FFmpeg not found." });
  const input = path.join(uploads, safeName(fileId));
  if (!exists(input)) return send(res, 404, { ok: false, error: "Uploaded file not found." });
  const srtPath = path.join(exportsDir, `subtitle-${Date.now()}.srt`);
  const output = path.join(exportsDir, `export-${Date.now()}.mp4`);
  const trimStart = Math.max(0, Number(startSeconds) || 0);
  const trimEnd = Math.max(0, Number(endSeconds) || 0);
  const trimDuration = trimEnd > trimStart ? trimEnd - trimStart : 0;
  const inputArgs = [];
  if (trimStart > 0) inputArgs.push("-ss", String(trimStart));
  if (trimDuration > 0) inputArgs.push("-t", String(trimDuration));
  inputArgs.push("-i", input);
  fs.writeFileSync(srtPath, srt || "", "utf8");

  if (mode === "dub" && Array.isArray(voiceOutputs) && voiceOutputs.length) {
    const validClips = voiceOutputs
      .map((clip) => ({
        fileId: safeName(clip.fileId),
        start: Math.max(0, Number(clip.start) || 0),
        end: Math.max(0, Number(clip.end) || 0),
        duration: Math.max(0, Number(clip.duration) || 0),
      }))
      .filter((clip) => clip.fileId && exists(path.join(exportsDir, clip.fileId)));

    if (!validClips.length) {
      return send(res, 400, { ok: false, error: "No generated Timeline voice files found. Click Generate TTS first." });
    }

    const timelineAudio = await buildTimelineAudio(ffmpeg, validClips);
    const keepOriginal = audioMode === "mix";
    const filter = keepOriginal
      ? `[0:a]volume=0.18[bg];[bg][1:a]amix=inputs=2:duration=first:normalize=0[aout]`
      : `[1:a]anull[aout]`;

    const args = [
      "-y",
      ...inputArgs,
      "-i",
      timelineAudio,
      "-filter_complex",
      filter,
      "-map",
      "0:v:0",
      "-map",
      "[aout]",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      output
    ];
    await run(ffmpeg, args);
  } else if (mode === "burn") {
    const filterPath = srtPath.replace(/\\/g, "/").replace(/:/g, "\\:");
    await run(ffmpeg, ["-y", ...inputArgs, "-vf", `subtitles='${filterPath}'`, "-c:a", "copy", output]);
  } else {
    await run(ffmpeg, ["-y", ...inputArgs, "-i", srtPath, "-c", "copy", "-c:s", "mov_text", output]);
  }
  send(res, 200, { ok: true, url: mediaUrl(output), fileId: path.basename(output) });
}

async function exportVoice(req, res) {
  const { voiceOutputs = [] } = await readJson(req);
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) return send(res, 400, { ok: false, error: "FFmpeg not found." });

  const validClips = Array.isArray(voiceOutputs)
    ? voiceOutputs
        .map((clip) => ({
          fileId: safeName(clip.fileId),
          start: Math.max(0, Number(clip.start) || 0),
        }))
        .filter((clip) => clip.fileId && exists(path.join(exportsDir, clip.fileId)))
    : [];

  if (!validClips.length) {
    return send(res, 400, { ok: false, error: "No generated Timeline voice files found. Click Generate TTS first." });
  }

  const timelineAudio = await buildTimelineAudio(ffmpeg, validClips);
  const output = path.join(exportsDir, `voice-export-${Date.now()}.mp3`);
  await run(ffmpeg, ["-y", "-i", timelineAudio, "-c:a", "libmp3lame", "-b:a", "192k", output]);
  send(res, 200, { ok: true, url: mediaUrl(output), fileId: path.basename(output) });
}

function serveFile(req, res) {
  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath.startsWith("/media/")) {
    const name = safeName(urlPath.replace("/media/", ""));
    const candidates = [path.join(uploads, name), path.join(exportsDir, name)];
    const media = candidates.find(exists);
    if (!media) return send(res, 404, "Not found", "text/plain; charset=utf-8");
    res.writeHead(200, { "Content-Type": types[path.extname(media).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(media).pipe(res);
    return;
  }

  const requested = urlPath === "/" ? "index.html" : urlPath.slice(1);
  const filePath = path.resolve(root, requested);
  if (!filePath.startsWith(root)) return send(res, 403, "Forbidden", "text/plain; charset=utf-8");
  fs.readFile(filePath, (error, data) => {
    if (error) return send(res, 404, "Not found", "text/plain; charset=utf-8");
    res.writeHead(200, { "Content-Type": types[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url.startsWith("/api/status")) return apiStatus(res);
    if (req.method === "POST" && req.url.startsWith("/api/settings/key")) return saveKey(req, res);
    if (req.method === "PUT" && req.url.startsWith("/api/upload")) return upload(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/extract-audio")) return extractAudio(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/transcribe")) return transcribe(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/translate")) return translate(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/tts")) return tts(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/export-video")) return exportVideo(req, res);
    if (req.method === "POST" && req.url.startsWith("/api/export-voice")) return exportVoice(req, res);
    return serveFile(req, res);
  } catch (error) {
    send(res, 500, { ok: false, error: error.message });
  }
});

if (require.main === module) {
  server.listen(port, () => {
    console.log(`PanDavOffice is running at http://localhost:${port}`);
    console.log(`Local data: ${workspace}`);
  });
}

module.exports = { server, port };

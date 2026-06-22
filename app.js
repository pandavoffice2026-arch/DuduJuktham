const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const voices = ["km-KH-Piseth", "km-KH-Sreymom", "en-US-Jenny", "en-US-Guy", "ja-JP-Nanami", "ja-JP-Keita"];
const maleVoices = ["km-KH-Piseth", "en-US-Guy", "ja-JP-Keita"];
const femaleVoices = ["km-KH-Sreymom", "en-US-Jenny", "ja-JP-Nanami"];
const voiceLabels = {
  "km-KH-Piseth": "DUDU",
  "km-KH-Sreymom": "JJ-DUDU",
};

const state = {
  rows: [],
  voiceOutputs: [],
  detectedLanguage: "",
  videoUrl: null,
  videoFile: null,
  serverFileId: null,
  tools: null,
  recognizing: false,
  recognition: null,
};

const $ = (id) => document.getElementById(id);
const els = {
  rows: $("subtitleRows"),
  videoInput: $("videoInput"),
  videoPreview: $("videoPreview"),
  videoEmpty: $("videoEmpty"),
  videoName: $("videoName"),
  videoMeta: $("videoMeta"),
  statusText: $("statusText"),
  timelineTrack: $("timelineTrack"),
  timelineScale: $("timelineScale"),
  timelineInfo: $("timelineInfo"),
  progressBar: $("progressBar"),
  progressText: $("progressText"),
  downloadVideo: $("downloadVideo"),
  downloadVoice: $("downloadVoice"),
  micTranscribe: $("micTranscribe"),
  apiTranscribe: $("apiTranscribe"),
  whisperNextBtn: $("whisperNextBtn"),
  subtitleFullBtn: $("subtitleFullBtn"),
  translateFullBtn: $("translateFullBtn"),
  ttsFullBtn: $("ttsFullBtn"),
  exportFinalBtn: $("exportFinalBtn"),
  autoFullBtn: $("autoFullBtn"),
  smoothModeBtn: $("smoothModeBtn"),
  language: $("language"),
  subtitleEngine: $("subtitleEngine"),
  speedMode: $("speedMode"),
  whisperModel: $("whisperModel"),
  transcribeLanguage: $("transcribeLanguage"),
  transcribeLength: $("transcribeLength"),
  translateEngine: $("translateEngine"),
  transcribeStart: $("transcribeStart"),
  exportLength: $("exportLength"),
  exportAudioMode: $("exportAudioMode"),
  defaultVoice: $("defaultVoice"),
  voiceMode: $("voiceMode"),
  apiKeyStatus: $("apiKeyStatus"),
  settingsPanel: $("settingsPanel"),
  backendWarning: $("backendWarning"),
};

function setStatus(text) {
  els.statusText.textContent = text;
}

function setProgress(percent, text) {
  const safe = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  els.progressBar.style.width = `${safe}%`;
  els.progressText.textContent = text || `${safe}%`;
}

function setDownloadLink(payload) {
  if (!payload || !payload.url) {
    els.downloadVideo.classList.add("hidden");
    return;
  }
  els.downloadVideo.href = payload.url;
  els.downloadVideo.download = payload.fileId || "export-video.mp4";
  els.downloadVideo.textContent = `Download Video: ${payload.fileId || "export-video.mp4"}`;
  els.downloadVideo.classList.remove("hidden");
}

function setVoiceDownloadLink(payload) {
  if (!payload || !payload.url) {
    els.downloadVoice.classList.add("hidden");
    return;
  }
  els.downloadVoice.href = payload.url;
  els.downloadVoice.download = payload.fileId || "timeline-voice.wav";
  els.downloadVoice.textContent = `Download Voice: ${payload.fileId || "timeline-voice.wav"}`;
  els.downloadVoice.classList.remove("hidden");
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readTextFile(file) {
  const buffer = await file.arrayBuffer();
  const candidates = ["utf-8", "gb18030", "gbk", "big5"];
  let best = "";
  let bestScore = -Infinity;

  for (const encoding of candidates) {
    try {
      const text = new TextDecoder(encoding).decode(buffer);
      const replacementPenalty = (text.match(/\uFFFD/g) || []).length * 20;
      const cjkScore = (text.match(/[\u3400-\u9fff]/g) || []).length;
      const mojibakePenalty = (text.match(/[ÃÂÅÆÇÈÉÊËàáâãäåæçèéêë]/g) || []).length * 2;
      const arrowScore = text.includes("-->") ? 50 : 0;
      const score = cjkScore + arrowScore - replacementPenalty - mojibakePenalty;
      if (score > bestScore) {
        bestScore = score;
        best = text;
      }
    } catch {
      // Some browsers may not support every legacy encoding name.
    }
  }

  return best;
}

function chunkItems(items, size) {
  const chunks = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function scrollTableToEnd() {
  const wrap = document.querySelector(".table-wrap");
  if (wrap) wrap.scrollTop = wrap.scrollHeight;
}

async function addRowsWithProgress(rows, label, totalDuration) {
  for (const row of rows) {
    state.rows.push(row);
    renderRows();
    scrollTableToEnd();
    const current = state.rows.length;
    setStatus(`${label}: row ${current} added, video time ${row[0]} - ${row[1]}`);
    if (totalDuration) {
      const rowEnd = Math.min(parseTime(row[1]), totalDuration);
      setProgress((rowEnd / totalDuration) * 100, `${formatTime(rowEnd)}/${formatTime(totalDuration)}`);
    }
    await wait(15);
  }
}

function setFlowDisabled(disabled) {
  [
    els.subtitleFullBtn,
    els.translateFullBtn,
    els.ttsFullBtn,
    els.exportFinalBtn,
    els.autoFullBtn,
    els.smoothModeBtn,
    els.apiTranscribe,
    els.whisperNextBtn,
    $("translateBtn"),
    $("ttsBtn"),
    $("watermarkBtn"),
  ].forEach((button) => {
    if (button) button.disabled = disabled;
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  const text = await response.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    const message = text.trim().slice(0, 240) || response.statusText || "Empty server response";
    throw new Error(`Server returned text instead of JSON: ${message}`);
  }
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error || payload.errors?.[0] || response.statusText || "Server did not explain the error.");
  }
  return payload;
}

function parseTime(value) {
  const cleaned = String(value).replace(",", ".").trim();
  const parts = cleaned.split(":").map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(cleaned) || 0;
}

function parseStartInput(value) {
  return parseTime(String(value || "0:00").trim());
}

function formatTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(2).padStart(5, "0");
  return `${minutes}:${secs}`;
}

function srtTime(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const h = String(Math.floor(safe / 3600)).padStart(2, "0");
  const m = String(Math.floor((safe % 3600) / 60)).padStart(2, "0");
  const s = String(Math.floor(safe % 60)).padStart(2, "0");
  const ms = String(Math.round((safe % 1) * 1000)).padStart(3, "0");
  return `${h}:${m}:${s},${ms}`;
}

function updateRow(index, field, value) {
  state.rows[index][field] = value;
  renderTimeline();
}

function deleteRow(index) {
  state.rows.splice(index, 1);
  state.voiceOutputs = state.voiceOutputs.filter((clip) => clip.rowIndex !== index);
  state.voiceOutputs = state.voiceOutputs.map((clip) => ({
    ...clip,
    rowIndex: clip.rowIndex > index ? clip.rowIndex - 1 : clip.rowIndex,
  }));
  renderRows();
  renderTimeline();
  setStatus("Deleted one subtitle row.");
}

function voiceSelect(value, index) {
  return `
    <select aria-label="Voice row ${index + 1}" onchange="updateRow(${index}, 4, this.value)">
      ${voices.map((voice) => `<option value="${escapeAttr(voice)}" ${voice === value ? "selected" : ""}>${voiceLabels[voice] || voice}</option>`).join("")}
    </select>
  `;
}

function speakerValue(row, index) {
  return row[5] || `Speaker ${(index % 2) + 1}`;
}

function renderRows() {
  if (!state.rows.length) {
    els.rows.innerHTML = `
      <tr>
        <td class="empty-cell" colspan="8">
          No subtitles yet. Add a video and click Whisper Local, or import an SRT file.
        </td>
      </tr>
    `;
    renderTimeline();
    return;
  }

  els.rows.innerHTML = state.rows
    .map(
      (row, index) => `
        <tr>
          <td class="index-cell">${index + 1}</td>
          <td><input value="${escapeAttr(row[0])}" onchange="updateRow(${index}, 0, this.value)" /></td>
          <td><input value="${escapeAttr(row[1])}" onchange="updateRow(${index}, 1, this.value)" /></td>
          <td><input value="${escapeAttr(speakerValue(row, index))}" onchange="updateRow(${index}, 5, this.value)" /></td>
          <td><textarea onchange="updateRow(${index}, 2, this.value)">${escapeHtml(row[2])}</textarea></td>
          <td><textarea onchange="updateRow(${index}, 3, this.value)">${escapeHtml(row[3])}</textarea></td>
          <td>${voiceSelect(row[4] || els.defaultVoice.value, index)}</td>
          <td class="delete-cell"><button class="trash-btn" onclick="deleteRow(${index})" title="Delete row" type="button">🗑</button></td>
        </tr>
      `
    )
    .join("");
  renderTimeline();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

function renderTimeline() {
  const clips = state.voiceOutputs;
  const duration = Math.max(60, ...clips.map((clip) => clip.end || 0), Number(els.videoPreview.duration) || 0);
  const timelineWidth = Math.max(900, Math.round(duration * 7));
  const tickCount = Math.min(18, Math.max(8, Math.ceil(duration / 60) + 1));
  const step = duration / (tickCount - 1);
  els.timelineScale.innerHTML = `<div class="timeline-inner" style="width:${timelineWidth}px">${Array.from(
    { length: tickCount },
    (_, i) => `<span>${formatTime(i * step)}</span>`
  ).join("")}</div>`;
  if (!clips.length) {
    els.timelineTrack.innerHTML = `<div class="timeline-empty">No AI voice yet. Click Generate TTS after subtitles are ready.</div>`;
    els.timelineInfo.textContent = "0 AI voice clips";
    return;
  }
  els.timelineTrack.innerHTML = `<div class="timeline-inner timeline-clips" style="width:${timelineWidth}px">` + clips
    .map((clip, index) => {
      const row = state.rows[clip.rowIndex] || [];
      const start = clip.start || parseTime(row[0]);
      const end = Math.max(start + 0.4, clip.end || parseTime(row[1]));
      const left = (start / duration) * 100;
      const width = Math.max(0.7, ((end - start) / duration) * 100);
      const label = `AI Voice ${clip.rowIndex + 1}`;
      return `<button class="clip" type="button" style="left:${left}%;width:${width}%"><strong>${index + 1}</strong><span>${escapeHtml(label)}</span></button>`;
    })
    .join("") + `</div>`;
  els.timelineInfo.textContent = `${clips.length} AI voice clips`;
}

function arrangeVoiceClips(outputs) {
  return outputs.map((output) => {
    const rowIndex = output.index - 1;
    const row = state.rows[rowIndex] || [];
    const originalStart = parseTime(row[0]);
    const originalEnd = parseTime(row[1]);
    const duration = Math.max(0.12, originalEnd - originalStart);
    const start = originalStart;
    const end = originalEnd > originalStart ? originalEnd : start + duration;
    return {
      ...output,
      rowIndex,
      originalStart,
      originalEnd,
      start,
      end,
      duration,
      sourceDuration: Number(output.duration) || 0,
      voice: row[4],
    };
  });
}

function addRow() {
  const lastEnd = state.rows.length ? parseTime(state.rows.at(-1)[1]) : 0;
  state.rows.push([
    formatTime(lastEnd),
    formatTime(lastEnd + 3),
    "New subtitle line",
    "បន្ទាត់បកប្រែថ្មី",
    els.defaultVoice.value,
  ]);
  renderRows();
  setStatus("Added new subtitle row.");
}

function parseSrt(text) {
  const normalized = text.replace(/\r/g, "").trim();
  const blocks = normalized.split(/\n\s*\n/);
  const rows = [];

  for (const block of blocks) {
    const lines = block.split("\n").filter(Boolean);
    const timeLine = lines.find((line) => line.includes("-->"));
    if (!timeLine) continue;
    const [startRaw, endRaw] = timeLine.split("-->").map((part) => part.trim());
    const body = lines.slice(lines.indexOf(timeLine) + 1).join(" ");
    rows.push([
      formatTime(parseTime(startRaw)),
      formatTime(parseTime(endRaw)),
      body,
      "",
      els.defaultVoice.value,
    ]);
  }
  return rows;
}

function exportSrt(rows = state.rows, offsetSeconds = 0) {
  return rows
    .map((row, index) => `${index + 1}\n${srtTime(parseTime(row[0]))} --> ${srtTime(parseTime(row[1]))}\n${row[3] || row[2]}\n`)
    .map((block, index) => {
      if (!offsetSeconds) return block;
      const row = rows[index];
      return `${index + 1}\n${srtTime(Math.max(0, parseTime(row[0]) - offsetSeconds))} --> ${srtTime(Math.max(0.1, parseTime(row[1]) - offsetSeconds))}\n${row[3] || row[2]}\n`;
    })
    .join("\n");
}

function rowsInRange(startSeconds, endSeconds) {
  if (!endSeconds) return state.rows;
  return state.rows.filter((row) => {
    const start = parseTime(row[0]);
    const end = parseTime(row[1]);
    return end > startSeconds && start < endSeconds;
  });
}

function voicesInRange(startSeconds, endSeconds) {
  const clips = state.voiceOutputs.filter((clip) => !endSeconds || (clip.end > startSeconds && clip.start < endSeconds));
  return clips.map((clip) => ({
    fileId: clip.fileId,
    start: Math.max(0, clip.start - startSeconds),
    end: Math.max(0, clip.end - startSeconds),
  }));
}

function exportTxt() {
  return state.rows.map((row) => row[3] || row[2]).join("\n");
}

function exportVtt() {
  return `WEBVTT\n\n${state.rows
    .map((row, index) => `${index + 1}\n${srtTime(parseTime(row[0])).replace(",", ".")} --> ${srtTime(parseTime(row[1])).replace(",", ".")}\n${row[3] || row[2]}\n`)
    .join("\n")}`;
}

function download(filename, text, type = "text/plain") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function assignVoices() {
  state.rows = state.rows.map((row, index) => {
    const next = [...row];
    if (els.voiceMode.value === "selected") {
      next[4] = els.defaultVoice.value;
      return next;
    }
    const speaker = speakerValue(next, index);
    const speakerNumber = Number(String(speaker).match(/\d+/)?.[0] || ((index % 2) + 1));
    const voiceList = speakerNumber % 2 === 1 ? maleVoices : femaleVoices;
    next[4] = voiceList[0];
    next[5] = speaker;
    return next;
  });
  renderRows();
  if (els.voiceMode.value === "selected") {
    setStatus(`Assigned ${voiceLabels[els.defaultVoice.value] || els.defaultVoice.value} to all subtitle rows.`);
  } else {
    setStatus("Assigned male/female voices by Speaker. Speaker 1 = male, Speaker 2 = female.");
  }
}

function applySmoothMode() {
  els.subtitleEngine.value = "deepgram";
  els.speedMode.value = "normal";
  els.whisperModel.value = "small";
  if (els.transcribeLanguage.value === "auto") els.transcribeLanguage.value = "zh";
  els.transcribeLength.value = "600";
  els.exportLength.value = "1200";
  els.language.value = "km-KH";
  setStatus("Smooth Mode ready: Deepgram subtitle, Chinese language, 10-minute subtitle chunks, 20-minute export.");
}

function languageCode(value) {
  return {
    "km-KH": "km",
    "en-US": "en",
    "th-TH": "th",
    "zh-CN": "zh-CN",
    "ja-JP": "ja",
  }[value] || "zh-CN";
}

function sourceLanguageForTranslate() {
  const selected = els.transcribeLanguage.value;
  if (selected && selected !== "auto") return selected === "zh" ? "zh-CN" : selected;
  const detected = state.detectedLanguage || "";
  if (detected && detected !== "auto") return detected === "zh" ? "zh-CN" : detected;
  return "";
}

function speedProfile() {
  return els.speedMode.value === "draft"
    ? { mode: "draft", chunkSeconds: 600, model: "tiny" }
    : { mode: "normal", chunkSeconds: 300, model: els.whisperModel.value };
}

async function translateSimple(force = false) {
  if (!state.rows.length) {
    setStatus("No subtitle rows to translate. Run Whisper Local first.");
    return;
  }

  const target = languageCode(els.language.value);
  const jobs = state.rows
    .map((row, index) => ({ index, text: row[2] }))
    .filter((job) => (force || !state.rows[job.index][3]) && job.text.trim());
  if (!jobs.length) {
    setStatus("All rows already have translated text.");
    return;
  }

  $("translateBtn").disabled = true;
  if (els.translateFullBtn) els.translateFullBtn.disabled = true;
  setStatus(`Translating ${jobs.length} rows to ${target}...`);
  setProgress(0, "0%");
  try {
    const chunks = chunkItems(jobs, 45);
    let translatedCount = 0;
    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const chunk = chunks[chunkIndex];
      setStatus(`Translate Full Subtitle: batch ${chunkIndex + 1}/${chunks.length}, rows ${translatedCount + 1}-${translatedCount + chunk.length}...`);
      const payload = await api("/api/translate", {
        method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            target,
          engine: els.translateEngine.value,
          source: sourceLanguageForTranslate(),
            rows: chunk.map((job) => ({ text: job.text })),
          }),
        });
      for (let index = 0; index < chunk.length; index += 1) {
        const job = chunk[index];
        state.rows[job.index][3] = payload.translations[index] || "";
        translatedCount += 1;
        renderRows();
        const row = state.rows[job.index];
        setStatus(`Translate Full Subtitle: row ${job.index + 1}/${state.rows.length} done, time ${row[0]} - ${row[1]}`);
        setProgress((translatedCount / jobs.length) * 100, `${translatedCount}/${jobs.length}`);
        await wait(8);
      }
      scrollTableToEnd();
    }
    setStatus(`Translate done: ${translatedCount} subtitle rows translated to ${target}.`);
    setProgress(100, "100%");
  } catch (error) {
    setStatus(`Translate failed: ${error.message}`);
  } finally {
    $("translateBtn").disabled = false;
    if (els.translateFullBtn) els.translateFullBtn.disabled = false;
  }
}

function startLocalSpeech() {
  if (!SpeechRecognition) {
    setStatus("Browser does not support local speech recognition. Try Chrome/Edge or API mode.");
    return;
  }
  if (state.recognizing) {
    state.recognition.stop();
    state.recognizing = false;
    els.micTranscribe.textContent = "🎙️ Speech Local";
    setStatus("Stopped microphone transcript.");
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = els.language.value;
  recognition.continuous = true;
  recognition.interimResults = false;
  const startedAt = state.rows.length ? parseTime(state.rows.at(-1)[1]) : 0;
  let cursor = startedAt;

  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const text = event.results[i][0].transcript.trim();
      if (!event.results[i].isFinal || !text) continue;
      const duration = Math.max(2, Math.min(6, text.length / 14));
      state.rows.push([formatTime(cursor), formatTime(cursor + duration), text, "", els.defaultVoice.value]);
      cursor += duration;
    }
    renderRows();
  };

  recognition.onerror = (event) => setStatus(`Microphone issue: ${event.error}`);
  recognition.onend = () => {
    if (state.recognizing) recognition.start();
  };
  recognition.start();
  state.recognition = recognition;
  state.recognizing = true;
  els.micTranscribe.textContent = "■ Stop Speech";
  setStatus("Listening with browser speech recognition...");
}

async function uploadCurrentVideo() {
  if (!state.videoFile) {
    setStatus("Add video/audio first.");
    return null;
  }
  if (state.serverFileId) return state.serverFileId;

  setStatus("Uploading file to local backend...");
  const payload = await api(`/api/upload?name=${encodeURIComponent(state.videoFile.name)}`, {
    method: "PUT",
    body: state.videoFile,
  });
  state.serverFileId = payload.fileId;
  setStatus(`Local backend loaded: ${payload.name}`);
  return payload.fileId;
}

async function extractAudio() {
  try {
    const fileId = await uploadCurrentVideo();
    if (!fileId) return;
    setStatus("Extracting audio with FFmpeg...");
    const payload = await api("/api/extract-audio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId }),
    });
    setStatus(`Audio extracted: ${payload.fileId}`);
  } catch (error) {
    setStatus(`Extract audio failed: ${error.message}`);
  }
}

async function apiTranscribe() {
  return runWhisper(false);
}

async function whisperNext() {
  return runWhisper(true);
}

async function runWhisper(append) {
  try {
    const fileId = await uploadCurrentVideo();
    if (!fileId) return;
    els.apiTranscribe.disabled = true;
    els.whisperNextBtn.disabled = true;
    const maxSeconds = Number(els.transcribeLength.value || 0);
    const lastEnd = state.rows.length ? parseTime(state.rows.at(-1)[1]) : 0;
    const startSeconds = append ? lastEnd : parseStartInput(els.transcribeStart.value);
    const lengthText = maxSeconds ? `${Math.round(maxSeconds / 60)} minute(s)` : "full video";
    setStatus(`Whisper is transcribing from ${formatTime(startSeconds)} for ${lengthText}. ${append ? "Appending next part..." : "Short mode is faster..."}`);
    const { payload, newRows } = await transcribeSegment(fileId, startSeconds, maxSeconds);
    state.rows = append ? state.rows.concat(newRows) : newRows;
    state.voiceOutputs = [];
    state.detectedLanguage = payload.language || "";
    renderRows();
    if (append && state.rows.length) {
      els.transcribeStart.value = state.rows.at(-1)[1];
    }
    setStatus(`Whisper done. Added ${newRows.length} rows. Total rows: ${state.rows.length}. Detected language: ${payload.language}`);
  } catch (error) {
    setStatus(`Whisper failed: ${error.message}`);
  } finally {
    els.apiTranscribe.disabled = false;
    els.whisperNextBtn.disabled = false;
  }
}

async function transcribeSegment(fileId, startSeconds, maxSeconds) {
  const profile = speedProfile();
  const payload = await api("/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileId,
      model: profile.model,
      language: els.transcribeLanguage.value,
      maxSeconds,
      startSeconds,
      speedMode: profile.mode,
      engine: els.subtitleEngine.value,
    }),
  });
  const newRows = payload.segments.map((segment) => [
    formatTime(segment.start + (payload.startOffset || 0)),
    formatTime(segment.end + (payload.startOffset || 0)),
    segment.text,
    "",
    els.defaultVoice.value,
    segment.speaker !== undefined ? `Speaker ${Number(segment.speaker) + 1}` : "",
  ]);
  return { payload, newRows };
}

async function subtitleFullVideo(options = {}) {
  const duration = Number(els.videoPreview.duration) || 0;
  if (!state.videoFile || !duration) {
    setStatus("Add a video first, then wait until the preview shows duration.");
    return false;
  }

  const fileId = await uploadCurrentVideo();
  if (!fileId) return false;

  const profile = speedProfile();
  const chunkSeconds = profile.chunkSeconds;
  const total = Math.ceil(duration / chunkSeconds);
  state.rows = [];
  state.voiceOutputs = [];
  state.detectedLanguage = "";
  renderRows();
  setProgress(0, "0%");
  if (!options.keepButtons) setFlowDisabled(true);

  try {
    for (let start = 0; start < duration; start += chunkSeconds) {
      const part = Math.floor(start / chunkSeconds) + 1;
      const size = Math.min(chunkSeconds, duration - start);
      setStatus(`Subtitle Full Video: part ${part}/${total}, from ${formatTime(start)} to ${formatTime(start + size)}...`);
      const { payload, newRows } = await transcribeSegment(fileId, start, size);
      state.detectedLanguage = payload.language || state.detectedLanguage;
      await addRowsWithProgress(newRows, `Subtitle Full Video part ${part}/${total}`, duration);
      if (!newRows.length) {
        setStatus(`Subtitle Full Video: part ${part}/${total} finished but found 0 subtitles. Try Settings > Subtitle Engine: Deepgram Cloud and Transcribe Language: Chinese/English instead of Auto.`);
      }
      setProgress((Math.min(start + size, duration) / duration) * 100, `${formatTime(Math.min(start + size, duration))}/${formatTime(duration)}`);
      await wait(50);
    }
    if (!state.rows.length) {
      setStatus("Subtitle finished but found 0 rows. Choose Settings > Subtitle Engine: Deepgram Cloud and set Transcribe Language to the video language, then try again.");
    } else {
      setStatus(`Subtitle done for full video. Total subtitle rows: ${state.rows.length}.`);
    }
    setProgress(100, "100%");
    return true;
  } catch (error) {
    setStatus(`Subtitle Full Video failed: ${error.message}`);
    return false;
  } finally {
    if (!options.keepButtons) setFlowDisabled(false);
  }
}

async function generateTts() {
  try {
    if (!state.rows.length) {
      setStatus("No subtitle rows for TTS.");
      return;
    }
    assignVoices();
    const jobs = state.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => (row[3] || row[2] || "").trim());
    const chunks = chunkItems(jobs, 10);
    const generatedOutputs = [];
    state.voiceOutputs = [];
    renderTimeline();
    setProgress(0, "0%");
    setStatus(`Generate TTS Full: creating ${jobs.length} AI voice clips...`);

    for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex += 1) {
      const chunk = chunks[chunkIndex];
      setStatus(`Generate TTS Full: batch ${chunkIndex + 1}/${chunks.length}, rows ${chunk[0].index + 1}-${chunk.at(-1).index + 1}...`);
      const payload = await api("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: chunk.map(({ row, index }) => ({
            index: index + 1,
            start: parseTime(row[0]),
            end: parseTime(row[1]),
            text: row[2],
            translated: row[3],
            voice: row[4],
          })),
        }),
      });

      if (payload.errors?.length) {
        setStatus(`Generate TTS warning: ${payload.errors[0]}`);
      }
      for (const output of payload.outputs || []) {
        generatedOutputs.push(output);
        state.voiceOutputs = arrangeVoiceClips(generatedOutputs);
        renderTimeline();
        const row = state.rows[output.index - 1] || [];
        setStatus(`Generate TTS Full: voice ${generatedOutputs.length}/${jobs.length} ready, row ${output.index}, time ${row[0]} - ${row[1]}`);
        setProgress((generatedOutputs.length / jobs.length) * 100, `${generatedOutputs.length}/${jobs.length}`);
        await wait(20);
      }
    }
    setStatus(`TTS done: ${state.voiceOutputs.length} AI voice clips ready on Timeline.`);
    setProgress(100, "100%");
  } catch (error) {
    setStatus(`TTS failed: ${error.message || "Voice engine could not create audio. Try DUDU/JJ-DUDU again after restarting."}`);
  }
}

async function exportVideo() {
  try {
    setDownloadLink(null);
    setProgress(5, "Preparing");
    const fileId = await uploadCurrentVideo();
    if (!fileId) return;
    const hasVoice = state.voiceOutputs.length > 0;
    if (state.rows.length && !hasVoice) {
      setStatus("No AI voice on Timeline yet. Click 3 Generate TTS Full first, then export final video.");
      return;
    }
    const startSeconds = parseStartInput(els.transcribeStart.value);
    const exportSeconds = Number(els.exportLength.value || 0);
    const endSeconds = exportSeconds ? startSeconds + exportSeconds : 0;
    const exportRows = rowsInRange(startSeconds, endSeconds);
    const exportVoices = voicesInRange(startSeconds, endSeconds);
    const lengthText = exportSeconds ? `${Math.round(exportSeconds / 60)} minutes` : "full video";
    setStatus(hasVoice ? `Exporting ${lengthText}: removing original audio and adding Timeline AI voices...` : `Exporting ${lengthText} with subtitles...`);
    setProgress(25, "Exporting");
    const payload = await api("/api/export-video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileId,
        srt: exportSrt(exportRows, startSeconds),
        mode: hasVoice ? "dub" : "soft",
        audioMode: "replace",
        startSeconds,
        endSeconds,
        voiceOutputs: exportVoices,
      }),
    });
    setStatus(hasVoice ? `Dubbed video ready: ${payload.fileId}` : `Exported video ready: ${payload.fileId}`);
    setProgress(100, "100%");
    setDownloadLink(payload);
    els.videoPreview.src = payload.url;
    els.videoPreview.classList.add("has-video");
  } catch (error) {
    const message = error.message === "Failed to fetch"
      ? "Export video failed: server stopped during export. Close the black server window, open START_HERE again, then click Export once more."
      : `Export video failed: ${error.message}`;
    setStatus(message);
  }
}

async function exportVoice() {
  try {
    if (!state.voiceOutputs.length) {
      setStatus("No AI voice on Timeline yet. Click Generate TTS Full first.");
      return;
    }
    setVoiceDownloadLink(null);
    setProgress(10, "Voice");
    setStatus("Exporting Timeline AI voice...");
    const payload = await api("/api/export-voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        voiceOutputs: state.voiceOutputs.map((clip) => ({
          fileId: clip.fileId,
          start: clip.start,
          end: clip.end,
        })),
      }),
    });
    setVoiceDownloadLink(payload);
    setProgress(100, "100%");
    setStatus(`Voice ready: ${payload.fileId}`);
  } catch (error) {
    setStatus(`Export voice failed: ${error.message}`);
  }
}

async function autoFullWorkflow() {
  setFlowDisabled(true);
  try {
    setStatus("Auto Full AI: step 1/4 creating subtitles for the full video...");
    const subtitleOk = await subtitleFullVideo({ keepButtons: true });
    if (!subtitleOk) return;
    setStatus(`Auto Full AI: step 2/4 translating ${state.rows.length} subtitle rows...`);
    await translateSimple(true);
    assignVoices();
    setStatus("Auto Full AI: step 3/4 generating Timeline voices...");
    await generateTts();
    setStatus(`Auto Full AI done: Subtitle full, Translate full, TTS full, Timeline full (${state.voiceOutputs.length} clips). Click Export Final Video when ready.`);
  } catch (error) {
    setStatus(`Auto Full AI failed: ${error.message}`);
  } finally {
    setFlowDisabled(false);
  }
}

async function checkTools() {
  if (location.protocol === "file:") {
    els.backendWarning.classList.remove("hidden");
    setStatus("Open with START_HERE. Direct index.html cannot connect to the local backend.");
    return;
  }
  try {
    const payload = await api("/api/status");
    state.tools = payload.tools;
    const ready = [
      payload.tools.ffmpeg ? "FFmpeg ok" : "FFmpeg missing",
      payload.tools.deepgram ? "Deepgram ok" : "Deepgram key not set",
      payload.tools.fasterWhisper ? "Whisper ok" : "Whisper missing",
      payload.tools.edgeTts ? "TTS ok" : "TTS missing",
    ].join(" | ");
    els.apiKeyStatus.textContent = payload.tools.deepgram ? "Deepgram saved" : "Deepgram missing";
    setStatus(ready);
  } catch {
    setStatus("Backend not connected. Open with the .bat launcher.");
  }
}

function saveProject() {
  download(
    "vocal-studio-project.json",
    JSON.stringify(
      { rows: state.rows, voiceOutputs: state.voiceOutputs, language: els.language.value, defaultVoice: els.defaultVoice.value },
      null,
      2
    ),
    "application/json"
  );
}

function loadProject(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const project = JSON.parse(reader.result);
    state.rows = project.rows || [];
    state.voiceOutputs = project.voiceOutputs || [];
    els.language.value = project.language || els.language.value;
    els.defaultVoice.value = project.defaultVoice || els.defaultVoice.value;
    renderRows();
    setStatus("Project loaded.");
  };
  reader.readAsText(file);
}

els.videoInput.addEventListener("change", () => {
  const file = els.videoInput.files[0];
  if (!file) return;
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  state.videoFile = file;
  state.serverFileId = null;
  state.videoUrl = URL.createObjectURL(file);
  els.videoPreview.src = state.videoUrl;
  els.videoPreview.classList.add("has-video");
  els.videoEmpty.style.display = "none";
  els.videoName.textContent = file.name;
  setStatus(`Loaded video: ${file.name}`);
});

els.videoPreview.addEventListener("loadedmetadata", () => {
  els.videoMeta.textContent = `${formatTime(els.videoPreview.duration)} duration`;
});

$("addRowBtn").addEventListener("click", addRow);
$("srtInput").addEventListener("change", () => {
  const file = $("srtInput").files[0];
  if (!file) return;
  readTextFile(file).then((text) => {
    const parsed = parseSrt(text);
    state.rows = parsed.length ? parsed : state.rows;
    state.voiceOutputs = [];
    renderRows();
    setStatus(parsed.length ? `Imported ${parsed.length} SRT rows.` : "Could not find SRT timing blocks.");
  }).catch((error) => {
    setStatus(`Import SRT failed: ${error.message}`);
  });
});
$("exportSrt").addEventListener("click", () => download("subtitle.srt", exportSrt()));
$("exportTxt").addEventListener("click", () => download("transcript.txt", exportTxt()));
$("exportVtt").addEventListener("click", () => download("subtitle.vtt", exportVtt()));
$("exportVoice").addEventListener("click", exportVoice);
$("assignVoiceBtn").addEventListener("click", assignVoices);
$("translateBtn").addEventListener("click", translateSimple);
els.subtitleFullBtn.addEventListener("click", subtitleFullVideo);
els.translateFullBtn.addEventListener("click", () => translateSimple(true));
els.ttsFullBtn.addEventListener("click", generateTts);
els.exportFinalBtn.addEventListener("click", exportVideo);
els.micTranscribe.addEventListener("click", startLocalSpeech);
els.apiTranscribe.addEventListener("click", apiTranscribe);
els.whisperNextBtn.addEventListener("click", whisperNext);
$("extractAudioBtn").addEventListener("click", extractAudio);
$("ttsBtn").addEventListener("click", generateTts);
$("smoothModeBtn").addEventListener("click", applySmoothMode);
$("autoFullBtn").addEventListener("click", autoFullWorkflow);
els.defaultVoice.addEventListener("change", () => {
  if (els.voiceMode.value === "selected" && state.rows.length) assignVoices();
});
els.voiceMode.addEventListener("change", () => {
  if (state.rows.length) assignVoices();
});
$("settingsBtn").addEventListener("click", () => els.settingsPanel.classList.toggle("closed"));
$("closeSettings").addEventListener("click", () => els.settingsPanel.classList.add("closed"));
$("saveProject").addEventListener("click", saveProject);
$("loadProjectFile").addEventListener("change", () => {
  const file = $("loadProjectFile").files[0];
  if (file) loadProject(file);
});
$("watermarkBtn").addEventListener("click", exportVideo);

renderRows();
checkTools();

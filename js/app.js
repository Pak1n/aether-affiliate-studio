import { getTheme, setTheme, getApiKey, setApiKey, getVoice, setVoice } from "./config-storage.js";
import { extractLinkHint, generateSelfCorrectedScript, splitToSingleLines } from "./ai-pipeline.js";
import { synthesizeThaiVoice } from "./tts-engine.js";
import { VideoCompositor } from "./video-compositor.js";

const themeBtn = document.getElementById("btnToggleTheme");
const apiToggleBtn = document.getElementById("btnToggleApi");
const apiPanel = document.getElementById("apiPanel");
const apiKeyInput = document.getElementById("geminiApiKey");
const voiceSelect = document.getElementById("voiceSelect");
const saveApiBtn = document.getElementById("btnSaveApi");
const modeButtons = document.querySelectorAll(".mode-btn");
const productUrlInput = document.getElementById("productUrl");
const mediaInput = document.getElementById("mediaInput");
const mediaPreviewList = document.getElementById("mediaPreviewList");
const runBtn = document.getElementById("btnRunPipeline");
const statusLog = document.getElementById("statusLog");
const scriptOutput = document.getElementById("scriptOutput");
const captionLinesPreview = document.getElementById("captionLinesPreview");
const safeZoneBtn = document.getElementById("btnToggleSafeZone");
const safeZoneGuide = document.getElementById("safeZoneGuide");
const videoCanvas = document.getElementById("videoCanvas");
const voiceAudio = document.getElementById("voiceAudio");
const playBtn = document.getElementById("btnPlayPreview");
const exportBtn = document.getElementById("btnExportVideo");

let selectedMode = "auto";
let selectedFiles = [];
const compositor = new VideoCompositor(videoCanvas, voiceAudio);

function init() {
  const initialTheme = getTheme();
  setTheme(initialTheme);
  syncThemeButton(initialTheme);

  apiKeyInput.value = getApiKey();
  voiceSelect.value = getVoice();
  compositor.drawFrame(0);
}

function syncThemeButton(theme) {
  themeBtn.textContent = theme === "light" ? "โหมดมืด" : "โหมดสว่าง";
}

themeBtn.addEventListener("click", () => {
  const next = getTheme() === "light" ? "dark" : "light";
  setTheme(next);
  syncThemeButton(next);
});

apiToggleBtn.addEventListener("click", () => {
  apiPanel.classList.toggle("hidden");
});

saveApiBtn.addEventListener("click", () => {
  setApiKey(apiKeyInput.value);
  setVoice(voiceSelect.value);
  apiPanel.classList.add("hidden");
  statusLog.textContent = "บันทึก API Key และเสียงพากย์เรียบร้อยแล้ว";
});

modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    modeButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    selectedMode = btn.dataset.mode;
  });
});

mediaInput.addEventListener("change", () => {
  selectedFiles = Array.from(mediaInput.files || []);
  mediaPreviewList.textContent = selectedFiles.length
    ? `แนบไฟล์แล้ว ${selectedFiles.length} รายการ: ${selectedFiles.map((f) => f.name).join(", ")}`
    : "";
  compositor.setAssets(selectedFiles, splitToSingleLines(scriptOutput.value));
});

safeZoneBtn.addEventListener("click", () => {
  const isHidden = safeZoneGuide.classList.toggle("hidden");
  safeZoneBtn.textContent = isHidden ? "กรอบ Safe Zone: ปิด" : "กรอบ Safe Zone: เปิด";
  safeZoneBtn.classList.toggle("active-toggle", !isHidden);
});

scriptOutput.addEventListener("input", () => {
  const lines = splitToSingleLines(scriptOutput.value);
  renderCaptionPills(lines);
  compositor.setAssets(selectedFiles, lines);
});

function renderCaptionPills(lines) {
  captionLinesPreview.innerHTML = lines
    .map((line) => `<span class="caption-pill">${escapeHtml(line)}</span>`)
    .join("");
}

runBtn.addEventListener("click", async () => {
  const rawInput = productUrlInput.value.trim();
  if (!rawInput && selectedFiles.length === 0) {
    statusLog.textContent = "กรุณาวางลิงก์สินค้า พิมพ์สเปก หรือแนบรูป/คลิปก่อนครับ";
    return;
  }

  runBtn.disabled = true;
  try {
    statusLog.textContent = "[1/4] กำลังอ่านข้อมูลสินค้า...";
    const contextText = await extractLinkHint(rawInput || "สินค้าปักตะกร้า");

    statusLog.textContent = "[2/4] กำลังคิดสคริปต์ วิจารณ์ และปรับแก้เอง...";
    const apiKey = getApiKey();
    const voiceName = voiceSelect.value;
    const result = await generateSelfCorrectedScript({
      apiKey,
      productContext: contextText,
      mode: selectedMode
    });

    scriptOutput.value = result.fullScript;
    renderCaptionPills(result.singleLineCaptions);
    compositor.setAssets(selectedFiles, result.singleLineCaptions);

    statusLog.textContent = `[3/4] วิจารณ์และแก้แล้ว (${result.critiqueSummary}) — กำลังพากย์เสียง...`;
    if (apiKey) {
      const { blob, fromCache } = await synthesizeThaiVoice({
        apiKey,
        scriptText: result.fullScript,
        voiceName
      });
      voiceAudio.src = URL.createObjectURL(blob);
      statusLog.textContent = `[4/4] พร้อมพรีวิว${fromCache ? " (ใช้เสียงจากแคช ประหยัดโทเคน)" : " (พากย์ใหม่จาก AI Studio)"}`;
    } else {
      statusLog.textContent = "[4/4] สร้างสคริปต์และซับบรรทัดเดียวเสร็จแล้ว (ใส่ API Key เพื่อเปิดเสียงพากย์ AI Studio)";
    }
  } catch (err) {
    statusLog.textContent = `เกิดข้อผิดพลาด: ${err.message}`;
  } finally {
    runBtn.disabled = false;
  }
});

playBtn.addEventListener("click", () => {
  compositor.playPreview();
});

exportBtn.addEventListener("click", async () => {
  exportBtn.disabled = true;
  statusLog.textContent = "กำลังเรนเดอร์วิดีโอ 1080x1920 แบบคลีน (ไม่ระบุแพลตฟอร์ม)...";
  try {
    const blob = await compositor.exportVideo(12);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `affiliate-clean-${Date.now()}.webm`;
    a.click();
    statusLog.textContent = "ส่งออกวิดีโอเสร็จแล้ว กดเล่นพรีวิวหรืออัปโหลดใช้งานได้เลย";
  } catch (err) {
    statusLog.textContent = `ส่งออกวิดีโอไม่สำเร็จ: ${err.message}`;
  } finally {
    exportBtn.disabled = false;
  }
});

function escapeHtml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

init();

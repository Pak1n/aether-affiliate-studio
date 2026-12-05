import { Store } from "./store.js";
import {
  discoverAvailableModels,
  fetchProductSummary,
  fileToInlinePart,
  createScriptSinglePass,
  generateVoiceTrack,
  chunkIntoSingleLines
} from "./gemini-client.js";
import { AffiliateVideoRenderer } from "./renderer.js";

const el = {
  btnTheme: document.getElementById("btnTheme"),
  btnOpenSettings: document.getElementById("btnOpenSettings"),
  btnCloseSettings: document.getElementById("btnCloseSettings"),
  settingsDrawer: document.getElementById("settingsDrawer"),
  inputApiKey: document.getElementById("inputApiKey"),
  selectVoice: document.getElementById("selectVoice"),
  selectTextModel: document.getElementById("selectTextModel"),
  btnSaveSettings: document.getElementById("btnSaveSettings"),
  modelDiscoveryNote: document.getElementById("modelDiscoveryNote"),
  apiStatusPill: document.getElementById("apiStatusPill"),
  apiStatusText: document.getElementById("apiStatusText"),
  inputProduct: document.getElementById("inputProduct"),
  strategyButtons: document.querySelectorAll(".seg-btn"),
  inputFiles: document.getElementById("inputFiles"),
  fileCounter: document.getElementById("fileCounter"),
  assetStrip: document.getElementById("assetStrip"),
  btnGenerateAll: document.getElementById("btnGenerateAll"),
  steps: document.querySelectorAll(".step"),
  liveFeedback: document.getElementById("liveFeedback"),
  editorScript: document.getElementById("editorScript"),
  critiqueTag: document.getElementById("critiqueTag"),
  subtitleChips: document.getElementById("subtitleChips"),
  btnSafeZone: document.getElementById("btnSafeZone"),
  safeOverlay: document.getElementById("safeOverlay"),
  stageCanvas: document.getElementById("stageCanvas"),
  audioPlayer: document.getElementById("audioPlayer"),
  btnPreview: document.getElementById("btnPreview"),
  btnDownload: document.getElementById("btnDownload")
};

let currentStrategy = "auto";
let uploadedFiles = [];
let detectedRemoteImages = [];
const renderer = new AffiliateVideoRenderer(el.stageCanvas, el.audioPlayer);

async function bootstrap() {
  Store.setTheme(Store.getTheme());
  el.inputApiKey.value = Store.getApiKey();
  el.selectVoice.value = Store.getVoice();
  renderer.renderAt(0);

  if (Store.getApiKey()) {
    await verifyAndPopulateModels(Store.getApiKey(), true);
  }
}

async function verifyAndPopulateModels(apiKey, silent = false) {
  try {
    const { textModels, ttsModels } = await discoverAvailableModels(apiKey);
    el.selectTextModel.innerHTML = `<option value="auto">เลือกอัตโนมัติ (${textModels[0] || "พร้อมใช้"})</option>`;
    for (const m of textModels) {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = m;
      el.selectTextModel.appendChild(opt);
    }
    const savedModel = Store.getTextModel();
    if (textModels.includes(savedModel)) {
      el.selectTextModel.value = savedModel;
    }

    el.apiStatusPill.classList.remove("offline");
    el.apiStatusPill.classList.add("online");
    el.apiStatusText.textContent = `เชื่อมต่อแล้ว (${textModels.length} โมเดล)`;
    el.modelDiscoveryNote.textContent = `พบโมเดลข้อความ ${textModels.length} รุ่น และโมเดลเสียง ${ttsModels.length} รุ่น`;
    if (!silent) {
      el.liveFeedback.textContent = "เชื่อมต่อ Google AI Studio สำเร็จ พร้อมสร้างวิดีโออัตโนมัติ";
    }
  } catch (err) {
    el.apiStatusPill.classList.remove("online");
    el.apiStatusPill.classList.add("offline");
    el.apiStatusText.textContent = "คีย์มีปัญหา";
    el.modelDiscoveryNote.textContent = err.message;
    if (!silent) {
      el.liveFeedback.textContent = err.message;
    }
  }
}

function setStepState(stepNumber, state) {
  el.steps.forEach((node) => {
    const num = Number(node.dataset.step);
    if (num < stepNumber) {
      node.classList.remove("running");
      node.classList.add("done");
    } else if (num === stepNumber) {
      node.classList.remove("done", "running");
      if (state) node.classList.add(state);
    } else {
      node.classList.remove("done", "running");
    }
  });
}

function renderSubtitleChips(lines) {
  el.subtitleChips.innerHTML = lines
    .map((line) => `<span class="sub-chip">${escapeHtml(line)}</span>`)
    .join("");
}

el.btnTheme.addEventListener("click", () => {
  const next = Store.getTheme() === "light" ? "dark" : "light";
  Store.setTheme(next);
});

el.btnOpenSettings.addEventListener("click", () => {
  el.settingsDrawer.classList.remove("hidden");
});

el.btnCloseSettings.addEventListener("click", () => {
  el.settingsDrawer.classList.add("hidden");
});

el.btnSaveSettings.addEventListener("click", async () => {
  const key = el.inputApiKey.value.trim();
  Store.setApiKey(key);
  Store.setVoice(el.selectVoice.value);
  Store.setTextModel(el.selectTextModel.value);

  if (!key) {
    el.modelDiscoveryNote.textContent = "กรุณาวาง API Key จาก Google AI Studio ก่อนบันทึก";
    return;
  }
  el.btnSaveSettings.disabled = true;
  await verifyAndPopulateModels(key, false);
  el.btnSaveSettings.disabled = false;
  el.settingsDrawer.classList.add("hidden");
});

el.strategyButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    el.strategyButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentStrategy = btn.dataset.strategy;
  });
});

el.inputFiles.addEventListener("change", () => {
  uploadedFiles = Array.from(el.inputFiles.files || []);
  el.fileCounter.textContent = `${uploadedFiles.length} ไฟล์`;
  el.assetStrip.innerHTML = uploadedFiles
    .map((f) => `<span class="asset-tag">${escapeHtml(f.name)}</span>`)
    .join("");
  renderer.loadMedia(uploadedFiles, chunkIntoSingleLines(el.editorScript.value), detectedRemoteImages);
});

el.editorScript.addEventListener("input", () => {
  const lines = chunkIntoSingleLines(el.editorScript.value);
  renderSubtitleChips(lines);
  renderer.setCaptions(lines);
});

el.btnSafeZone.addEventListener("click", () => {
  const hidden = el.safeOverlay.classList.toggle("hidden");
  el.btnSafeZone.classList.toggle("active", !hidden);
});

el.btnGenerateAll.addEventListener("click", async () => {
  const apiKey = Store.getApiKey();
  if (!apiKey) {
    el.settingsDrawer.classList.remove("hidden");
    el.liveFeedback.textContent = "กรุณาใส่ Google AI Studio API Key ก่อนเริ่มสร้างครับ";
    return;
  }

  const productRaw = el.inputProduct.value.trim();
  if (!productRaw && uploadedFiles.length === 0) {
    el.liveFeedback.textContent = "กรุณาวางลิงก์สินค้าหรือแนบรูป/พิมพ์รายละเอียดสินค้าก่อนครับ";
    return;
  }

  el.btnGenerateAll.disabled = true;
  try {
    setStepState(1, "running");
    el.liveFeedback.textContent = "กำลังดูข้อมูลและรูปสินค้า...";
    const summary = await fetchProductSummary(productRaw || "สินค้าที่แนบรูป");
    detectedRemoteImages = summary.imageUrls || [];

    const imageFilesOnly = uploadedFiles.filter((f) => f.type.startsWith("image/"));
    const imageParts = await Promise.all(imageFilesOnly.slice(0, 2).map(fileToInlinePart));

    setStepState(2, "running");
    el.liveFeedback.textContent = "AI กำลังดูสินค้า แต่งเรื่องสนุกๆ วิจารณ์ และแก้สคริปต์เอง...";
    const scriptResult = await createScriptSinglePass({
      apiKey,
      productInfo: summary.text,
      strategy: currentStrategy,
      preferredModel: Store.getTextModel(),
      imageParts
    });

    el.editorScript.value = scriptResult.finalScript;
    el.critiqueTag.classList.remove("hidden");
    renderSubtitleChips(scriptResult.captions);
    renderer.loadMedia(uploadedFiles, scriptResult.captions, detectedRemoteImages);

    setStepState(3, "running");
    el.liveFeedback.textContent = `แก้สคริปต์แล้ว (${scriptResult.critiqueNote}) — กำลังพากย์เสียง...`;
    const voiceResult = await generateVoiceTrack({
      apiKey,
      script: scriptResult.finalScript,
      voiceName: Store.getVoice()
    });

    if (voiceResult.blob) {
      el.audioPlayer.src = URL.createObjectURL(voiceResult.blob);
    } else {
      el.audioPlayer.removeAttribute("src");
    }

    setStepState(4, "done");
    el.liveFeedback.textContent = `เสร็จสมบูรณ์! ใช้โมเดล ${scriptResult.modelUsed} | เสียง: ${voiceResult.sourceLabel}`;
  } catch (err) {
    el.liveFeedback.textContent = `เกิดข้อผิดพลาด: ${err.message}`;
  } finally {
    el.btnGenerateAll.disabled = false;
  }
});

el.btnPreview.addEventListener("click", () => {
  renderer.play(el.editorScript.value);
});

el.btnDownload.addEventListener("click", async () => {
  el.btnDownload.disabled = true;
  el.liveFeedback.textContent = "กำลังเรนเดอร์ไฟล์วิดีโอ 1080×1920 คลีน 100%...";
  try {
    const blob = await renderer.exportBlob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `aether-clip-${Date.now()}.webm`;
    a.click();
    el.liveFeedback.textContent = "ดาวน์โหลดไฟล์วิดีโอเรียบร้อยแล้ว พร้อมลงปักตะกร้าได้เลย";
  } catch (err) {
    el.liveFeedback.textContent = `ส่งออกวิดีโอไม่สำเร็จ: ${err.message}`;
  } finally {
    el.btnDownload.disabled = false;
  }
});

function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

bootstrap();

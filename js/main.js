import { Store } from "./store.js";
import {
  discoverAvailableModels,
  fetchProductSummary,
  fileToInlinePart,
  generateGroundedScript,
  buildAndCritiqueScenes,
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
  countdownBox: document.getElementById("countdownBox"),
  countdownLabel: document.getElementById("countdownLabel"),
  countdownMeta: document.getElementById("countdownMeta"),
  countdownBar: document.getElementById("countdownBar"),
  inputProduct: document.getElementById("inputProduct"),
  inputTopicContext: document.getElementById("inputTopicContext"),
  inputFiles: document.getElementById("inputFiles"),
  fileCounter: document.getElementById("fileCounter"),
  assetStrip: document.getElementById("assetStrip"),
  btnGenScript: document.getElementById("btnGenScript"),
  btnApproveScript: document.getElementById("btnApproveScript"),
  editorScript: document.getElementById("editorScript"),
  sourcesBox: document.getElementById("sourcesBox"),
  sourcesList: document.getElementById("sourcesList"),
  btnBuildScenes: document.getElementById("btnBuildScenes"),
  criticReport: document.getElementById("criticReport"),
  sceneCards: document.getElementById("sceneCards"),
  btnAssembleVoiceVideo: document.getElementById("btnAssembleVoiceVideo"),
  liveFeedback: document.getElementById("liveFeedback"),
  btnSafeZone: document.getElementById("btnSafeZone"),
  safeOverlay: document.getElementById("safeOverlay"),
  stageCanvas: document.getElementById("stageCanvas"),
  audioPlayer: document.getElementById("audioPlayer"),
  btnPreview: document.getElementById("btnPreview"),
  btnDownload: document.getElementById("btnDownload")
};

let uploadedFiles = [];
let productSummary = { text: "", imageUrls: [] };
let approvedScriptText = "";
let builtScenes = [];
let syncedCaptions = [];
let countdownTimer = null;
const renderer = new AffiliateVideoRenderer(el.stageCanvas, el.audioPlayer);

/**
 * แถบสถานะเปอร์เซ็นต์แบบ Countdown: เริ่ม 100% -> 0% ตามเวลาโดยประมาณของแต่ละขั้น
 * และเมื่อขั้นนั้นเสร็จจริงจะปรับลง 0% ทันที
 */
function startCountdown(label, estimatedSec = 8) {
  stopCountdown();
  el.countdownBox.classList.remove("hidden");
  el.countdownLabel.textContent = label;
  const startPerf = performance.now();
  const totalMs = Math.max(1000, estimatedSec * 1000);

  const update = () => {
    const elapsedMs = performance.now() - startPerf;
    const ratioLeft = Math.max(0, 1 - elapsedMs / totalMs);
    const pctLeft = Math.round(ratioLeft * 100);
    const secLeft = Math.max(0, (totalMs - elapsedMs) / 1000).toFixed(1);

    el.countdownBar.style.width = `${pctLeft}%`;
    el.countdownMeta.textContent = `เหลือ ${pctLeft}% (~${secLeft}s)`;
  };

  update();
  countdownTimer = setInterval(update, 100);
}

function finishCountdown(doneText = "เสร็จสิ้นขั้นตอนนี้แล้ว") {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  el.countdownLabel.textContent = doneText;
  el.countdownBar.style.width = "0%";
  el.countdownMeta.textContent = "เหลือ 0%";
}

function stopCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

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
    const saved = Store.getTextModel();
    if (textModels.includes(saved)) el.selectTextModel.value = saved;

    el.apiStatusPill.classList.remove("offline");
    el.apiStatusPill.classList.add("online");
    el.apiStatusText.textContent = `เชื่อมต่อแล้ว (${textModels.length} โมเดล)`;
    el.modelDiscoveryNote.textContent = `ข้อความ ${textModels.length} รุ่น | เสียง ${ttsModels.length} รุ่น`;
    if (!silent) el.liveFeedback.textContent = "เชื่อมต่อ Google AI Studio สำเร็จ";
  } catch (err) {
    el.apiStatusPill.classList.remove("online");
    el.apiStatusPill.classList.add("offline");
    el.apiStatusText.textContent = "คีย์มีปัญหา";
    el.modelDiscoveryNote.textContent = err.message;
  }
}

el.btnTheme.addEventListener("click", () => {
  Store.setTheme(Store.getTheme() === "light" ? "dark" : "light");
});

el.btnOpenSettings.addEventListener("click", () => el.settingsDrawer.classList.remove("hidden"));
el.btnCloseSettings.addEventListener("click", () => el.settingsDrawer.classList.add("hidden"));

el.btnSaveSettings.addEventListener("click", async () => {
  const key = el.inputApiKey.value.trim();
  Store.setApiKey(key);
  Store.setVoice(el.selectVoice.value);
  Store.setTextModel(el.selectTextModel.value);
  if (!key) return;
  el.btnSaveSettings.disabled = true;
  await verifyAndPopulateModels(key, false);
  el.btnSaveSettings.disabled = false;
  el.settingsDrawer.classList.add("hidden");
});

el.inputFiles.addEventListener("change", () => {
  uploadedFiles = Array.from(el.inputFiles.files || []);
  el.fileCounter.textContent = `${uploadedFiles.length} รูป`;
  el.assetStrip.innerHTML = uploadedFiles.map((f) => `<span class="asset-tag">${escapeHtml(f.name)}</span>`).join("");
  renderer.loadMedia(uploadedFiles, syncedCaptions, productSummary.imageUrls, builtScenes);
});

el.editorScript.addEventListener("input", () => {
  approvedScriptText = "";
  el.btnApproveScript.classList.remove("approved");
  el.btnApproveScript.textContent = "รับสคริปต์นี้เพื่อไปต่อ";
  el.btnBuildScenes.disabled = true;
});

// ขั้นที่ 2: คิด/เจนสคริปต์จากข้อมูลจริงหลายแหล่ง
el.btnGenScript.addEventListener("click", async () => {
  const apiKey = Store.getApiKey();
  if (!apiKey) {
    el.settingsDrawer.classList.remove("hidden");
    el.liveFeedback.textContent = "กรุณาใส่ Google AI Studio API Key ก่อนครับ";
    return;
  }

  el.btnGenScript.disabled = true;
  startCountdown("ขั้นที่ 1–2: อ่านสินค้า + ค้นข้อมูลปัจจุบันหลายแหล่ง + แต่งสคริปต์", 9);
  el.liveFeedback.textContent = "กำลังอ่านข้อมูล/รูปสินค้า และค้นหาข้อมูลปัจจุบันจากหลายแหล่ง...";

  try {
    productSummary = await fetchProductSummary(el.inputProduct.value.trim() || "สินค้าที่แนบ");
    const imageParts = await Promise.all(uploadedFiles.slice(0, 2).map(fileToInlinePart));

    const res = await generateGroundedScript({
      apiKey,
      productInfo: productSummary.text,
      topicContext: el.inputTopicContext.value.trim(),
      preferredModel: Store.getTextModel(),
      imageParts
    });

    el.editorScript.value = res.script;
    el.btnApproveScript.disabled = false;
    el.btnApproveScript.classList.remove("approved");
    el.btnApproveScript.textContent = "รับสคริปต์นี้เพื่อไปต่อ";
    el.btnBuildScenes.disabled = true;

    if (res.sources && res.sources.length > 0) {
      el.sourcesBox.classList.remove("hidden");
      el.sourcesList.innerHTML = res.sources
        .slice(0, 5)
        .map((s) => `<li><a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener">${escapeHtml(s.title)}</a></li>`)
        .join("");
    } else {
      el.sourcesBox.classList.add("hidden");
    }

    renderer.loadMedia(uploadedFiles, chunkIntoSingleLines(res.script), productSummary.imageUrls, []);
    finishCountdown("เจนสคริปต์เสร็จแล้ว — รอคุณกดรับสคริปต์");
    el.liveFeedback.textContent = `เจนสคริปต์แล้ว (${res.factCheckSummary}) — ตรวจหรือแก้ข้อความ แล้วกด "รับสคริปต์นี้เพื่อไปต่อ"`;
  } catch (err) {
    stopCountdown();
    el.liveFeedback.textContent = `เกิดข้อผิดพลาด: ${err.message}`;
  } finally {
    el.btnGenScript.disabled = false;
  }
});

// กดรับสคริปต์เพื่อปลดล็อกขั้นสร้างฉากและตัวละคร
el.btnApproveScript.addEventListener("click", () => {
  const txt = el.editorScript.value.trim();
  if (!txt) return;
  approvedScriptText = txt;
  el.btnApproveScript.classList.add("approved");
  el.btnApproveScript.textContent = "รับสคริปต์แล้ว ✓";
  el.btnBuildScenes.disabled = false;
  finishCountdown("รับสคริปต์เรียบร้อย");
  el.liveFeedback.textContent = "รับสคริปต์เรียบร้อย — กดปุ่มสร้างฉาก & ตัวละคร + ผสานสินค้า + AI ตรวจแก้ ได้เลย";
});

// ขั้นที่ 3–5: สร้างฉาก/ตัวละคร + ผสานสินค้า + AI วิจารณ์ แก้ และวิเคราะห์ซ้ำจนผ่าน
el.btnBuildScenes.addEventListener("click", async () => {
  if (!approvedScriptText) return;
  const apiKey = Store.getApiKey();
  el.btnBuildScenes.disabled = true;
  startCountdown("ขั้นที่ 3–5: สร้างฉาก/ตัวละคร + ผสานสินค้า + AI ตรวจแก้ซ้ำ", 8);
  el.liveFeedback.textContent = "กำลังสร้างฉาก ตัวละคร ผสานรูปสินค้า และให้ AI วิจารณ์แก้ซ้ำจนผ่าน...";

  try {
    const imageParts = await Promise.all(uploadedFiles.slice(0, 2).map(fileToInlinePart));
    const result = await buildAndCritiqueScenes({
      apiKey,
      approvedScript: approvedScriptText,
      productInfo: productSummary.text,
      hasProductImages: uploadedFiles.length > 0 || productSummary.imageUrls.length > 0,
      preferredModel: Store.getTextModel(),
      imageParts
    });

    builtScenes = result.scenes;
    syncedCaptions = result.singleLineCaptions;

    el.criticReport.classList.remove("hidden");
    el.criticReport.innerHTML = `<strong>ผลตรวจและแก้ซ้ำของ AI (ผ่าน: ${result.passedCritic ? "ใช่" : "กำลังปรับ"})</strong><br/>${escapeHtml(result.criticLog)}`;

    el.sceneCards.innerHTML = builtScenes
      .map(
        (sc) => `<div class="scene-item">
          <strong>ฉาก ${sc.sceneNo}:</strong> ${escapeHtml(sc.character || "")} — ${escapeHtml(sc.setting || "")}<br/>
          <span>ผสานสินค้า: ${escapeHtml(sc.productIntegration || "")}</span>
        </div>`
      )
      .join("");

    renderer.loadMedia(uploadedFiles, syncedCaptions, productSummary.imageUrls, builtScenes);
    el.btnAssembleVoiceVideo.disabled = false;
    finishCountdown("ฉากและตัวละครผ่านการตรวจเรียบร้อย");
    el.liveFeedback.textContent = "ฉากและตัวละครผ่านการตรวจและผสานสินค้าแล้ว — กดพากย์เสียง & ซิงค์ซับเข้ากับฉาก";
  } catch (err) {
    stopCountdown();
    el.liveFeedback.textContent = `เกิดข้อผิดพลาด: ${err.message}`;
  } finally {
    el.btnBuildScenes.disabled = false;
  }
});

// ขั้นที่ 6: พากย์เสียงซิงค์ซับเข้ากับฉาก
el.btnAssembleVoiceVideo.addEventListener("click", async () => {
  if (!approvedScriptText) return;
  const apiKey = Store.getApiKey();
  el.btnAssembleVoiceVideo.disabled = true;
  startCountdown("ขั้นที่ 6: พากย์เสียงและซิงค์ซับไตเติล 1 บรรทัด", 7);
  el.liveFeedback.textContent = "กำลังพากย์เสียงและซิงค์ซับไตเติลบรรทัดเดียวเข้ากับจังหวะเสียง...";

  try {
    const voiceRes = await generateVoiceTrack({
      apiKey,
      script: approvedScriptText,
      voiceName: Store.getVoice()
    });

    if (voiceRes.blob) {
      el.audioPlayer.src = URL.createObjectURL(voiceRes.blob);
    } else {
      el.audioPlayer.removeAttribute("src");
    }

    renderer.loadMedia(uploadedFiles, syncedCaptions, productSummary.imageUrls, builtScenes);
    finishCountdown("พากย์เสียงและซิงค์ซับเสร็จแล้ว");
    el.liveFeedback.textContent = `พร้อมใช้งาน (${voiceRes.sourceLabel}) — กด "เล่นตัวอย่าง" หรือ "ดาวน์โหลดวิดีโอ" ได้เลย`;
  } catch (err) {
    stopCountdown();
    el.liveFeedback.textContent = `เกิดข้อผิดพลาด: ${err.message}`;
  } finally {
    el.btnAssembleVoiceVideo.disabled = false;
  }
});

el.btnSafeZone.addEventListener("click", () => {
  const hidden = el.safeOverlay.classList.toggle("hidden");
  el.btnSafeZone.classList.toggle("active", !hidden);
});

el.btnPreview.addEventListener("click", () => renderer.play(approvedScriptText || el.editorScript.value));

el.btnDownload.addEventListener("click", async () => {
  el.btnDownload.disabled = true;
  const exportSec =
    el.audioPlayer.duration && isFinite(el.audioPlayer.duration) && el.audioPlayer.duration > 1
      ? Math.ceil(el.audioPlayer.duration)
      : Math.max(10, Math.ceil(syncedCaptions.length * 2.1));
  startCountdown("กำลังเรนเดอร์ไฟล์วิดีโอ 1080×1920", exportSec);
  el.liveFeedback.textContent = "กำลังเรนเดอร์ไฟล์วิดีโอ 1080×1920 พร้อมเสียงและซับ 1 บรรทัด...";
  try {
    const blob = await renderer.exportBlob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `aether-pipeline-${Date.now()}.webm`;
    a.click();
    finishCountdown("ส่งออกวิดีโอเสร็จสมบูรณ์");
    el.liveFeedback.textContent = "ดาวน์โหลดวิดีโอสำเร็จแล้ว";
  } catch (err) {
    stopCountdown();
    el.liveFeedback.textContent = `ส่งออกไม่สำเร็จ: ${err.message}`;
  } finally {
    el.btnDownload.disabled = false;
  }
});

function escapeHtml(text) {
  return String(text || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

bootstrap();

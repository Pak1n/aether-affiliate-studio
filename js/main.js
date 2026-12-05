import { Store } from "./store.js";
import {
  listModelsForKey,
  runPrompt2ASources,
  runPrompt2BPlan,
  runPrompt4Review,
  synthesizeSceneVoice
} from "./gemini-client.js";
import { StudioRenderer, buildSingleLineSegmentsForScene } from "./renderer.js";

const el = {
  btnTheme: document.getElementById("btnTheme"),
  apiCounterBadge: document.getElementById("apiCounterBadge"),
  btnOpenStep0: document.getElementById("btnOpenStep0"),
  btnCloseStep0: document.getElementById("btnCloseStep0"),
  step0Drawer: document.getElementById("step0Drawer"),
  inputApiKey: document.getElementById("inputApiKey"),
  selectTextModel: document.getElementById("selectTextModel"),
  selectImageModel: document.getElementById("selectImageModel"),
  selectVoiceModel: document.getElementById("selectVoiceModel"),
  selectVoice: document.getElementById("selectVoice"),
  inputQuotaWarn: document.getElementById("inputQuotaWarn"),
  btnSaveStep0: document.getElementById("btnSaveStep0"),
  btnTestExport: document.getElementById("btnTestExport"),
  btnClearKey: document.getElementById("btnClearKey"),
  step0Status: document.getElementById("step0Status"),
  countdownBox: document.getElementById("countdownBox"),
  countdownTitle: document.getElementById("countdownTitle"),
  countdownPct: document.getElementById("countdownPct"),
  countdownBar: document.getElementById("countdownBar"),
  inputProductText: document.getElementById("inputProductText"),
  inputTopic: document.getElementById("inputTopic"),
  inputVerifiedFacts: document.getElementById("inputVerifiedFacts"),
  factsWarning: document.getElementById("factsWarning"),
  inputProductImage: document.getElementById("inputProductImage"),
  productImageName: document.getElementById("productImageName"),
  btnRunStep2: document.getElementById("btnRunStep2"),
  btnApprovePlan: document.getElementById("btnApprovePlan"),
  planMeta: document.getElementById("planMeta"),
  editorVoiceover: document.getElementById("editorVoiceover"),
  scenesEditorList: document.getElementById("scenesEditorList"),
  sourcesPanel: document.getElementById("sourcesPanel"),
  btnRunStep3: document.getElementById("btnRunStep3"),
  btnRunStep4: document.getElementById("btnRunStep4"),
  btnApplyPatch: document.getElementById("btnApplyPatch"),
  reviewBox: document.getElementById("reviewBox"),
  btnRunStep5: document.getElementById("btnRunStep5"),
  statusBanner: document.getElementById("statusBanner"),
  btnToggleSafe: document.getElementById("btnToggleSafe"),
  safeZoneBox: document.getElementById("safeZoneBox"),
  renderCanvas: document.getElementById("renderCanvas"),
  previewAudio: document.getElementById("previewAudio"),
  btnPlayClip: document.getElementById("btnPlayClip"),
  btnExportClip: document.getElementById("btnExportClip")
};

let apiCallsCount = 0;
let reviewRoundsUsed = 0;
let countdownTimer = null;
const renderer = new StudioRenderer(el.renderCanvas, el.previewAudio);

let project = Store.loadProject() || {
  inputs: { product_text: "", product_image: "", topic: "", verified_facts: "" },
  sources: [],
  plan: null,
  images: {},
  review: null,
  audio: {},
  subtitles: [],
  meta: { api_calls: 0, model_used: "" }
};

function trackApiCall() {
  apiCallsCount += 1;
  project.meta.api_calls = apiCallsCount;
  el.apiCounterBadge.textContent = `API: ${apiCallsCount} ครั้ง`;
  const limit = Store.getQuotaWarn();
  if (apiCallsCount === limit) {
    el.statusBanner.textContent = `แจ้งเตือนโควตา: เรียก API ครบ ${limit} ครั้งในรอบนี้แล้ว`;
  }
}

function startCountdown(title, estSec = 8) {
  stopCountdown();
  el.countdownBox.classList.remove("hidden");
  el.countdownTitle.textContent = title;
  const t0 = performance.now();
  const durMs = Math.max(1000, estSec * 1000);
  const upd = () => {
    const rem = Math.max(0, 1 - (performance.now() - t0) / durMs);
    const pct = Math.round(rem * 100);
    el.countdownPct.textContent = `${pct}%`;
    el.countdownBar.style.width = `${pct}%`;
  };
  upd();
  countdownTimer = setInterval(upd, 100);
}

function finishCountdown(label = "เสร็จสิ้น") {
  stopCountdown();
  el.countdownTitle.textContent = label;
  el.countdownPct.textContent = "0%";
  el.countdownBar.style.width = "0%";
}

function stopCountdown() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}

function updateFactsWarning() {
  const hasFacts = Boolean(el.inputVerifiedFacts.value.trim());
  el.factsWarning.classList.toggle("hidden", hasFacts);
}

function renderScenesList() {
  const scenes = project.plan?.scenes || [];
  el.scenesEditorList.innerHTML = scenes
    .map((sc) => `<div class="scene-row"><strong>ฉาก ${sc.id} (${sc.duration_sec || 3}s)</strong> [${sc.product_role || "hidden"}]: ${esc(sc.voiceover || "")}</div>`)
    .join("");
}

function bootstrap() {
  Store.setTheme(Store.getTheme());
  el.inputApiKey.value = Store.getApiKey();
  el.selectVoice.value = Store.getVoice();
  el.inputQuotaWarn.value = Store.getQuotaWarn();
  el.inputProductText.value = project.inputs.product_text || "";
  el.inputTopic.value = project.inputs.topic || "";
  el.inputVerifiedFacts.value = project.inputs.verified_facts || "";
  updateFactsWarning();
  renderer.renderAt(0);
}

el.btnTheme.addEventListener("click", () => {
  Store.setTheme(Store.getTheme() === "light" ? "dark" : "light");
});

el.btnOpenStep0.addEventListener("click", () => el.step0Drawer.classList.remove("hidden"));
el.btnCloseStep0.addEventListener("click", () => el.step0Drawer.classList.add("hidden"));

el.btnClearKey.addEventListener("click", () => {
  Store.clearApiKey();
  el.inputApiKey.value = "";
  el.step0Status.textContent = "ล้าง API Key ออกจากเครื่องแล้ว";
});

el.btnTestExport.addEventListener("click", async () => {
  const webmOk = typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("video/webm");
  const mp4Ok = typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("video/mp4");
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") await ctx.resume();
    }
    el.step0Status.textContent = `Codec: WebM=${webmOk ? "รองรับ" : "ไม่รองรับ"}, MP4=${mp4Ok ? "รองรับ" : "ไม่รองรับ"} | AudioContext พร้อมใช้งาน`;
  } catch (e) {
    el.step0Status.textContent = `ทดสอบเสียง: ${e.message}`;
  }
});

el.btnSaveStep0.addEventListener("click", async () => {
  const key = el.inputApiKey.value.trim();
  Store.setApiKey(key);
  Store.setVoice(el.selectVoice.value);
  Store.setQuotaWarn(el.inputQuotaWarn.value);
  if (!key) { el.step0Status.textContent = "กรุณากรอก API Key ก่อน"; return; }

  try {
    const { textModels, imageModels, voiceModels } = await listModelsForKey(key, trackApiCall);
    el.selectTextModel.innerHTML = `<option value="auto">เลือกอัตโนมัติ</option>` + textModels.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
    el.selectImageModel.innerHTML = `<option value="none">ใช้ Canvas เรนเดอร์ฉาก</option>` + imageModels.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
    el.selectVoiceModel.innerHTML = `<option value="auto">เลือกอัตโนมัติ</option>` + voiceModels.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
    Store.setTextModel(el.selectTextModel.value);
    Store.setImageModel(el.selectImageModel.value);
    Store.setVoiceModel(el.selectVoiceModel.value);
    el.step0Status.textContent = `พบโมเดลข้อความ ${textModels.length} | ภาพ ${imageModels.length} | เสียง ${voiceModels.length}`;
  } catch (e) {
    el.step0Status.textContent = e.message;
  }
});

el.inputVerifiedFacts.addEventListener("input", updateFactsWarning);

el.inputProductImage.addEventListener("change", () => {
  const f = el.inputProductImage.files?.[0];
  if (!f) return;
  el.productImageName.textContent = `ไฟล์: ${f.name}`;
  project.inputs.product_image = f.name;
  renderer.setProductImage(f);
});

// ขั้นที่ 2: หาข้อมูลพร้อมแหล่ง (2A) และแต่งแผนเรื่อง (2B)
el.btnRunStep2.addEventListener("click", async () => {
  const apiKey = Store.getApiKey();
  if (!apiKey) { el.step0Drawer.classList.remove("hidden"); return; }

  project.inputs.product_text = el.inputProductText.value.trim();
  project.inputs.topic = el.inputTopic.value.trim();
  project.inputs.verified_facts = el.inputVerifiedFacts.value.trim();
  reviewRoundsUsed = 0;

  el.btnRunStep2.disabled = true;
  startCountdown("ขั้นที่ 2: ค้นหาแหล่งอ้างอิง & แต่งแผนเรื่อง", 10);

  try {
    const r2a = await runPrompt2ASources({
      apiKey,
      topic: project.inputs.topic,
      productSummary: project.inputs.product_text,
      preferredModel: Store.getTextModel(),
      onApiCall: trackApiCall
    });
    project.sources = r2a.facts;

    const r2b = await runPrompt2BPlan({
      apiKey,
      verifiedFacts: project.inputs.verified_facts,
      topic: project.inputs.topic,
      sourcesJson: project.sources,
      preferredModel: Store.getTextModel(),
      onApiCall: trackApiCall
    });

    project.plan = r2b.plan;
    project.meta.model_used = r2b.modelUsed;
    const allVo = (r2b.plan.scenes || []).map((s) => s.voiceover).filter(Boolean).join(" ");
    el.editorVoiceover.value = allVo;

    el.planMeta.classList.remove("hidden");
    el.planMeta.innerHTML = `<strong>แกนเรื่อง ${esc(r2b.plan.arc)}:</strong> ${esc(r2b.plan.reason || "")}<br/><strong>Style Bible:</strong> ${esc(r2b.plan.style_bible?.character || "")} | ${esc(r2b.plan.style_bible?.lighting || "")}`;

    renderScenesList();
    if (project.sources.length) {
      el.sourcesPanel.classList.remove("hidden");
      el.sourcesPanel.innerHTML = project.sources.map((s) => `<div>• ${esc(s.claim)} (${esc(s.source)})</div>`).join("");
    }

    el.btnApprovePlan.disabled = false;
    finishCountdown("สร้างแผนเสร็จ — ตรวจ/แก้แล้วกด 'รับแผน'");
    el.statusBanner.textContent = "ขั้นที่ 2 สำเร็จ — ตรวจสอบแล้วกด 'รับแผน' เพื่อปลดล็อกขั้นที่ 3";
  } catch (e) {
    stopCountdown();
    el.statusBanner.textContent = e.message;
  } finally {
    el.btnRunStep2.disabled = false;
  }
});

// รับแผนและบันทึกลง localStorage
el.btnApprovePlan.addEventListener("click", () => {
  if (!project.plan) return;
  const editedLines = el.editorVoiceover.value.split(/\s+/).filter(Boolean);
  if (editedLines.length && Array.isArray(project.plan.scenes) && project.plan.scenes.length) {
    const chunkSize = Math.ceil(editedLines.length / project.plan.scenes.length);
    project.plan.scenes.forEach((sc, i) => {
      const part = editedLines.slice(i * chunkSize, (i + 1) * chunkSize).join(" ");
      if (part) sc.voiceover = part;
    });
  }
  Store.saveProject(project);
  el.btnApprovePlan.classList.add("active-ok");
  el.btnApprovePlan.textContent = "รับแผนแล้ว ✓";
  el.btnRunStep3.disabled = false;
  el.statusBanner.textContent = "รับแผนเรียบร้อย — กด 'สร้างภาพทุกฉาก'";
});

// ขั้นที่ 3: สร้างภาพฉาก
el.btnRunStep3.addEventListener("click", () => {
  if (!project.plan?.scenes?.length) return;
  startCountdown("ขั้นที่ 3: เตรียมภาพฉากตาม style_bible", 4);
  let cursor = 0;
  const timeline = project.plan.scenes.map((sc) => {
    const dur = Number(sc.duration_sec) || 4;
    const item = { ...sc, start: cursor, end: cursor + dur };
    cursor += dur;
    return item;
  });
  const subs = timeline.flatMap((s) => buildSingleLineSegmentsForScene(s.voiceover, s.start, s.end - s.start));
  renderer.setPlanAndTimeline(project.plan, timeline, subs);
  Store.saveProject(project);
  el.btnRunStep4.disabled = false;
  el.btnRunStep5.disabled = false;
  finishCountdown("สร้างภาพฉากเสร็จแล้ว");
  el.statusBanner.textContent = "ขั้นที่ 3 สำเร็จ — กด 'AI ตรวจ & เสนอแพตช์' หรือไป 'สร้างเสียง & ซิงค์ซับ 1 บรรทัด'";
});

// ขั้นที่ 4: AI วิจารณ์และเสนอแพตช์ (จำกัดไม่เกิน 1 รอบแก้)
el.btnRunStep4.addEventListener("click", async () => {
  const apiKey = Store.getApiKey();
  if (!apiKey || !project.plan) return;
  el.btnRunStep4.disabled = true;
  startCountdown("ขั้นที่ 4: AI ตรวจแผนและเสนอแพตช์", 7);

  try {
    const res = await runPrompt4Review({
      apiKey,
      verifiedFacts: project.inputs.verified_facts,
      sourcesJson: project.sources,
      planJson: project.plan,
      preferredModel: Store.getTextModel(),
      onApiCall: trackApiCall
    });
    project.review = res.review;
    el.reviewBox.classList.remove("hidden");
    el.reviewBox.innerHTML = `<strong>ผลตรวจ: ${esc(res.review.verdict)}</strong> | ปัญหาพบ ${res.review.issues.length} จุด | แพตช์ ${res.review.patch.length} จุด<br/>` +
      res.review.issues.map((it) => `• [ฉาก ${it.scene_id} | ${esc(it.severity)}] ${esc(it.detail)} → ${esc(it.fix)}`).join("<br/>");

    el.btnApplyPatch.disabled = res.review.patch.length === 0 || reviewRoundsUsed >= 1;
    Store.saveProject(project);
    finishCountdown("ตรวจแผนเสร็จแล้ว");
  } catch (e) {
    stopCountdown();
    el.statusBanner.textContent = e.message;
  } finally {
    el.btnRunStep4.disabled = false;
  }
});

// ใช้แพตช์และตรวจซ้ำได้สูงสุด 1 รอบ
el.btnApplyPatch.addEventListener("click", async () => {
  if (!project.review?.patch?.length || reviewRoundsUsed >= 1) return;
  reviewRoundsUsed += 1;
  el.btnApplyPatch.disabled = true;
  startCountdown("กำลังใช้แพตช์และตรวจซ้ำ (รอบที่ 1/1)", 7);

  for (const p of project.review.patch) {
    const target = (project.plan.scenes || []).find((s) => Number(s.id) === Number(p.scene_id));
    if (target && p.field) target[p.field] = p.new_value;
  }
  renderScenesList();

  try {
    const recheck = await runPrompt4Review({
      apiKey: Store.getApiKey(),
      verifiedFacts: project.inputs.verified_facts,
      sourcesJson: project.sources,
      planJson: project.plan,
      preferredModel: Store.getTextModel(),
      onApiCall: trackApiCall
    });
    project.review = recheck.review;
    el.reviewBox.innerHTML += `<br/><strong>ตรวจซ้ำ:</strong> ${esc(recheck.review.verdict)} (เหลือปัญหา ${recheck.review.issues.length} จุด)`;
    Store.saveProject(project);
    finishCountdown("ใช้แพตช์และตรวจซ้ำครบแล้ว");
  } catch (e) {
    stopCountdown();
    el.statusBanner.textContent = e.message;
  }
});

// ขั้นที่ 5: พากย์เสียง ซิงค์ซับ 1 บรรทัด
el.btnRunStep5.addEventListener("click", async () => {
  const apiKey = Store.getApiKey();
  if (!apiKey || !project.plan?.scenes?.length) return;
  el.btnRunStep5.disabled = true;
  startCountdown("ขั้นที่ 5: พากย์เสียงและซิงค์ซับ 1 บรรทัด", 9);

  try {
    const fullText = project.plan.scenes.map((s) => s.voiceover).filter(Boolean).join(" ");
    const voiceRes = await synthesizeSceneVoice({
      apiKey,
      voiceoverText: fullText,
      voiceName: Store.getVoice(),
      voiceModelPref: Store.getVoiceModel(),
      onApiCall: trackApiCall
    });

    let totalDur = 12;
    if (voiceRes.blob) {
      const url = URL.createObjectURL(voiceRes.blob);
      el.previewAudio.src = url;
      await new Promise((res) => {
        el.previewAudio.onloadedmetadata = () => {
          if (isFinite(el.previewAudio.duration) && el.previewAudio.duration > 0) {
            totalDur = el.previewAudio.duration;
          }
          res();
        };
        setTimeout(res, 1200);
      });
    }

    const totalPlanSec = project.plan.scenes.reduce((a, b) => a + (Number(b.duration_sec) || 3), 0) || 1;
    let cursor = 0;
    const timeline = project.plan.scenes.map((sc) => {
      const share = ((Number(sc.duration_sec) || 3) / totalPlanSec) * totalDur;
      const item = { ...sc, start: cursor, end: cursor + share };
      cursor += share;
      return item;
    });

    const subs = timeline.flatMap((s) => buildSingleLineSegmentsForScene(s.voiceover, s.start, s.end - s.start));
    project.subtitles = subs;
    renderer.setPlanAndTimeline(project.plan, timeline, subs);
    Store.saveProject(project);

    finishCountdown("พากย์เสียงและซิงค์ซับเสร็จแล้ว");
    el.statusBanner.textContent = `พร้อมส่งออก (${voiceRes.cached ? "ใช้แคชเสียง" : "สร้างเสียงใหม่"}) — กด 'เล่นตัวอย่าง' หรือ 'ส่งออกวิดีโอ'`;
  } catch (e) {
    stopCountdown();
    el.statusBanner.textContent = e.message;
  } finally {
    el.btnRunStep5.disabled = false;
  }
});

el.btnToggleSafe.addEventListener("click", () => {
  const hidden = el.safeZoneBox.classList.toggle("hidden");
  el.btnToggleSafe.classList.toggle("active", !hidden);
});

el.btnPlayClip.addEventListener("click", () => renderer.play());

el.btnExportClip.addEventListener("click", async () => {
  el.btnExportClip.disabled = true;
  el.statusBanner.textContent = "กำลังเรนเดอร์ — กรุณาอย่าสลับแท็บหรือล็อกจอระหว่างเรนเดอร์";
  startCountdown("กำลังบันทึกวิดีโอ 1080×1920", 12);
  try {
    const blob = await renderer.exportVideoBlob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `aether-video-${Date.now()}.webm`;
    a.click();
    finishCountdown("ส่งออกวิดีโอเสร็จสมบูรณ์");
    el.statusBanner.textContent = "ดาวน์โหลดวิดีโอเสร็จแล้ว";
  } catch (e) {
    stopCountdown();
    el.statusBanner.textContent = e.message;
  } finally {
    el.btnExportClip.disabled = false;
  }
});

function esc(s) {
  return String(s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

bootstrap();

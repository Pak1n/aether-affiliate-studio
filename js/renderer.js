/**
 * ตัดคำไทยด้วย Intl.Segmenter และจัดกลุ่มเป็นซับบรรทัดเดียว ~14-18 ตัวอักษร
 * นับน้ำหนักตัวอักษรโดยไม่นับสระบนล่างและวรรณยุกต์ไทย
 */
const THAI_DIACRITICS_REGEX = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g;

export function countThaiWeight(str) {
  return String(str || "").replace(THAI_DIACRITICS_REGEX, "").replace(/\s+/g, "").length;
}

export function buildSingleLineSegmentsForScene(voiceoverText, startSec, durationSec) {
  const text = String(voiceoverText || "").trim();
  if (!text) return [{ text: "", start: startSec, end: startSec + durationSec }];

  let words = [];
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const seg = new Intl.Segmenter("th", { granularity: "word" });
    words = [...seg.segment(text)].map((s) => s.segment.trim()).filter(Boolean);
  } else {
    words = text.split(/\s+/).filter(Boolean);
  }

  const lines = [];
  let cur = "";
  for (const w of words) {
    const cand = cur ? `${cur}${w}` : w;
    if (cand.length <= 17) {
      cur = cand;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);

  const weights = lines.map((l) => Math.max(2, countThaiWeight(l)));
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;
  let cursor = startSec;

  return lines.map((line, idx) => {
    const segDur = (weights[idx] / sumW) * durationSec;
    const item = { text: line, start: cursor, end: cursor + segDur };
    cursor += segDur;
    return item;
  });
}

export class StudioRenderer {
  constructor(canvas, audioEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.audioEl = audioEl;
    this.productImg = null;
    this.sceneImages = {};
    this.plan = null;
    this.timelineScenes = [];
    this.subtitles = [];
    this.rafId = null;
    this.playing = false;
    this.t0 = 0;
  }

  setProductImage(fileOrDataUrl) {
    if (!fileOrDataUrl) { this.productImg = null; return; }
    const img = new Image();
    img.src = typeof fileOrDataUrl === "string" ? fileOrDataUrl : URL.createObjectURL(fileOrDataUrl);
    img.onload = () => this.renderAt(0);
    this.productImg = img;
  }

  setSceneImage(sceneId, dataUrl) {
    const img = new Image();
    img.src = dataUrl;
    img.onload = () => this.renderAt(0);
    this.sceneImages[sceneId] = img;
  }

  setPlanAndTimeline(plan, timelineScenes, subtitles) {
    this.plan = plan;
    this.timelineScenes = timelineScenes || [];
    this.subtitles = subtitles || [];
    this.renderAt(0);
  }

  getElapsedSec() {
    if (this.audioEl.src && !this.audioEl.paused && isFinite(this.audioEl.currentTime)) {
      return this.audioEl.currentTime;
    }
    if (this.playing) {
      return (performance.now() - this.t0) / 1000;
    }
    return 0;
  }

  renderAt(sec) {
    const { width: w, height: h } = this.canvas;
    const ctx = this.ctx;

    const activeScene =
      this.timelineScenes.find((s) => sec >= s.start && sec < s.end) ||
      this.timelineScenes[this.timelineScenes.length - 1] ||
      this.plan?.scenes?.[0] || {
        id: 1,
        start: 0,
        end: 10,
        action: "",
        setting: "",
        camera: "wide_high",
        transition: "cut",
        impact_lines: false,
        product_role: "hidden",
        label: { text: "", target: "" }
      };

    const sStart = activeScene.start ?? 0;
    const sDur = Math.max(0.5, (activeScene.end ?? 10) - sStart);
    const p = Math.min(1, Math.max(0, (sec - sStart) / sDur));

    // กล้องเลื่อนจากกว้างไปใกล้ + เบลอสั้นๆ ช่วงเปลี่ยนฉากแบบ blur_zoom
    const camScale =
      activeScene.camera === "close eye_level"
        ? 1.16 + p * 0.08
        : activeScene.camera === "mid"
        ? 1.07 + p * 0.07
        : 1.0 + p * 0.07;

    const blurPx =
      activeScene.transition === "blur_zoom" && (p < 0.14 || p > 0.88) ? 6 : 0;

    ctx.save();
    if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;

    const palette = this.plan?.style_bible?.palette || ["#243044", "#5c6b82", "#f5b800"];
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, palette[0] || "#243044");
    grad.addColorStop(1, palette[1] || "#181d26");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // วาดภาพฉากที่สร้างไว้ถ้ามี
    const scImg = this.sceneImages[activeScene.id];
    if (scImg && scImg.complete && scImg.naturalWidth > 0) {
      const ratio = Math.max(w / scImg.naturalWidth, h / scImg.naturalHeight) * camScale;
      const dw = scImg.naturalWidth * ratio;
      const dh = scImg.naturalHeight * ratio;
      ctx.drawImage(scImg, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      // วาดพื้นหลังจำลอง 3D แมตต์เรียบง่าย
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fillRect(80, 260, w - 160, 720);
    }

    // วางรูปสินค้าจริงเฉพาะฉาก product_role === "featured"
    if (
      activeScene.product_role === "featured" &&
      this.productImg &&
      this.productImg.complete &&
      this.productImg.naturalWidth > 0
    ) {
      const box = 520 * camScale;
      const cx = w * 0.48;
      const cy = h * 0.36;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cx - box / 2, cy - box / 2, box, box, 28);
      ctx.clip();
      const r = Math.max(box / this.productImg.naturalWidth, box / this.productImg.naturalHeight);
      const dw = this.productImg.naturalWidth * r;
      const dh = this.productImg.naturalHeight * r;
      ctx.drawImage(this.productImg, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    }

    // วาดป้าย label 1-2 คำ พร้อมเส้นชี้ (ไม่มีชื่อหรือโลโก้แพลตฟอร์ม)
    const labelText = activeScene?.label?.text ? String(activeScene.label.text).trim() : "";
    if (labelText) {
      ctx.save();
      ctx.fillStyle = "#14161a";
      ctx.beginPath();
      ctx.roundRect(80, 140, 360, 66, 14);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 30px 'Noto Sans Thai', 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, 260, 173, 320);

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(440, 173);
      ctx.lineTo(540, 240);
      ctx.stroke();
      ctx.restore();
    }

    // เส้นขาวบางๆ แสดงแรงกระแทกเมื่อ impact_lines = true
    if (activeScene.impact_lines) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 4;
      const cx = w * 0.48;
      const cy = h * 0.36;
      ctx.beginPath();
      ctx.moveTo(cx - 70, cy - 50);
      ctx.lineTo(cx - 25, cy - 15);
      ctx.moveTo(cx + 75, cy - 45);
      ctx.lineTo(cx + 25, cy - 10);
      ctx.moveTo(cx - 60, cy + 55);
      ctx.lineTo(cx - 20, cy + 20);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // ซับไตเติลบรรทัดเดียวใน Safe Zone (ไม่ทับปุ่มตะกร้าและเมนู)
    const activeSub = this.subtitles.find((st) => sec >= st.start && sec <= st.end + 0.04);
    if (activeSub && activeSub.text) {
      ctx.save();
      ctx.font = "700 48px 'Noto Sans Thai', 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const sx = w * 0.455;
      const sy = h * 0.64;
      const tw = ctx.measureText(activeSub.text).width;
      const bw = Math.min(w * 0.76, tw + 64);
      const bh = 82;

      ctx.fillStyle = "rgba(15, 17, 21, 0.84)";
      ctx.beginPath();
      ctx.roundRect(sx - bw / 2, sy - bh / 2, bw, bh, 18);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(activeSub.text, sx, sy + 2, bw - 28);
      ctx.restore();
    }
  }

  play() {
    this.stop();
    this.playing = true;
    this.t0 = performance.now();
    if (this.audioEl.src) {
      this.audioEl.currentTime = 0;
      this.audioEl.play().catch(() => {});
    }
    const total = this.timelineScenes.length
      ? this.timelineScenes[this.timelineScenes.length - 1].end
      : 15;

    const tick = () => {
      if (!this.playing) return;
      const sec = this.getElapsedSec();
      this.renderAt(sec);
      if (!this.audioEl.ended && sec < total) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.renderAt(0);
        this.stop();
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop() {
    this.playing = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (!this.audioEl.paused) this.audioEl.pause();
  }

  async exportVideoBlob() {
    this.stop();
    const total = this.timelineScenes.length
      ? Math.ceil(this.timelineScenes[this.timelineScenes.length - 1].end)
      : 15;
    const stream = this.canvas.captureStream(30);

    if (this.audioEl.src) {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const src = audioCtx.createMediaElementSource(this.audioEl);
        const dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        src.connect(audioCtx.destination);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        this.audioEl.currentTime = 0;
        await this.audioEl.play();
      } catch {}
    }

    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
    const rec = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    const done = new Promise((res) => { rec.onstop = () => res(new Blob(chunks, { type: mime })); });

    rec.start();
    const start = performance.now();
    await new Promise((res) => {
      const loop = (now) => {
        const sec =
          this.audioEl.src && !this.audioEl.paused && isFinite(this.audioEl.currentTime)
            ? this.audioEl.currentTime
            : (now - start) / 1000;
        this.renderAt(sec);
        if (sec < total && !(this.audioEl.src && this.audioEl.ended)) requestAnimationFrame(loop);
        else res();
      };
      requestAnimationFrame(loop);
    });
    rec.stop();
    if (!this.audioEl.paused) this.audioEl.pause();
    return done;
  }
}

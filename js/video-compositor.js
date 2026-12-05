/**
 * ตัดต่อวิดีโอ 1080x1920 แบบตัดสลับฉากไว (~1.5 วิ/ฉาก) + ซูมขยับนุ่มๆ
 * ซับไตเติล 1 บรรทัด ในตำแหน่ง Safe Zone (ไม่บัง UI แพลตฟอร์ม) และคลีน 100%
 */
export class VideoCompositor {
  constructor(canvas, audioEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.audioEl = audioEl;
    this.visuals = [];
    this.captions = [];
    this.rafId = null;
    this.isPlaying = false;
  }

  setAssets(files, captions) {
    this.captions = captions.length ? captions : ["กดดูสินค้าที่ตะกร้าได้เลย"];
    this.visuals = [];

    for (const file of files) {
      const url = URL.createObjectURL(file);
      if (file.type.startsWith("video/")) {
        const video = document.createElement("video");
        video.src = url;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.play().catch(() => {});
        this.visuals.push({ type: "video", el: video });
      } else {
        const img = new Image();
        img.src = url;
        this.visuals.push({ type: "image", el: img });
      }
    }

    this.drawFrame(0);
  }

  drawFrame(elapsedSec) {
    const { width: w, height: h } = this.canvas;
    const ctx = this.ctx;

    // พื้นหลังคลีน
    ctx.fillStyle = "#111318";
    ctx.fillRect(0, 0, w, h);

    // ตัดสลับฉากทุก 1.5 วินาที พร้อมซูมขยับเล็กน้อย
    const cutInterval = 1.5;
    const cutIndex = Math.floor(elapsedSec / cutInterval);
    const cutProgress = (elapsedSec % cutInterval) / cutInterval;
    const zoom = 1.0 + cutProgress * 0.08;

    if (this.visuals.length > 0) {
      const item = this.visuals[cutIndex % this.visuals.length];
      const src = item.el;
      const ready = item.type === "video" ? src.readyState >= 2 : src.complete && src.naturalWidth > 0;

      if (ready) {
        const sw = item.type === "video" ? src.videoWidth : src.naturalWidth;
        const sh = item.type === "video" ? src.videoHeight : src.naturalHeight;
        const scale = Math.max(w / sw, h / sh) * zoom;
        const dw = sw * scale;
        const dh = sh * scale;
        const dx = (w - dw) / 2;
        const dy = (h - dh) / 2;
        ctx.drawImage(src, dx, dy, dw, dh);
      }
    }

    // ซับไตเติล "บรรทัดเดียว" ในตำแหน่ง Safe Zone (สูงจากขอบล่าง ~31% เว้นขอบขวาไม่ให้บัง UI)
    const capIndex = Math.min(
      this.captions.length - 1,
      Math.floor(elapsedSec / 2.2)
    );
    const captionText = this.captions[capIndex] || "";

    if (captionText) {
      ctx.save();
      ctx.font = "700 54px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const centerX = w * 0.46; // เยื้องซ้ายเล็กน้อยเพื่อเว้นพื้นที่ UI ขวาของแพลตฟอร์ม
      const centerY = h * 0.64; // อยู่เหนือแถบตะกร้าและคำบรรยายด้านล่าง

      const metrics = ctx.measureText(captionText);
      const boxW = Math.min(w * 0.8, metrics.width + 64);
      const boxH = 92;

      ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
      ctx.beginPath();
      ctx.roundRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH, 18);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(captionText, centerX, centerY + 2, boxW - 32);
      ctx.restore();
    }
  }

  playPreview() {
    this.stopPreview();
    this.isPlaying = true;
    const startPerf = performance.now();
    if (this.audioEl.src) {
      this.audioEl.currentTime = 0;
      this.audioEl.play().catch(() => {});
    }

    const tick = (now) => {
      if (!this.isPlaying) return;
      const elapsed = (now - startPerf) / 1000;
      this.drawFrame(elapsed);
      if (elapsed < 15) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.stopPreview();
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopPreview() {
    this.isPlaying = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (!this.audioEl.paused) this.audioEl.pause();
  }

  async exportVideo(durationSec = 12) {
    this.stopPreview();
    const stream = this.canvas.captureStream(30);

    // ผสานเสียงพากย์ถ้ามี
    if (this.audioEl.src) {
      try {
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const source = audioCtx.createMediaElementSource(this.audioEl);
        const dest = audioCtx.createMediaStreamDestination();
        source.connect(dest);
        source.connect(audioCtx.destination);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        this.audioEl.currentTime = 0;
        await this.audioEl.play();
      } catch {
        // ส่งออกเฉพาะภาพหากเบราว์เซอร์บล็อก AudioContext
      }
    }

    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";

    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    recorder.start();
    const startTime = performance.now();

    await new Promise((resolve) => {
      const renderLoop = (now) => {
        const elapsed = (now - startTime) / 1000;
        this.drawFrame(elapsed);
        if (elapsed < durationSec) {
          requestAnimationFrame(renderLoop);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(renderLoop);
    });

    recorder.stop();
    if (!this.audioEl.paused) this.audioEl.pause();
    return donePromise;
  }
}

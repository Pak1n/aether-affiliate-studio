export class AffiliateVideoRenderer {
  constructor(canvas, audioEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.audioEl = audioEl;
    this.mediaItems = [];
    this.captions = ["กดดูสินค้าที่ตะกร้าได้เลย"];
    this.animId = null;
    this.playing = false;
  }

  loadMedia(files, captions) {
    if (Array.isArray(captions) && captions.length > 0) {
      this.captions = captions;
    }
    this.mediaItems = [];

    for (const file of files) {
      const url = URL.createObjectURL(file);
      if (file.type.startsWith("video/")) {
        const video = document.createElement("video");
        video.src = url;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.play().catch(() => {});
        this.mediaItems.push({ kind: "video", node: video });
      } else {
        const img = new Image();
        img.src = url;
        this.mediaItems.push({ kind: "image", node: img });
      }
    }
    this.renderAt(0);
  }

  setCaptions(captions) {
    this.captions = captions.length ? captions : ["กดดูสินค้าที่ตะกร้าได้เลย"];
    this.renderAt(0);
  }

  renderAt(sec) {
    const { width: w, height: h } = this.canvas;
    const ctx = this.ctx;

    // พื้นหลังมินิมอลเมื่อยังไม่มีรูป
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#12141a");
    grad.addColorStop(1, "#090a0d");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // ตัดสลับฉากทุก 1.5 วินาที พร้อม Ken Burns Zoom
    const shotDuration = 1.5;
    const shotIndex = Math.floor(sec / shotDuration);
    const localProgress = (sec % shotDuration) / shotDuration;
    const scaleBoost = 1 + localProgress * 0.09;

    if (this.mediaItems.length > 0) {
      const active = this.mediaItems[shotIndex % this.mediaItems.length];
      const el = active.node;
      const ready = active.kind === "video" ? el.readyState >= 2 : el.complete && el.naturalWidth > 0;

      if (ready) {
        const sw = active.kind === "video" ? el.videoWidth : el.naturalWidth;
        const sh = active.kind === "video" ? el.videoHeight : el.naturalHeight;
        const ratio = Math.max(w / sw, h / sh) * scaleBoost;
        const dw = sw * ratio;
        const dh = sh * ratio;
        ctx.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
    }

    // ซับไตเติลบรรทัดเดียว ในตำแหน่ง Safe Zone (ไม่บังปุ่มตะกร้าด้านล่างและเมนูด้านขวา)
    const totalDuration = this.audioEl.duration && isFinite(this.audioEl.duration) ? this.audioEl.duration : 11;
    const perLine = Math.max(1.2, totalDuration / this.captions.length);
    const lineIdx = Math.min(this.captions.length - 1, Math.floor(sec / perLine));
    const currentLine = this.captions[lineIdx] || "";

    if (currentLine) {
      ctx.save();
      ctx.font = "700 52px 'Noto Sans Thai', 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const safeX = w * 0.455;
      const safeY = h * 0.64;
      const textWidth = ctx.measureText(currentLine).width;
      const pillW = Math.min(w * 0.78, textWidth + 68);
      const pillH = 88;

      ctx.fillStyle = "rgba(15, 17, 21, 0.78)";
      ctx.beginPath();
      ctx.roundRect(safeX - pillW / 2, safeY - pillH / 2, pillW, pillH, 20);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(currentLine, safeX, safeY + 2, pillW - 36);
      ctx.restore();
    }
  }

  play(fallbackText = "") {
    this.stop();
    this.playing = true;
    const t0 = performance.now();

    if (this.audioEl.src) {
      this.audioEl.currentTime = 0;
      this.audioEl.play().catch(() => {});
    } else if (fallbackText && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(fallbackText);
      utter.lang = "th-TH";
      window.speechSynthesis.speak(utter);
    }

    const maxSec = this.audioEl.duration && isFinite(this.audioEl.duration) ? this.audioEl.duration : 12;

    const loop = (now) => {
      if (!this.playing) return;
      const elapsed = (now - t0) / 1000;
      this.renderAt(elapsed);
      if (elapsed < maxSec) {
        this.animId = requestAnimationFrame(loop);
      } else {
        this.stop();
      }
    };
    this.animId = requestAnimationFrame(loop);
  }

  stop() {
    this.playing = false;
    if (this.animId) cancelAnimationFrame(this.animId);
    if (!this.audioEl.paused) this.audioEl.pause();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  async exportBlob() {
    this.stop();
    const duration = this.audioEl.duration && isFinite(this.audioEl.duration) ? Math.ceil(this.audioEl.duration) : 11;
    const stream = this.canvas.captureStream(30);

    if (this.audioEl.src) {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaElementSource(this.audioEl);
        const dest = ctx.createMediaStreamDestination();
        src.connect(dest);
        src.connect(ctx.destination);
        dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
        this.audioEl.currentTime = 0;
        await this.audioEl.play();
      } catch {
        // กรณีเบราว์เซอร์จำกัดการดึงเสียงซ้ำ
      }
    }

    const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";

    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const finished = new Promise((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    });

    recorder.start();
    const start = performance.now();

    await new Promise((resolve) => {
      const step = (now) => {
        const sec = (now - start) / 1000;
        this.renderAt(sec);
        if (sec < duration) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });

    recorder.stop();
    if (!this.audioEl.paused) this.audioEl.pause();
    return finished;
  }
}

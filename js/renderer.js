export class AffiliateVideoRenderer {
  constructor(canvas, audioEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.audioEl = audioEl;
    this.mediaItems = [];
    this.scenes = [];
    this.captions = ["รอรับสคริปต์และสร้างฉาก"];
    this.animId = null;
    this.playing = false;
    this.playbackStartPerf = 0;
  }

  loadMedia(files, captions, remoteImageUrls = [], scenes = []) {
    if (Array.isArray(captions) && captions.length > 0) this.captions = captions;
    if (Array.isArray(scenes)) this.scenes = scenes;
    this.mediaItems = [];

    for (const file of files) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      img.onload = () => this.renderAt(this.getCurrentSec());
      this.mediaItems.push(img);
    }

    const urls = Array.isArray(remoteImageUrls)
      ? remoteImageUrls
      : remoteImageUrls
      ? [remoteImageUrls]
      : [];

    if (this.mediaItems.length === 0 && urls.length > 0) {
      for (const u of urls) {
        const img = new Image();
        let retried = false;
        img.crossOrigin = "anonymous";
        img.onload = () => this.renderAt(this.getCurrentSec());
        img.onerror = () => {
          if (!retried) {
            retried = true;
            img.removeAttribute("crossOrigin");
            img.src = u;
          }
        };
        img.src = u;
        this.mediaItems.push(img);
      }
    }

    this.renderAt(0);
  }

  setCaptions(captions) {
    this.captions = captions.length ? captions : ["รอรับสคริปต์และสร้างฉาก"];
    this.renderAt(this.getCurrentSec());
  }

  getCurrentSec() {
    if (this.audioEl.src && !this.audioEl.paused && isFinite(this.audioEl.currentTime)) {
      return this.audioEl.currentTime;
    }
    if (this.playing) {
      return (performance.now() - this.playbackStartPerf) / 1000;
    }
    return 0;
  }

  getCaptionAtSec(sec, totalDuration) {
    const lines = this.captions;
    if (!lines.length) return "";
    const weights = lines.map((l) => Math.max(4, l.replace(/\s+/g, "").length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let cursor = 0;
    for (let i = 0; i < lines.length; i++) {
      const seg = (weights[i] / totalWeight) * totalDuration;
      if (sec >= cursor && sec <= cursor + seg + 0.05) return lines[i];
      cursor += seg;
    }
    return lines[lines.length - 1];
  }

  renderAt(sec) {
    const { width: w, height: h } = this.canvas;
    const ctx = this.ctx;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#f5f5f7");
    grad.addColorStop(1, "#e5e5ea");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const shotDur = 1.6;
    const shotIdx = Math.floor(sec / shotDur);
    const zoom = 1 + ((sec % shotDur) / shotDur) * 0.08;

    const readyImgs = this.mediaItems.filter((img) => img.complete && img.naturalWidth > 0);
    if (readyImgs.length > 0) {
      const img = readyImgs[shotIdx % readyImgs.length];
      const ratio = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
      const dw = img.naturalWidth * ratio;
      const dh = img.naturalHeight * ratio;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = "#1d1d1f";
      ctx.font = "600 40px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("แนบรูปหรือลิงก์สินค้าเพื่อแสดงในฉาก", w * 0.48, h * 0.36);
    }

    // แสดงข้อมูลฉาก/ตัวละครที่ผ่านการตรวจแบบคลีนด้านบน (ไม่ใช้ชื่อแพลตฟอร์ม)
    if (this.scenes.length > 0) {
      const activeScene = this.scenes[shotIdx % this.scenes.length];
      ctx.save();
      ctx.fillStyle = "rgba(18, 19, 23, 0.72)";
      ctx.beginPath();
      ctx.roundRect(64, 90, w - 128, 86, 18);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 32px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = `${activeScene.character || "ฉาก"} • ${activeScene.setting || ""}`.slice(0, 42);
      ctx.fillText(label, w / 2, 133);
      ctx.restore();
    }

    // ซับไตเติล 1 บรรทัด ใน Safe Zone สัมพันธ์กับจังหวะเสียงพูด
    const totalDuration =
      this.audioEl.duration && isFinite(this.audioEl.duration) && this.audioEl.duration > 1
        ? this.audioEl.duration
        : Math.max(8, this.captions.length * 2.1);

    const activeLine = this.getCaptionAtSec(sec, totalDuration);
    if (activeLine) {
      ctx.save();
      ctx.font = "700 50px 'Noto Sans Thai', 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const safeX = w * 0.455;
      const safeY = h * 0.64;
      const textW = ctx.measureText(activeLine).width;
      const pillW = Math.min(w * 0.76, textW + 68);
      const pillH = 84;

      ctx.fillStyle = "rgba(18, 19, 23, 0.84)";
      ctx.beginPath();
      ctx.roundRect(safeX - pillW / 2, safeY - pillH / 2, pillW, pillH, 18);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(activeLine, safeX, safeY + 2, pillW - 32);
      ctx.restore();
    }
  }

  play(fallbackText = "") {
    this.stop();
    this.playing = true;
    this.playbackStartPerf = performance.now();

    if (this.audioEl.src) {
      this.audioEl.currentTime = 0;
      this.audioEl.play().catch(() => {});
    } else if (fallbackText && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(fallbackText);
      utter.lang = "th-TH";
      window.speechSynthesis.speak(utter);
    }

    const loop = () => {
      if (!this.playing) return;
      const sec = this.getCurrentSec();
      this.renderAt(sec);
      const audioDone = this.audioEl.src && this.audioEl.ended;
      const fallbackDone = !this.audioEl.src && sec >= Math.max(9, this.captions.length * 2.1);
      if (!audioDone && !fallbackDone) {
        this.animId = requestAnimationFrame(loop);
      } else {
        this.renderAt(0);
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
    const duration =
      this.audioEl.duration && isFinite(this.audioEl.duration) && this.audioEl.duration > 1
        ? Math.ceil(this.audioEl.duration)
        : Math.max(10, Math.ceil(this.captions.length * 2.1));

    const stream = this.canvas.captureStream(30);
    if (this.audioEl.src) {
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaElementSource(this.audioEl);
        const dest = ctx.createMediaStreamDestination();
        src.connect(dest);
        src.connect(ctx.destination);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
        this.audioEl.currentTime = 0;
        await this.audioEl.play();
      } catch {}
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
        const sec =
          this.audioEl.src && !this.audioEl.paused && isFinite(this.audioEl.currentTime)
            ? this.audioEl.currentTime
            : (now - start) / 1000;
        this.renderAt(sec);
        if (sec < duration && !(this.audioEl.src && this.audioEl.ended)) {
          requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      requestAnimationFrame(step);
    });
    recorder.stop();
    if (!this.audioEl.paused) this.audioEl.pause();
    return finished;
  }
}

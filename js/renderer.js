export class AffiliateVideoRenderer {
  constructor(canvas, audioEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.audioEl = audioEl;
    this.mediaItems = [];
    this.captions = ["กดดูสินค้าที่ตะกร้าได้เลย"];
    this.animId = null;
    this.playing = false;
    this.playbackStartPerf = 0;
  }

  loadMedia(files, captions, remoteImageUrls = []) {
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
        img.onload = () => this.renderAt(this.getCurrentSec());
        this.mediaItems.push({ kind: "image", node: img });
      }
    }

    const urls = Array.isArray(remoteImageUrls)
      ? remoteImageUrls
      : remoteImageUrls
      ? [remoteImageUrls]
      : [];

    if (this.mediaItems.length === 0 && urls.length > 0) {
      for (const u of urls) {
        this.addRemoteImage(u);
      }
    }

    this.renderAt(0);
  }

  addRemoteImage(url) {
    const img = new Image();
    let triedWithoutCors = false;
    img.crossOrigin = "anonymous";
    img.onload = () => this.renderAt(this.getCurrentSec());
    img.onerror = () => {
      if (!triedWithoutCors) {
        triedWithoutCors = true;
        img.removeAttribute("crossOrigin");
        img.src = url;
      }
    };
    img.src = url;
    this.mediaItems.push({ kind: "image", node: img });
  }

  setCaptions(captions) {
    this.captions = captions.length ? captions : ["กดดูสินค้าที่ตะกร้าได้เลย"];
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
    const totalWeight = weights.reduce((acc, n) => acc + n, 0);
    let cursor = 0;
    for (let i = 0; i < lines.length; i++) {
      const segLen = (weights[i] / totalWeight) * totalDuration;
      if (sec >= cursor && sec <= cursor + segLen + 0.05) {
        return lines[i];
      }
      cursor += segLen;
    }
    return lines[lines.length - 1];
  }

  renderAt(sec) {
    const { width: w, height: h } = this.canvas;
    const ctx = this.ctx;

    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, "#f5f5f7");
    bgGrad.addColorStop(1, "#e5e5ea");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const shotDuration = 1.5;
    const shotIndex = Math.floor(sec / shotDuration);
    const localProgress = (sec % shotDuration) / shotDuration;
    const scaleBoost = 1 + localProgress * 0.08;

    const readyItems = this.mediaItems.filter((item) =>
      item.kind === "video"
        ? item.node.readyState >= 2
        : item.node.complete && item.node.naturalWidth > 0
    );

    if (readyItems.length > 0) {
      const active = readyItems[shotIndex % readyItems.length];
      const el = active.node;
      const sw = active.kind === "video" ? el.videoWidth : el.naturalWidth;
      const sh = active.kind === "video" ? el.videoHeight : el.naturalHeight;
      const ratio = Math.max(w / sw, h / sh) * scaleBoost;
      const dw = sw * ratio;
      const dh = sh * ratio;
      ctx.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = "#1d1d1f";
      ctx.font = "600 40px 'Noto Sans Thai', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("กำลังดึงรูปสินค้าหรือรอแนบรูป...", w * 0.48, h * 0.42);
    }

    const totalDuration =
      this.audioEl.duration && isFinite(this.audioEl.duration) && this.audioEl.duration > 1
        ? this.audioEl.duration
        : Math.max(8, this.captions.length * 2.2);

    const activeCaption = this.getCaptionAtSec(sec, totalDuration);

    if (activeCaption) {
      ctx.save();
      ctx.font = "700 50px 'Noto Sans Thai', 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const safeX = w * 0.455;
      const safeY = h * 0.64;
      const textWidth = ctx.measureText(activeCaption).width;
      const pillW = Math.min(w * 0.76, textWidth + 68);
      const pillH = 84;

      ctx.fillStyle = "rgba(18, 19, 23, 0.84)";
      ctx.beginPath();
      ctx.roundRect(safeX - pillW / 2, safeY - pillH / 2, pillW, pillH, 18);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(activeCaption, safeX, safeY + 2, pillW - 32);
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

      const hasAudioEnded = this.audioEl.src && this.audioEl.ended;
      const fallbackDone = !this.audioEl.src && sec >= Math.max(9, this.captions.length * 2.2);

      if (!hasAudioEnded && !fallbackDone) {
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
        : Math.max(10, Math.ceil(this.captions.length * 2.2));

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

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

    const shotDur = 1.6;
    const shotIdx = Math.floor(sec / shotDur);
    const shotT = (sec % shotDur) / shotDur;
    const activeScene = this.scenes.length > 0 ? this.scenes[shotIdx % this.scenes.length] : null;
    const isImpact = activeScene?.impactEffect === "crack" && shotT > 0.45 && shotT < 0.85;

    // แรงสั่นเบาๆ ช่วง impact
    const shakeX = isImpact ? Math.sin(sec * 55) * 9 : 0;
    const shakeY = isImpact ? Math.cos(sec * 48) * 7 : 0;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 1. ฉากโพล้เพล้ตัดแสงภายในอบอุ่น สไตล์ 3D Architectural Simulation แบบแมตต์
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, "#263248");
    skyGrad.addColorStop(0.55, "#465873");
    skyGrad.addColorStop(1, "#2b303a");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // แผงผนังสถาปัตยกรรม + หน้าต่างไฟอุ่น + พื้นไม้แมตต์มุมกึ่งไอโซเมตริก
    ctx.fillStyle = "#cfd5df";
    ctx.fillRect(80, 260, w - 160, 680);

    // หน้าต่างแสงไฟอุ่นตัดเงาโพล้เพล้
    ctx.fillStyle = "#ffbe55";
    ctx.fillRect(150, 340, 220, 190);
    ctx.strokeStyle = "#f4f6f9";
    ctx.lineWidth = 10;
    ctx.strokeRect(150, 340, 220, 190);

    // พื้นไม้กระดานเรียบเนียน
    const woodGrad = ctx.createLinearGradient(0, 920, 0, h);
    woodGrad.addColorStop(0, "#b5895a");
    woodGrad.addColorStop(1, "#7c5834");
    ctx.fillStyle = woodGrad;
    ctx.beginPath();
    ctx.moveTo(0, 960);
    ctx.lineTo(w, 880);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // 2. รูปสินค้า (ที่แนบหรือดึงจากลิงก์) ผสานในฉากพร้อมซูมขยับนุ่มๆ
    const zoom = 1 + shotT * 0.06;
    const readyImgs = this.mediaItems.filter((img) => img.complete && img.naturalWidth > 0);
    if (readyImgs.length > 0) {
      const img = readyImgs[shotIdx % readyImgs.length];
      const boxW = 540 * zoom;
      const boxH = 540 * zoom;
      const cx = w * 0.56;
      const cy = h * 0.37;

      // เงาใต้ตัวสินค้า
      ctx.fillStyle = "rgba(10, 14, 22, 0.32)";
      ctx.beginPath();
      ctx.ellipse(cx, cy + boxH * 0.52, boxW * 0.36, 26, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 28);
      ctx.clip();
      const ratio = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
      const dw = img.naturalWidth * ratio;
      const dh = img.naturalHeight * ratio;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();

      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 28);
      ctx.stroke();
    }

    // 3. ตัวละคร 3D สไตล์มินิมอล หมวกกันน็อกสีเหลือง + ชุดหมีสีเทา (จังหวะขยับเป็นบีต)
    const stepBeat = Math.sin(shotT * Math.PI * 2) * 8;
    const charX = 235;
    const charY = 820 + (shotT < 0.7 ? stepBeat : 0);

    // เงาใต้ตัวละคร
    ctx.fillStyle = "rgba(12, 16, 24, 0.35)";
    ctx.beginPath();
    ctx.ellipse(charX, charY + 135, 78, 18, 0, 0, Math.PI * 2);
    ctx.fill();

    // ชุดหมีสีเทา
    ctx.fillStyle = "#6c737f";
    ctx.beginPath();
    ctx.roundRect(charX - 42, charY - 25, 84, 130, 18);
    ctx.fill();

    // หัวเรียบง่าย + หมวกกันน็อกสีเหลือง
    ctx.fillStyle = "#e6b89c";
    ctx.beginPath();
    ctx.arc(charX, charY - 62, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f5b800";
    ctx.beginPath();
    ctx.arc(charX, charY - 70, 38, Math.PI, 0);
    ctx.lineTo(charX + 48, charY - 68);
    ctx.lineTo(charX - 48, charY - 68);
    ctx.closePath();
    ctx.fill();

    // 4. 2D Badges (ดำ/ขาว/ส้ม) + เส้นชี้ callout สีขาว + จุด + รอยร้าวสีขาวตอน impact
    const badgeText = (activeScene?.badgeTag || "SIMULATION").toUpperCase().slice(0, 14);
    ctx.save();
    ctx.translate(210, 175);
    ctx.rotate(-0.04);
    ctx.fillStyle = shotIdx % 2 === 0 ? "#ff6a00" : "#14161a";
    ctx.beginPath();
    ctx.roundRect(-130, -28, 260, 56, 12);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 26px 'Inter', 'Noto Sans Thai', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, 0, 1);
    ctx.restore();

    // เส้นชี้ callout สีขาว + จุดปลาย
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(350, 195);
    ctx.lineTo(470, 260);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(470, 260, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // รอยร้าวสีขาวแฉกเมื่อเกิด impact
    if (isImpact) {
      ctx.save();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      const cx = w * 0.56;
      const cy = h * 0.37;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - 48, cy - 34);
      ctx.lineTo(cx - 82, cy - 18);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 56, cy - 28);
      ctx.lineTo(cx + 90, cy - 55);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 24, cy + 52);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // สิ้นสุด shake

    // 5. ซับไตเติล 1 บรรทัด ใน Safe Zone สัมพันธ์กับจังหวะเสียงพูด (ไม่มีชื่อแพลตฟอร์ม)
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

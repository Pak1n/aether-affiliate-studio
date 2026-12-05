import { Store } from "./store.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export async function discoverAvailableModels(apiKey) {
  const res = await fetch(`${API_BASE}/models?key=${encodeURIComponent(apiKey)}`);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ตรวจสอบคีย์ไม่สำเร็จ (${res.status}): ${errText.slice(0, 120)}`);
  }

  const data = await res.json();
  const models = (data.models || [])
    .filter(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent")
    )
    .map((m) => m.name.replace(/^models\//, ""));

  const textModels = models.filter(
    (name) =>
      !name.includes("tts") &&
      !name.includes("embedding") &&
      !name.includes("imagen") &&
      !name.includes("veo") &&
      !name.includes("aqa")
  );
  const ttsModels = models.filter((name) => name.includes("tts"));

  return { allModels: models, textModels, ttsModels };
}

export async function fetchProductSummary(rawInput) {
  const clean = rawInput.trim();
  if (!/^https?:\/\//i.test(clean)) return { text: clean, imageUrls: [] };

  try {
    const readerUrl = `https://r.jina.ai/http://${clean.replace(/^https?:\/\//i, "")}`;
    const res = await fetch(readerUrl, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return { text: clean, imageUrls: [] };
    const body = await res.text();

    const foundUrls = [];
    const mdMatches = [...body.matchAll(/!\[[^\]]*\]\(((?:https?:)?\/\/[^\s)]+)\)/gi)];
    for (const m of mdMatches) {
      const normalized = normalizeMediaUrl(m[1]);
      if (normalized && !foundUrls.includes(normalized)) foundUrls.push(normalized);
    }

    const rawUrlMatches = [
      ...body.matchAll(/https?:\/\/[^\s"'<>)]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s"'<>)]*)?/gi)
    ];
    for (const m of rawUrlMatches) {
      const normalized = normalizeMediaUrl(m[0]);
      if (normalized && !foundUrls.includes(normalized)) foundUrls.push(normalized);
    }

    return {
      text: `${clean}\nรายละเอียดสินค้า: ${body.slice(0, 1200)}`,
      imageUrls: foundUrls.slice(0, 5)
    };
  } catch {
    return { text: clean, imageUrls: [] };
  }
}

function normalizeMediaUrl(url) {
  if (!url) return "";
  if (url.startsWith("//")) return `https:${url}`;
  return url;
}

export async function fileToInlinePart(file) {
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  return {
    inlineData: {
      mimeType: file.type || "image/jpeg",
      data: base64
    }
  };
}

export async function createScriptSinglePass({
  apiKey,
  productInfo,
  strategy,
  preferredModel,
  imageParts = []
}) {
  const { textModels } = await discoverAvailableModels(apiKey);
  if (!textModels.length) {
    throw new Error("ไม่พบโมเดลสร้างข้อความที่ใช้งานได้ในคีย์นี้");
  }

  const orderedCandidates = [];
  if (preferredModel && preferredModel !== "auto" && textModels.includes(preferredModel)) {
    orderedCandidates.push(preferredModel);
  }
  for (const m of pickPrioritizedModels(textModels)) {
    if (!orderedCandidates.includes(m)) orderedCandidates.push(m);
  }

  const strategyRule =
    strategy === "problem"
      ? "เล่าเรื่องจากปัญหาหรือกระแสจริงแบบมีเหตุผล แล้วเชื่อมโยงว่าตัวสินค้าที่เห็นช่วยแก้ปัญหานั้นได้อย่างไร"
      : strategy === "impulse"
      ? "เล่าแบบของใช้ซ้ำหรือของจิปาถะ ไม่ต้องเกริ่นยาว เน้นความคุ้ม ความสะดวก หรือความน่าใช้"
      : "ดูตัวสินค้าแล้วเลือกเองว่าควรเล่าแบบแก้ปัญหา/กระแส หรือแบบของใช้ซ้ำ/จิปาถะให้เข้ากับของชิ้นนี้ที่สุด";

  const prompt = `
คุณเป็นคนเล่าเรื่องสายปักตะกร้าที่พูดจาเป็นกันเอง เหมือนนั่งคุยเล่าให้เพื่อนฟัง สนุก ไม่แข็ง ไม่เป็นทางการ ไม่ใช้ศัพท์ขายของแข็งๆ
ดูข้อมูลและรูปสินค้าที่แนบมา แล้วทำงานให้จบในรอบเดียว:
1. แต่งบทพูดภาษาไทยสไตล์เล่าเรื่องสนุกๆ เหมือนคุยกันเอง ความยาวประมาณ 10-14 วินาที (ราว 30-45 คำ) อ้างอิงสิ่งที่เห็นจากตัวสินค้าจริง
2. วิจารณ์ร่างแรกเอง (จุดที่ฟังแล้วเกร็ง เวิ่นเว้อ ไม่สมเหตุสมผล หรือเสี่ยงคำต้องห้ามแพลตฟอร์ม) แล้วแก้ให้ลื่นหูและเป็นธรรมชาติที่สุด
3. หั่นบทพูดเป็นวลีสั้นๆ สำหรับซับไตเติล "1 บรรทัดต่อท่อน" ตามลำดับคำพูดจริง (ยาวไม่เกิน 15 ตัวอักษรต่อวลี เพื่อไม่ให้ซับขึ้น 2 บรรทัด)
4. ห้ามเอ่ยชื่อแพลตฟอร์ม เช่น TikTok, Shopee, YouTube, Facebook ในสคริปต์

ข้อมูลสินค้า: ${productInfo}
แนวทางการเล่า: ${strategyRule}

ตอบกลับเป็น JSON เท่านั้น:
{"critiqueNote":"สรุปสั้นๆ ว่าแก้จุดไหนให้ลื่นขึ้น","finalScript":"บทพูดที่แก้แล้ว","captions":["วลี 1","วลี 2","วลี 3"]}
`.trim();

  const parts = [{ text: prompt }, ...imageParts.slice(0, 2)];

  let chosenModel = null;
  let parsed = null;
  let lastErrorMsg = "";

  for (const candidate of orderedCandidates) {
    const res = await fetch(
      `${API_BASE}/models/${encodeURIComponent(candidate)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.72,
            maxOutputTokens: 650
          }
        })
      }
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      lastErrorMsg = `${candidate} (${res.status}): ${errBody.slice(0, 90)}`;
      if ([400, 404, 429, 500, 503].includes(res.status)) continue;
      throw new Error(`สร้างสคริปต์ไม่สำเร็จ ${lastErrorMsg}`);
    }

    const payload = await res.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const jsonObj = extractJsonObject(rawText);

    if (jsonObj && jsonObj.finalScript) {
      chosenModel = candidate;
      parsed = jsonObj;
      break;
    } else if (rawText.trim()) {
      chosenModel = candidate;
      const cleanScript = rawText.replace(/```json|```/g, "").trim();
      parsed = {
        critiqueNote: "ปรับโทนให้เล่าสนุกและเป็นกันเองขึ้น",
        finalScript: cleanScript,
        captions: chunkIntoSingleLines(cleanScript)
      };
      break;
    }
  }

  if (!parsed || !chosenModel) {
    throw new Error(`สร้างสคริปต์ไม่สำเร็จ — ${lastErrorMsg || "ลองเลือกโมเดลในตั้งค่า"}`);
  }

  const finalScript = String(parsed.finalScript || "").trim();
  const captions =
    Array.isArray(parsed.captions) && parsed.captions.length > 0
      ? parsed.captions.map((line) => clampSingleLine(String(line))).filter(Boolean)
      : chunkIntoSingleLines(finalScript);

  return {
    modelUsed: chosenModel,
    critiqueNote: String(parsed.critiqueNote || "ปรับโทนให้เล่าสนุกและลื่นหูแล้ว"),
    finalScript,
    captions
  };
}

export async function generateVoiceTrack({ apiKey, script, voiceName }) {
  const cleanScript = script.trim();
  const cacheKey = `${voiceName}::${cleanScript}`;
  const hit = Store.getCachedAudio(cacheKey);
  if (hit) {
    return { blob: hit, sourceLabel: "แคชในเครื่อง (ไม่เสียโทเคนเพิ่ม)" };
  }

  const { ttsModels } = await discoverAvailableModels(apiKey);
  const orderedTts = pickPrioritizedTtsModels(ttsModels);

  for (const ttsModel of orderedTts) {
    const res = await fetch(
      `${API_BASE}/models/${encodeURIComponent(ttsModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: cleanScript }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName }
              }
            }
          }
        })
      }
    );

    if (res.ok) {
      const data = await res.json();
      const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (inline?.data) {
        const wavBlob = pcm16ToWav(inline.data, 24000);
        Store.setCachedAudio(cacheKey, wavBlob);
        return { blob: wavBlob, sourceLabel: `AI Studio (${ttsModel})` };
      }
    }
  }

  return { blob: null, sourceLabel: "เสียงอ่านเบราว์เซอร์ (โหมดสำรอง)" };
}

function extractJsonObject(text) {
  const cleaned = text.replace(/```json|```/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function pickPrioritizedModels(models) {
  const preferredOrder = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite"
  ];
  const result = [];
  for (const prefix of preferredOrder) {
    for (const m of models) {
      if ((m === prefix || m.startsWith(prefix + "-")) && !result.includes(m)) {
        result.push(m);
      }
    }
  }
  for (const m of models) {
    if (m.startsWith("gemini-") && !result.includes(m)) result.push(m);
  }
  for (const m of models) {
    if (!result.includes(m)) result.push(m);
  }
  return result;
}

function pickPrioritizedTtsModels(ttsModels) {
  const priority = [
    "gemini-3.8-flash-tts",
    "gemini-3.8-flash-lite-tts",
    "gemini-2.5-flash-preview-tts"
  ];
  const result = [];
  for (const p of priority) {
    for (const m of ttsModels) {
      if ((m === p || m.startsWith(p)) && !result.includes(m)) {
        result.push(m);
      }
    }
  }
  for (const m of ttsModels) {
    if (!result.includes(m)) result.push(m);
  }
  return result;
}

export function chunkIntoSingleLines(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return ["เล่าเรื่องของชิ้นนี้ให้ฟัง"];
  const tokens = clean.split(" ");
  const out = [];
  let buf = "";

  for (const tk of tokens) {
    const candidate = buf ? `${buf} ${tk}` : tk;
    if (candidate.length <= 15) {
      buf = candidate;
    } else {
      if (buf) out.push(buf);
      buf = tk.slice(0, 15);
    }
  }
  if (buf) out.push(buf);
  return out;
}

function clampSingleLine(str) {
  const s = str.replace(/\s+/g, " ").trim();
  return s.length > 16 ? `${s.slice(0, 15)}…` : s;
}

function pcm16ToWav(base64Data, sampleRate) {
  const raw = atob(base64Data);
  const len = raw.length;
  const buf = new ArrayBuffer(44 + len);
  const view = new DataView(buf);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + len, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, len, true);

  for (let i = 0; i < len; i++) {
    view.setUint8(44 + i, raw.charCodeAt(i));
  }
  return new Blob([buf], { type: "audio/wav" });
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}

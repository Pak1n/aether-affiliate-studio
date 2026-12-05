import { Store } from "./store.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

/**
 * ตรวจเช็กโมเดลที่คีย์ของผู้ใช้เรียกใช้งานได้จริง เพื่อตัดปัญหา 404 ถาวร
 */
export async function discoverAvailableModels(apiKey) {
  const res = await fetch(`${API_BASE}/models?key=${encodeURIComponent(apiKey)}`);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ตรวจสอบคีย์ไม่สำเร็จ (${res.status}): ${errText.slice(0, 120)}`);
  }

  const data = await res.json();
  const models = (data.models || [])
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""));

  const textModels = models.filter((name) => !name.includes("tts") && !name.includes("embedding") && !name.includes("imagen"));
  const ttsModels = models.filter((name) => name.includes("tts"));

  return { allModels: models, textModels, ttsModels };
}

export async function fetchProductSummary(rawInput) {
  const clean = rawInput.trim();
  if (!/^https?:\/\//i.test(clean)) return clean;

  try {
    const readerUrl = `https://r.jina.ai/http://${clean.replace(/^https?:\/\//i, "")}`;
    const res = await fetch(readerUrl, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return clean;
    const text = await res.text();
    return `${clean}\nข้อมูลสินค้าจากหน้าเว็บ: ${text.slice(0, 1000)}`;
  } catch {
    return clean;
  }
}

export async function createScriptSinglePass({ apiKey, productInfo, strategy, preferredModel }) {
  const { textModels } = await discoverAvailableModels(apiKey);
  const chosenModel =
    preferredModel && preferredModel !== "auto" && textModels.includes(preferredModel)
      ? preferredModel
      : pickBestTextModel(textModels);

  if (!chosenModel) {
    throw new Error("ไม่พบโมเดลสร้างข้อความที่รองรับในคีย์นี้");
  }

  const strategyRule =
    strategy === "problem"
      ? "ใช้กลยุทธ์แก้ปัญหา/เกาะกระแสที่มีเหตุผลรองรับ โยงปัญหาจริงเข้ากับวิธีที่สินค้าแก้ได้"
      : strategy === "impulse"
      ? "ใช้กลยุทธ์ของใช้ซ้ำ/จิปาถะ ไม่ต้องเกริ่นยาว เน้นความคุ้ม ความสะดวก หรือความน่าใช้"
      : "วิเคราะห์เองว่าสินค้านี้เหมาะกับแนวแก้ปัญหา/กระแส หรือแนวของใช้ซ้ำ/จิปาถะ แล้วเลือกแนวที่ขายดีที่สุด";

  const prompt = `
คุณคือนักเขียนสคริปต์และผู้กำกับคลิปปักตะกร้ามืออาชีพ
สินค้า: ${productInfo}
กลยุทธ์: ${strategyRule}

ให้ทำงาน 3 ขั้นตอนนี้ให้จบในรอบเดียว:
1. เขียนบทพูดภาษาไทยกระชับความยาว 10-14 วินาที (ประมาณ 30-45 คำ)
2. วิจารณ์ร่างแรกเอง (หาคำเวิ่นเว้อ ความไม่สมเหตุสมผล หรือคำเสี่ยงปิดกั้นการขาย) แล้วแก้เป็นฉบับสมบูรณ์
3. หั่นบทพูดเป็นวลีสั้นๆ สำหรับซับไตเติล "1 บรรทัดต่อท่อน" (ไม่เกิน 16 ตัวอักษรไทยต่อท่อน)
4. ห้ามเอ่ยชื่อแพลตฟอร์ม เช่น TikTok, Shopee, YouTube, Facebook ในสคริปต์

ตอบกลับเป็น JSON ตามรูปแบบนี้เท่านั้น:
{
  "critiqueNote": "สรุปสั้นๆ ว่าแก้จุดบกพร่องอะไรไป",
  "finalScript": "บทพูดฉบับสมบูรณ์",
  "captions": ["วลี 1", "วลี 2", "วลี 3"]
}
`.trim();

  const res = await fetch(`${API_BASE}/models/${chosenModel}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 500,
        responseMimeType: "application/json"
      }
    })
  });

  if (!res.ok) {
    throw new Error(`สร้างสคริปต์ไม่สำเร็จ (${res.status})`);
  }

  const payload = await res.json();
  const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  const parsed = JSON.parse(text);

  const finalScript = (parsed.finalScript || "").trim();
  const captions =
    Array.isArray(parsed.captions) && parsed.captions.length > 0
      ? parsed.captions.map((line) => clampSingleLine(String(line)))
      : chunkIntoSingleLines(finalScript);

  return {
    modelUsed: chosenModel,
    critiqueNote: parsed.critiqueNote || "ตรวจสอบความกระชับและกฎแพลตฟอร์มแล้ว",
    finalScript,
    captions
  };
}

export async function generateVoiceTrack({ apiKey, script, voiceName }) {
  const cacheKey = `${voiceName}::${script.trim()}`;
  const hit = Store.getCachedAudio(cacheKey);
  if (hit) {
    return { blob: hit, sourceLabel: "แคชในเครื่อง (ไม่เสียโทเคนเพิ่ม)" };
  }

  const { ttsModels } = await discoverAvailableModels(apiKey);
  const ttsModel = pickBestTtsModel(ttsModels);

  if (ttsModel) {
    const res = await fetch(`${API_BASE}/models/${ttsModel}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `พากย์เสียงภาษาไทยให้น่าฟัง เป็นธรรมชาติ กระชับ แบบรีวิวสินค้าจริง อ่านเฉพาะข้อความนี้:\n${script}`
              }
            ]
          }
        ],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName }
            }
          }
        }
      })
    });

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

  // Fallback หากคีย์ยังไม่เปิดใช้โมเดล TTS ให้ใช้เสียงอ่านของเบราว์เซอร์แทนเพื่อไม่ให้ระบบหยุดชะงัก
  return { blob: null, sourceLabel: "เสียงอ่านเบราว์เซอร์ (โหมดสำรอง)" };
}

function pickBestTextModel(models) {
  const priority = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
  for (const p of priority) {
    const found = models.find((m) => m === p || m.startsWith(p));
    if (found) return found;
  }
  return models[0] || null;
}

function pickBestTtsModel(ttsModels) {
  const priority = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"];
  for (const p of priority) {
    const found = ttsModels.find((m) => m === p || m.startsWith(p));
    if (found) return found;
  }
  return ttsModels[0] || null;
}

export function chunkIntoSingleLines(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return ["ไอเทมดีน่าใช้ กดดูที่ตะกร้าเลย"];
  const tokens = clean.split(" ");
  const out = [];
  let buf = "";

  for (const tk of tokens) {
    const candidate = buf ? `${buf} ${tk}` : tk;
    if (candidate.length <= 16) {
      buf = candidate;
    } else {
      if (buf) out.push(buf);
      buf = tk.slice(0, 16);
    }
  }
  if (buf) out.push(buf);
  return out;
}

function clampSingleLine(str) {
  const s = str.replace(/\s+/g, " ").trim();
  return s.length > 17 ? `${s.slice(0, 16)}…` : s;
}

function pcm16ToWav(base64Data, sampleRate) {
  const raw = atob(base64Data);
  const len = raw.length;
  const buf = new ArrayBuffer(44 + len);
  const view = new DataView(buf);

  const putStr = (offset, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  putStr(0, "RIFF");
  view.setUint32(4, 36 + len, true);
  putStr(8, "WAVE");
  putStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  putStr(36, "data");
  view.setUint32(40, len, true);

  for (let i = 0; i < len; i++) {
    view.setUint8(44 + i, raw.charCodeAt(i));
  }
  return new Blob([buf], { type: "audio/wav" });
}

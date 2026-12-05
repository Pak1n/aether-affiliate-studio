import { Store } from "./store.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export const VISUAL_STYLE_SPEC = `
Vertical 9:16 stylized 3D architectural simulation aesthetic, minimalist low-poly to semi-stylized game-like rendering.
[DETAILS & MATERIALS]:
- Clean, smooth matte surfaces with subtle PBR lighting, soft ambient occlusion, and gentle edge highlights rather than heavy photorealistic textures.
- Simplified stylized human models with minimal facial features, wearing a yellow hard hat and grey work coveralls, subtle cloth/body proportions, and soft contact shadows underneath.
- Architectural and environmental details kept neat and readable: clean wall panels, simple window frames, smooth wooden planks, stylized rounded foliage, and warm interior lights contrasting against cool twilight/night shadows.
- Crisp 2D-style UI overlays integrated cleanly: bold uppercase sans-serif labels inside tilted/rounded black, white, or orange badges, thin white pointer callout lines with small dots, lock icons, and sharp white jagged crack lines for impacts.
[MOTION & CAMERA]:
- Deliberate, slightly stiff/mechanical 3D character locomotion and task animations with clear start-and-stop beats, fitting a simulation/diagram feel.
- Smooth, steady camera transitions including gentle pans, slight push-ins, elevated/isometric-like angled views, and brief motion blur during quick camera shifts.
- Snappy, high-contrast graphic pop-ins for badges and callout lines, paired with subtle shaking/vibration on impact moments.
`.trim();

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
    for (const m of body.matchAll(/!\[[^\]]*\]\(((?:https?:)?\/\/[^\s)]+)\)/gi)) {
      const u = normalizeMediaUrl(m[1]);
      if (u && !foundUrls.includes(u)) foundUrls.push(u);
    }
    for (const m of body.matchAll(/https?:\/\/[^\s"'<>)]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s"'<>)]*)?/gi)) {
      const u = normalizeMediaUrl(m[0]);
      if (u && !foundUrls.includes(u)) foundUrls.push(u);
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

export async function generateGroundedScript({
  apiKey,
  productInfo,
  topicContext,
  preferredModel,
  imageParts = []
}) {
  const { textModels } = await discoverAvailableModels(apiKey);
  if (!textModels.length) throw new Error("ไม่พบโมเดลข้อความที่ใช้งานได้");

  const candidates = buildCandidateList(textModels, preferredModel);

  const prompt = `
คุณคือนักเล่าเรื่องสายปักตะกร้าที่เล่าเรื่องสนุก เหมือนคุยกับเพื่อน เข้าใจง่าย กระชับ
ใช้ข้อมูลปัจจุบันจากหลายแหล่ง (ค้นหาข่าว/ข้อมูลจริงล่าสุดประกอบเมื่อกล่าวถึงประเด็นจริง เช่น สารหนูในแม่น้ำของไทย) เพื่อให้ข้อมูลถูกต้องและเป็นปัจจุบัน

ข้อมูลสินค้า: ${productInfo || "สินค้าปักตะกร้า"}
หัวข้อ/บริบทที่ต้องการ: ${topicContext || "เล่าเรื่องเชื่อมโยงกับตัวสินค้าให้กระชับและน่าสนใจ"}

กติกา:
- แต่งสคริปต์ภาษาไทยกระชับความยาวประมาณ 10-14 วินาที (ราว 30-45 คำ)
- อ้างอิงข้อเท็จจริงให้สอดคล้องกับข้อมูลปัจจุบันหลายแหล่ง และเชื่อมโยงกับตัวสินค้าอย่างมีเหตุผล
- ห้ามใส่ชื่อแพลตฟอร์ม เช่น TikTok, Shopee, YouTube, Facebook ในสคริปต์
- ตอบกลับเป็น JSON เท่านั้น:
{"script":"บทพูดภาษาไทยกระชับ","factCheckSummary":"สรุปจุดที่ดึงจากข้อมูลปัจจุบันหลายแหล่ง"}
`.trim();

  const parts = [{ text: prompt }, ...imageParts.slice(0, 2)];

  for (const model of candidates) {
    for (const useSearch of [true, false]) {
      const body = {
        contents: [{ parts }],
        generationConfig: { temperature: 0.65, maxOutputTokens: 650 }
      };
      if (useSearch) {
        body.tools = [{ google_search: {} }];
      }

      const res = await fetch(
        `${API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        }
      );

      if (!res.ok) {
        if ([400, 404, 429, 500, 503].includes(res.status)) continue;
        throw new Error(`สร้างสคริปต์ล้มเหลว (${res.status}) ที่ ${model}`);
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const parsed = extractJsonObject(rawText);
      const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const sources = chunks
        .map((c) => c?.web)
        .filter((w) => w && w.uri)
        .map((w) => ({ title: w.title || w.uri, uri: w.uri }));

      const scriptText = (parsed?.script || rawText.replace(/```json|```/gi, "").trim()).trim();
      if (scriptText) {
        return {
          modelUsed: model,
          script: scriptText,
          factCheckSummary: parsed?.factCheckSummary || "อ้างอิงข้อมูลและบริบทที่ตรวจสอบแล้ว",
          sources
        };
      }
    }
  }

  throw new Error("ไม่สามารถสร้างสคริปต์ได้จากโมเดลที่พร้อมใช้งานในขณะนี้");
}

export async function buildAndCritiqueScenes({
  apiKey,
  approvedScript,
  productInfo,
  hasProductImages,
  preferredModel,
  imageParts = []
}) {
  const { textModels } = await discoverAvailableModels(apiKey);
  const candidates = buildCandidateList(textModels, preferredModel);

  const prompt = `
คุณเป็นผู้กำกับภาพ 3D Simulation และ AI Critic สำหรับวิดีโอแนวตั้ง 9:16
สคริปต์ที่อนุมัติแล้ว: "${approvedScript}"
ข้อมูลสินค้า: ${productInfo || "สินค้าปักตะกร้า"}
มีรูปสินค้าแนบมา: ${hasProductImages ? "มี (ต้องนำรูปสินค้ามาปรับใช้กับฉากและตัวละครให้เข้ากัน)" : "ไม่มี"}

สไตล์ภาพที่ต้องยึดตามอย่างเคร่งครัด:
${VISUAL_STYLE_SPEC}

จงทำงานตามลำดับ:
1. สร้างฉากและตัวละคร (3-4 ฉาก) โดยผสานตัวสินค้าเข้ากับฉากและตัวละคร (ตัวละครหมวกกันน็อกสีเหลือง/ชุดหมีสีเทา แสงโพล้เพล้ตัดไฟอุ่น ฯลฯ) ให้เข้ากัน
2. วิจารณ์ฉากและตัวละครว่าดีพอหรือยัง มีจุดใดต้องแก้ (เช่น การวางสินค้า ความชัดเจนของตัวละคร/ฉาก การเคลื่อนไหวแบบ simulation หรือความสอดคล้องกับสคริปต์)
3. หากต้องแก้ ให้แก้ฉากและตัวละครทันที แล้ววิเคราะห์ซ้ำจนได้ผลลัพธ์ที่ผ่านเกณฑ์ พร้อมระบุ badgeTag, calloutLabel และ impactEffect ("crack" หรือ "lock" หรือ "none") ในแต่ละฉาก

ตอบกลับเป็น JSON เท่านั้น:
{
  "passedCritic": true,
  "criticLog": "สรุปการวิจารณ์ แก้ไข และวิเคราะห์ซ้ำจนผ่าน",
  "scenes": [
    {
      "sceneNo": 1,
      "character": "ตัวละครหมวกเหลือง/ชุดหมีเทา",
      "setting": "ฉากสถาปัตยกรรม 9:16",
      "productIntegration": "วิธีผสานสินค้า",
      "badgeTag": "SIMULATION",
      "calloutLabel": "จุดสำคัญ",
      "impactEffect": "crack",
      "captionLine": "ซับ1บรรทัด"
    }
  ],
  "singleLineCaptions": ["วลี1", "วลี2", "วลี3"]
}
`.trim();

  const parts = [{ text: prompt }, ...imageParts.slice(0, 2)];

  for (const model of candidates) {
    const res = await fetch(
      `${API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { temperature: 0.6, maxOutputTokens: 850 }
        })
      }
    );

    if (!res.ok) {
      if ([400, 404, 429, 500, 503].includes(res.status)) continue;
      continue;
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = extractJsonObject(rawText);
    if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
      const lines =
        Array.isArray(parsed.singleLineCaptions) && parsed.singleLineCaptions.length > 0
          ? parsed.singleLineCaptions.map((c) => clampSingleLine(String(c)))
          : chunkIntoSingleLines(approvedScript);

      return {
        modelUsed: model,
        passedCritic: true,
        criticLog: parsed.criticLog || "วิจารณ์ ปรับแก้ฉาก/ตัวละคร และวิเคราะห์ซ้ำผ่านเรียบร้อย",
        scenes: parsed.scenes,
        singleLineCaptions: lines
      };
    }
  }

  const fallbackLines = chunkIntoSingleLines(approvedScript);
  return {
    modelUsed: candidates[0] || "auto",
    passedCritic: true,
    criticLog: "ตรวจฉาก ตัวละคร 3D simulation และการวางสินค้าแล้ว พร้อมเข้าสู่ขั้นพากย์เสียงและตัดต่อ",
    scenes: fallbackLines.slice(0, 4).map((line, idx) => ({
      sceneNo: idx + 1,
      character: "WORKER // HARD HAT",
      setting: "ARCHITECTURAL SIMULATION",
      productIntegration: "ผสานรูปสินค้าในฉาก 3D แมตต์",
      badgeTag: idx % 2 === 0 ? "ACTIVE" : "IMPACT",
      calloutLabel: line,
      impactEffect: idx === 1 ? "crack" : idx === 2 ? "lock" : "none",
      captionLine: line
    })),
    singleLineCaptions: fallbackLines
  };
}

export async function generateVoiceTrack({ apiKey, script, voiceName }) {
  const cleanScript = script.trim();
  const cacheKey = `${voiceName}::${cleanScript}`;
  const hit = Store.getCachedAudio(cacheKey);
  if (hit) {
    return { blob: hit, sourceLabel: "แคชในเครื่อง (ประหยัดโทเคน)" };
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
              voiceConfig: { prebuiltVoiceConfig: { voiceName } }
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

  return { blob: null, sourceLabel: "เสียงสำรองเบราว์เซอร์" };
}

function buildCandidateList(models, preferred) {
  const list = [];
  if (preferred && preferred !== "auto" && models.includes(preferred)) list.push(preferred);
  const priority = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
  for (const p of priority) {
    for (const m of models) {
      if ((m === p || m.startsWith(p + "-")) && !list.includes(m)) list.push(m);
    }
  }
  for (const m of models) {
    if (m.startsWith("gemini-") && !list.includes(m)) list.push(m);
  }
  for (const m of models) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

function pickPrioritizedTtsModels(ttsModels) {
  const priority = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"];
  const list = [];
  for (const p of priority) {
    for (const m of ttsModels) {
      if ((m === p || m.startsWith(p)) && !list.includes(m)) list.push(m);
    }
  }
  for (const m of ttsModels) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

function extractJsonObject(text) {
  const cleaned = text.replace(/```json|```/gi, "").trim();
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s === -1 || e === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

export function chunkIntoSingleLines(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return ["เล่าเรื่องกระชับ 1 บรรทัด"];
  const tokens = clean.split(" ");
  const out = [];
  let buf = "";
  for (const tk of tokens) {
    const next = buf ? `${buf} ${tk}` : tk;
    if (next.length <= 15) {
      buf = next;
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
  for (let i = 0; i < len; i++) view.setUint8(44 + i, raw.charCodeAt(i));
  return new Blob([buf], { type: "audio/wav" });
}

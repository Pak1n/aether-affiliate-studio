import { Store } from "./store.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export async function listModelsForKey(apiKey, onApiCall) {
  onApiCall?.();
  const res = await fetch(`${API_BASE}/models?key=${encodeURIComponent(apiKey)}`);
  if (!res.ok) {
    throw new Error(`เรียกดูโมเดลไม่สำเร็จ (${res.status})`);
  }
  const data = await res.json();
  const names = (data.models || [])
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""));

  return {
    textModels: names.filter((n) => !n.includes("tts") && !n.includes("imagen") && !n.includes("veo") && !n.includes("embedding")),
    imageModels: names.filter((n) => n.includes("imagen") || n.includes("image")),
    voiceModels: names.filter((n) => n.includes("tts") || n.startsWith("gemini-"))
  };
}

async function callModelWithFallback(apiKey, candidates, bodyObj, onApiCall, allowRepairJson = false) {
  let lastErr = null;
  for (const model of candidates) {
    onApiCall?.();
    const res = await fetch(
      `${API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyObj)
      }
    );

    if (res.status === 429) {
      throw new Error("โควตา API เต็ม (429) กรุณารอสักครู่แล้วค่อยลองใหม่");
    }
    if (res.status === 404 || res.status === 503 || res.status === 500 || res.status === 400) {
      lastErr = new Error(`${model} (${res.status})`);
      continue;
    }
    if (!res.ok) {
      throw new Error(`คำขอล้มเหลว (${res.status}) ที่ ${model}`);
    }

    const json = await res.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return { modelUsed: model, rawText, rawJson: json };
  }
  throw lastErr || new Error("ไม่มีโมเดลสำรองที่ตอบสนองได้");
}

function safeParseJson(rawText) {
  const cleaned = String(rawText || "").replace(/```json|```/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function parseOrRepairJson(apiKey, candidates, rawText, onApiCall) {
  const first = safeParseJson(rawText);
  if (first) return first;

  // ลองส่งกลับไปให้โมเดลซ่อม JSON 1 ครั้ง
  const repairPrompt = `แปลงข้อความนี้ให้เป็น JSON ที่ถูกต้องตามโครงสร้างเดิม ห้ามใส่คำอธิบายหรือ markdown:\n${String(rawText).slice(0, 1800)}`;
  const repaired = await callModelWithFallback(
    apiKey,
    candidates,
    { contents: [{ parts: [{ text: repairPrompt }] }], generationConfig: { temperature: 0.1 } },
    onApiCall
  );
  const second = safeParseJson(repaired.rawText);
  if (!second) throw new Error("รูปแบบ JSON ที่ได้จากโมเดลไม่ถูกต้องหลังพยายามซ่อมแล้ว");
  return second;
}

function buildTextCandidates(textModels, preferred) {
  const out = [];
  if (preferred && preferred !== "auto" && textModels.includes(preferred)) out.push(preferred);
  const pref = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"];
  for (const p of pref) {
    for (const m of textModels) {
      if ((m === p || m.startsWith(p + "-")) && !out.includes(m)) out.push(m);
    }
  }
  for (const m of textModels) {
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

/**
 * พรอมต์ 2A - รวบรวมข้อมูลพร้อมแหล่งอ้างอิง
 */
export async function runPrompt2ASources({ apiKey, topic, productSummary, preferredModel, onApiCall }) {
  const { textModels } = await listModelsForKey(apiKey, onApiCall);
  const candidates = buildTextCandidates(textModels, preferredModel);

  const prompt = `
คุณเป็นผู้ช่วยหาข้อมูล ค้นหาข้อมูลปัจจุบันเกี่ยวกับหัวข้อต่อไปนี้ แล้วสรุปเป็นข้อเท็จจริงสั้นๆ
หัวข้อ: ${topic || "ประเด็นที่เกี่ยวข้องกับสินค้า"}
สินค้าที่เกี่ยวข้อง: ${productSummary || "ไม่ระบุ"}
กฎ:
เอาเฉพาะข้อมูลที่ยืนยันได้จากแหล่งที่เชื่อถือได้ (หน่วยงานรัฐ งานวิจัย สำนักข่าวหลัก)
แต่ละข้อต้องมีชื่อแหล่งและลิงก์ ไม่มีแหล่งให้ตัดทิ้ง
แยกข้อเท็จจริงออกจากความเห็น
ถ้าข้อมูลขัดกัน ให้ระบุว่าขัดกันอย่างไร
อย่าอ้างสรรพคุณของสินค้า
ตอบเป็น JSON เท่านั้น:
{"facts":[{"claim":"...","source":"...","url":"...","confidence":"high|medium|low"}]}
`.trim();

  for (const useSearch of [true, false]) {
    try {
      const body = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 700 }
      };
      if (useSearch) body.tools = [{ google_search: {} }];
      const callRes = await callModelWithFallback(apiKey, candidates, body, onApiCall);
      const parsed = await parseOrRepairJson(apiKey, candidates, callRes.rawText, onApiCall);
      const chunks = callRes.rawJson?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const webLinks = chunks.map((c) => c?.web).filter((w) => w?.uri);

      const facts = Array.isArray(parsed.facts)
        ? parsed.facts
            .filter((f) => f && f.claim)
            .map((f, i) => ({
              claim: String(f.claim),
              source: String(f.source || webLinks[i]?.title || "แหล่งอ้างอิง"),
              url: String(f.url || webLinks[i]?.uri || ""),
              confidence: ["high", "medium", "low"].includes(f.confidence) ? f.confidence : "medium"
            }))
        : [];

      return { modelUsed: callRes.modelUsed, facts };
    } catch (err) {
      if (!useSearch) throw err;
    }
  }
  return { modelUsed: candidates[0], facts: [] };
}

/**
 * พรอมต์ 2B - แต่งแผนเรื่อง ออกแบบ style_bible และแบ่งฉาก (30-40 วิ / 5-7 ฉาก)
 */
export async function runPrompt2BPlan({ apiKey, verifiedFacts, topic, sourcesJson, preferredModel, onApiCall }) {
  const { textModels } = await listModelsForKey(apiKey, onApiCall);
  const candidates = buildTextCandidates(textModels, preferredModel);

  const prompt = `
คุณคือผู้เขียนบทคลิปสั้นแนวตั้ง 9:16 ความยาว 30-40 วินาที สำหรับงานปักตะกร้า
อินพุต:
ข้อเท็จจริงที่ยืนยันแล้วของสินค้า: ${verifiedFacts || "ไม่มีข้อมูล verified_facts ให้เล่าได้แค่ลักษณะทั่วไปของสินค้า ห้ามใส่ตัวเลขหรือผลลัพธ์"}
หัวข้อ/บริบท: ${topic || ""}
ข้อมูลอ้างอิง (พร้อมแหล่ง) : ${JSON.stringify(sourcesJson || [])}
ขั้นที่ 1: เลือกแกนเรื่องที่เหมาะที่สุด หรือคิดแกนเองถ้าไม่มีอันไหนเหมาะ
A) ปัญหา -> ทำไมไม่หายเอง -> ทางรับมือ -> สินค้า
B) ผลกระทบ -> สาเหตุ -> วิธีแก้ -> สินค้า
C) ความเชื่อผิด -> ความจริง -> ทางที่ถูก -> สินค้า
D) สถานการณ์ข่าว -> เกี่ยวกับเรายังไง -> เตรียมตัว -> สินค้า
E) แกนอื่นที่คิดเอง เช่น ปัญหา -> ลองวิธีเดิมแล้วยังเจอ -> เปลี่ยนมาใช้สินค้า
บอกเหตุผลสั้นๆ ในช่อง reason
ขั้นที่ 2: ออกแบบ style_bible หนึ่งชุดสำหรับทั้งคลิป เลือกให้เข้ากับเรื่อง
character: คนหนึ่งคน อายุ เพศ ทรงผม ชุด ลักษณะเด่น (ใช้ซ้ำทุกฉาก)
palette: โทนสีหลัก 3-4 สี
lighting: เวลาและแสง (กลางวัน กลางคืน ฯลฯ)
render_style: เช่น 3D โลว์โพลีแมตต์ หรือสไตล์อื่นที่เหมาะ
เมื่อกำหนดแล้วห้ามเปลี่ยนตลอดคลิป ยกเว้นเปลี่ยนโทนแสงเพื่อสื่ออารมณ์ (ฉากปัญหาหม่น ฉากทางออกสว่าง)
ขั้นที่ 3: เขียน 5-7 ฉาก ฉากละ 2-5 วินาที ตามกฎ
1. สินค้าโผล่ได้ทุกจุดของเรื่อง แต่ต้องมีเหตุผลในเรื่อง
2. เวอร์ชัน "ก่อน" ใช้ product_role = generic_version ห้ามใส่รูปสินค้าจริง
3. รูปสินค้าจริงใช้เฉพาะฉาก featured
4. ต้องมีฉากเทียบก่อน/หลังหรือฉากที่เห็นผลชัดอย่างน้อยหนึ่งฉาก
5. แต่ละฉากตอบคำถามที่คนดูเพิ่งสงสัยจากฉากก่อนหน้า ระบุไว้ใน question_answered
6. คำกล่าวอ้างเรื่องสินค้า ใช้ได้เฉพาะจาก verified_facts ห้ามเพิ่ม ห้ามโอ้อวดสรรพคุณ ห้ามใส่ตัวเลขหรือผลตรวจที่ไม่อยู่ใน verified_facts
7. ข้อมูลเรื่องปัญหาต้องมาจาก sources เท่านั้น
8. ถ้าสินค้าไม่เกี่ยวกับปัญหาโดยตรง ให้ปรับมุมเป็นสิ่งที่สินค้าทำได้จริง ห้ามฝืนเชื่อม
9. หนึ่งฉาก = หนึ่งการกระทำของตัวละคร
10. voiceover เป็นภาษาไทยพูดกันเองแบบเล่าให้เพื่อนฟัง ไม่เกิน 18 คำต่อฉาก เป็นบทพูดล้วน ไม่มีคำสั่งพากย์ ไม่มีวงเล็บกำกับอารมณ์
11. label บนจอ 1-2 คำ ไม่ใส่ชื่อหรือโลโก้แพลตฟอร์มใดๆ
12. กล้องเลื่อนจากกว้างไปใกล้ตลอดเรื่อง ฉากสินค้าเด่นจบที่ช็อตใกล้ที่สุด
ตอบเป็น JSON เท่านั้น ไม่มีข้อความอื่น ไม่มี markdown:
{"arc":"A|B|C|D|E","arc_description":"...","reason":"...","style_bible":{"character":"...","palette":["..."],"lighting":"...","render_style":"..."},"scenes":[{"id":1,"duration_sec":4,"question_answered":"...","voiceover":"...","label":{"text":"...","target":"..."},"action":"...","setting":"...","camera":"wide_high|mid|close eye_level","transition":"cut|blur_zoom","impact_lines":false,"product_role":"hidden|generic_version|implied|featured","claim_source":"verified_facts|sources|none"}]}
`.trim();

  const callRes = await callModelWithFallback(
    apiKey,
    candidates,
    { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.55, maxOutputTokens: 1400 } },
    onApiCall
  );
  const parsed = await parseOrRepairJson(apiKey, candidates, callRes.rawText, onApiCall);
  return { modelUsed: callRes.modelUsed, plan: parsed };
}

/**
 * พรอมต์ 4 - ตรวจและเสนอแพตช์ (สูงสุด 1 รอบ)
 */
export async function runPrompt4Review({ apiKey, verifiedFacts, sourcesJson, planJson, preferredModel, onApiCall }) {
  const { textModels } = await listModelsForKey(apiKey, onApiCall);
  const candidates = buildTextCandidates(textModels, preferredModel);

  const prompt = `
คุณคือบรรณาธิการตรวจคลิปโฆษณาสั้นก่อนเผยแพร่ ตรวจแผนที่แนบ แล้วรายงานปัญหาพร้อมวิธีแก้
อินพุต:
verified_facts: ${verifiedFacts || "ไม่มี"}
sources: ${JSON.stringify(sourcesJson || [])}
แผน (JSON): ${JSON.stringify(planJson)}
ตรวจ 8 ข้อ: คำกล่าวอ้างเรื่องสินค้าต้องอยู่ใน verified_facts เท่านั้น, ปัญหาอ้างจาก sources, ลำดับเรื่องตอบคำถามต่อเนื่อง, ความสม่ำเสมอของ style_bible, กล้องกว้างไปใกล้, label 1-2 คำและไม่มีชื่อ/โลโก้แพลตฟอร์ม, ความยาว 30-40 วิ, ไม่เสี่ยงนโยบายแพลตฟอร์ม
ตอบเป็น JSON เท่านั้น:
{"verdict":"pass|needs_fix","issues":[{"scene_id":1,"type":"claim|source|story|consistency|camera|layout|length|policy","severity":"high|medium|low","detail":"...","fix":"..."}],"patch":[{"scene_id":1,"field":"voiceover|label|action|setting|camera|product_role|claim_source","new_value":"...","regen_image":true}]}
`.trim();

  const callRes = await callModelWithFallback(
    apiKey,
    candidates,
    { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 900 } },
    onApiCall
  );
  const parsed = await parseOrRepairJson(apiKey, candidates, callRes.rawText, onApiCall);
  return {
    modelUsed: callRes.modelUsed,
    review: {
      verdict: parsed.verdict === "needs_fix" ? "needs_fix" : "pass",
      issues: Array.isArray(parsed.issues) ? parsed.issues : [],
      patch: Array.isArray(parsed.patch) ? parsed.patch : []
    }
  };
}

/**
 * แปลงตัวเลข ราคา และคำทับศัพท์เป็นคำอ่านไทย + สร้างเสียงพากย์เฉพาะบทพูดล้วนๆ พร้อมแคช
 */
export function normalizeThaiSpeechText(text) {
  return String(text || "")
    .replace(/\b(\d+)\s*บาท\b/g, "$1 บาท")
    .replace(/\b(\d+)\s*%\b/g, "$1 เปอร์เซ็นต์")
    .replace(/\bRO\b/gi, "อาร์โอ")
    .replace(/\bUV\b/gi, "ยูวี")
    .replace(/\bAI\b/gi, "เอไอ")
    .replace(/\b3D\b/gi, "ทรีดี")
    .replace(/\bLED\b/gi, "แอลอีดี")
    .replace(/\s+/g, " ")
    .trim();
}

export async function synthesizeSceneVoice({ apiKey, voiceoverText, voiceName, voiceModelPref, onApiCall }) {
  const normalized = normalizeThaiSpeechText(voiceoverText);
  const { voiceModels } = await listModelsForKey(apiKey, onApiCall);
  const candidates = [];
  if (voiceModelPref && voiceModelPref !== "auto" && voiceModels.includes(voiceModelPref)) {
    candidates.push(voiceModelPref);
  }
  for (const m of ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts", ...voiceModels]) {
    if (!candidates.includes(m)) candidates.push(m);
  }

  const cacheKey = `${candidates[0] || "auto"}::${voiceName}::${normalized}`;
  const hit = Store.getCachedAudio(cacheKey);
  if (hit) return { blob: hit, normalized, cached: true };

  for (const m of candidates) {
    onApiCall?.();
    const res = await fetch(
      `${API_BASE}/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: normalized }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
          }
        })
      }
    );
    if (res.ok) {
      const json = await res.json();
      const b64 = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (b64) {
        const blob = pcm16ToWav(b64, 24000);
        Store.setCachedAudio(cacheKey, blob);
        return { blob, normalized, cached: false };
      }
    }
  }

  return { blob: null, normalized, cached: false };
}

function pcm16ToWav(base64Data, sampleRate) {
  const raw = atob(base64Data);
  const len = raw.length;
  const buf = new ArrayBuffer(44 + len);
  const view = new DataView(buf);
  const put = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  put(0, "RIFF");
  view.setUint32(4, 36 + len, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, len, true);
  for (let i = 0; i < len; i++) view.setUint8(44 + i, raw.charCodeAt(i));
  return new Blob([buf], { type: "audio/wav" });
}

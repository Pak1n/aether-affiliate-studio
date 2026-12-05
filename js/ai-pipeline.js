/**
 * Single-Pass Pipeline:
 * ดึงรายละเอียดเบื้องต้นจากลิงก์ (ถ้ามี) + แต่งสคริปต์ปักตะกร้า + วิจารณ์และแก้เองในคำขอเดียว
 * เพื่อประหยัดโควตาโทเคนและแบ่งซับไตเติลให้เป็น "บรรทัดเดียวสั้นๆ"
 */
export async function extractLinkHint(rawInput) {
  const trimmed = rawInput.trim();
  const isUrl = /^https?:\/\//i.test(trimmed);
  if (!isUrl) return trimmed;

  try {
    const proxyUrl = `https://r.jina.ai/http://${trimmed.replace(/^https?:\/\//i, "")}`;
    const res = await fetch(proxyUrl, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return trimmed;
    const text = await res.text();
    return `${trimmed}\nรายละเอียดที่ดึงได้: ${text.slice(0, 900)}`;
  } catch {
    return trimmed;
  }
}

export async function generateSelfCorrectedScript({ apiKey, productContext, mode }) {
  if (!apiKey) {
    return fallbackScript(productContext, mode);
  }

  const modeInstruction =
    mode === "problem"
      ? "เน้นแนวแก้ปัญหา/เกาะกระแสที่มีเหตุผลรองรับ เชื่อมโยงปัญหาจริงเข้ากับวิธีที่สินค้าแก้ได้"
      : mode === "impulse"
      ? "เน้นแนวของใช้ซ้ำ/จิปาถะ ไม่ต้องเกริ่นซับซ้อน เน้นความคุ้ม ความสะดวก หรือความน่าใช้ แล้วชวนกดตะกร้า"
      : "วิเคราะห์เองว่าสินค้านี้เหมาะกับแนวแก้ปัญหา/กระแส หรือแนวของใช้ซ้ำ/จิปาถะ แล้วเลือกแนวที่ดีที่สุด";

  const prompt = `
คุณคือระบบสร้างสคริปต์คลิปปักตะกร้าแบบจบในรอบเดียว
ข้อมูลสินค้า: ${productContext}
กติกาโหมด: ${modeInstruction}

ขั้นตอนภายใน (ทำครบก่อนตอบ):
1. คิดสคริปต์ภาษาไทยความยาวกระชับประมาณ 10-15 วินาที (ไม่เกิน 45 คำ)
2. วิจารณ์จุดอ่อนของร่างแรก (ความเวิ่นเว้อ ความไม่สมเหตุสมผล หรือคำเสี่ยงปิดกั้นการขายของแพลตฟอร์ม) แล้วแก้ให้สมบูรณ์เอง
3. แบ่งบทพูดออกเป็นวลีสั้นๆ สำหรับซับไตเติล "1 บรรทัดต่อท่อน" (ยาวไม่เกิน 16 ตัวอักษรไทยต่อวลี เพื่อไม่ให้ล้นเป็น 2 บรรทัด)
4. ห้ามใส่ชื่อแพลตฟอร์ม เช่น TikTok, Shopee, YouTube, Facebook ในบทพูด

ตอบกลับเป็น JSON เท่านั้น ตามโครงสร้างนี้:
{
  "selectedMode": "problem หรือ impulse",
  "critiqueSummary": "สรุปสั้นๆ ว่าแก้จุดบกพร่องอะไรไปบ้าง",
  "fullScript": "บทพูดเต็มที่แก้แล้ว",
  "singleLineCaptions": ["วลีที่ 1", "วลีที่ 2", "วลีที่ 3"]
}
`.trim();

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: 450,
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Gemini API Error (${response.status})`);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const parsed = JSON.parse(rawText);

  const captions = Array.isArray(parsed.singleLineCaptions) && parsed.singleLineCaptions.length > 0
    ? parsed.singleLineCaptions.map((c) => fitSingleLine(String(c)))
    : splitToSingleLines(parsed.fullScript || "");

  return {
    selectedMode: parsed.selectedMode || mode,
    critiqueSummary: parsed.critiqueSummary || "ตรวจและปรับแก้สคริปต์ให้กระชับแล้ว",
    fullScript: (parsed.fullScript || "").trim(),
    singleLineCaptions: captions
  };
}

export function splitToSingleLines(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return ["สินค้าดีน่าใช้ กดดูที่ตะกร้าได้เลย"];
  const words = clean.split(" ");
  const lines = [];
  let current = "";

  for (const w of words) {
    const next = current ? `${current} ${w}` : w;
    if (next.length <= 16) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = w.slice(0, 16);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function fitSingleLine(line) {
  const compact = line.replace(/\s+/g, " ").trim();
  return compact.length > 18 ? `${compact.slice(0, 17)}…` : compact;
}

function fallbackScript(productContext, mode) {
  const label = productContext.slice(0, 20) || "ไอเทมนี้";
  const fullScript =
    mode === "problem"
      ? `ปัญหาเดิมแก้ไม่จบ ลองดู ${label} ตัวนี้จบไว คุ้มจริง กดตะกร้าเลย`
      : `ของดีต้องมีติดบ้าน ${label} ใช้ง่าย คุ้มค่า กดตะกร้าตุนไว้เลย`;
  return {
    selectedMode: mode === "auto" ? "impulse" : mode,
    critiqueSummary: "โหมดออฟไลน์/ยังไม่ใส่ API Key — จัดสคริปต์กระชับและซับ 1 บรรทัดให้แล้ว",
    fullScript,
    singleLineCaptions: splitToSingleLines(fullScript)
  };
}

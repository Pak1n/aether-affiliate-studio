import { getCachedAudio, setCachedAudio } from "./config-storage.js";

/**
 * สร้างเสียงพากย์จาก Google AI Studio (Gemini Native Audio) + แคชเสียงในเครื่อง
 * เพื่อลดการใช้โทเคนและไม่ต้องยิงซ้ำเมื่อสคริปต์และเสียงเหมือนเดิม
 */
export async function synthesizeThaiVoice({ apiKey, scriptText, voiceName }) {
  const cacheKey = `${voiceName}::${scriptText.trim()}`;
  const cached = getCachedAudio(cacheKey);
  if (cached) {
    return { blob: cached, fromCache: true };
  }

  if (!apiKey) {
    throw new Error("ยังไม่ได้ตั้งค่า Google AI Studio API Key สำหรับเสียงพากย์");
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: `อ่านข้อความภาษาไทยต่อไปนี้ด้วยน้ำเสียงธรรมชาติ ชัดเจน กระชับ แบบคนรีวิวสินค้า ห้ามพูดคำอื่นนอกจากข้อความนี้:\n${scriptText}`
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

  if (!response.ok) {
    throw new Error(`TTS API Error (${response.status})`);
  }

  const data = await response.json();
  const inlineData = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inlineData?.data) {
    throw new Error("ไม่ได้รับข้อมูลเสียงจาก AI Studio");
  }

  const wavBlob = pcmBase64ToWavBlob(inlineData.data, 24000, 1, 16);
  setCachedAudio(cacheKey, wavBlob);
  return { blob: wavBlob, fromCache: false };
}

function pcmBase64ToWavBlob(base64Pcm, sampleRate, numChannels, bitsPerSample) {
  const binaryString = atob(base64Pcm);
  const pcmLength = binaryString.length;
  const buffer = new ArrayBuffer(44 + pcmLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcmLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * numChannels * bitsPerSample) / 8, true);
  view.setUint16(32, (numChannels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcmLength, true);

  for (let i = 0; i < pcmLength; i++) {
    view.setUint8(44 + i, binaryString.charCodeAt(i));
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

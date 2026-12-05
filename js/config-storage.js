const KEYS = {
  THEME: "aether_theme_v1",
  API_KEY: "aether_gemini_key_v1",
  VOICE: "aether_voice_v1",
  AUDIO_CACHE: "aether_audio_cache_v1"
};

const memoryAudioCache = new Map();

export function getTheme() {
  return localStorage.getItem(KEYS.THEME) || "light";
}

export function setTheme(theme) {
  localStorage.setItem(KEYS.THEME, theme);
  document.documentElement.setAttribute("data-theme", theme);
}

export function getApiKey() {
  return localStorage.getItem(KEYS.API_KEY) || "";
}

export function setApiKey(key) {
  localStorage.setItem(KEYS.API_KEY, key.trim());
}

export function getVoice() {
  return localStorage.getItem(KEYS.VOICE) || "Aoede";
}

export function setVoice(voice) {
  localStorage.setItem(KEYS.VOICE, voice);
}

export function getCachedAudio(cacheKey) {
  return memoryAudioCache.get(cacheKey) || null;
}

export function setCachedAudio(cacheKey, blob) {
  memoryAudioCache.set(cacheKey, blob);
}

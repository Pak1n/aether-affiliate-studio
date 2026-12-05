const STORAGE_KEYS = {
  THEME: "aether_v3_theme",
  API_KEY: "aether_v3_api_key",
  VOICE: "aether_v3_voice",
  TEXT_MODEL: "aether_v3_text_model"
};

const audioMemoryCache = new Map();

export const Store = {
  getTheme() {
    return localStorage.getItem(STORAGE_KEYS.THEME) || "light";
  },
  setTheme(theme) {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
    document.documentElement.setAttribute("data-theme", theme);
  },
  getApiKey() {
    return localStorage.getItem(STORAGE_KEYS.API_KEY) || "";
  },
  setApiKey(key) {
    localStorage.setItem(STORAGE_KEYS.API_KEY, key.trim());
  },
  getVoice() {
    return localStorage.getItem(STORAGE_KEYS.VOICE) || "Aoede";
  },
  setVoice(voice) {
    localStorage.setItem(STORAGE_KEYS.VOICE, voice);
  },
  getTextModel() {
    return localStorage.getItem(STORAGE_KEYS.TEXT_MODEL) || "auto";
  },
  setTextModel(model) {
    localStorage.setItem(STORAGE_KEYS.TEXT_MODEL, model);
  },
  getCachedAudio(key) {
    return audioMemoryCache.get(key) || null;
  },
  setCachedAudio(key, blob) {
    audioMemoryCache.set(key, blob);
  }
};

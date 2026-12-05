const KEYS = {
  THEME: "aether_spec_theme",
  API_KEY: "aether_spec_api_key",
  TEXT_MODEL: "aether_spec_text_model",
  IMAGE_MODEL: "aether_spec_image_model",
  VOICE_MODEL: "aether_spec_voice_model",
  VOICE: "aether_spec_voice",
  QUOTA_WARN: "aether_spec_quota_warn",
  PROJECT: "aether_spec_project_v1"
};

const audioCache = new Map();

export const Store = {
  getTheme() { return localStorage.getItem(KEYS.THEME) || "light"; },
  setTheme(v) {
    localStorage.setItem(KEYS.THEME, v);
    document.documentElement.setAttribute("data-theme", v);
  },
  getApiKey() { return localStorage.getItem(KEYS.API_KEY) || ""; },
  setApiKey(v) { localStorage.setItem(KEYS.API_KEY, v.trim()); },
  clearApiKey() { localStorage.removeItem(KEYS.API_KEY); },
  getTextModel() { return localStorage.getItem(KEYS.TEXT_MODEL) || "auto"; },
  setTextModel(v) { localStorage.setItem(KEYS.TEXT_MODEL, v); },
  getImageModel() { return localStorage.getItem(KEYS.IMAGE_MODEL) || "none"; },
  setImageModel(v) { localStorage.setItem(KEYS.IMAGE_MODEL, v); },
  getVoiceModel() { return localStorage.getItem(KEYS.VOICE_MODEL) || "auto"; },
  setVoiceModel(v) { localStorage.setItem(KEYS.VOICE_MODEL, v); },
  getVoice() { return localStorage.getItem(KEYS.VOICE) || "Aoede"; },
  setVoice(v) { localStorage.setItem(KEYS.VOICE, v); },
  getQuotaWarn() { return Number(localStorage.getItem(KEYS.QUOTA_WARN) || 20); },
  setQuotaWarn(n) { localStorage.setItem(KEYS.QUOTA_WARN, String(Math.max(1, Number(n) || 20))); },

  getCachedAudio(hashKey) { return audioCache.get(hashKey) || null; },
  setCachedAudio(hashKey, blob) { audioCache.set(hashKey, blob); },

  saveProject(project) {
    try {
      const slim = {
        ...project,
        inputs: { ...project.inputs, product_image: "" },
        images: {}
      };
      localStorage.setItem(KEYS.PROJECT, JSON.stringify(slim));
    } catch {}
  },
  loadProject() {
    try {
      const raw = localStorage.getItem(KEYS.PROJECT);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }
};

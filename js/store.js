// store.js : tout ce qui est enregistré sur l'appareil (réglages, clé, historique).
// On utilise localStorage, le petit espace de stockage que le navigateur réserve à un site.
//
// Attention : Palier, Matin clair et English Coach sont servies par la même adresse
// (chmouteau-hash.github.io) et partagent donc ce stockage. Chaque donnée porte le
// préfixe « english-coach: » pour ne jamais se mélanger avec celles des autres applications.

const PREFIX = 'english-coach:';
const MAX_SESSIONS = 200;

export const DEFAULT_SETTINGS = {
  onboarded: false,
  level: 'A2',
  topic: 'libre',
  correctionMode: 'immediate', // 'immediate' ou 'bilan'
  model: '',                   // vide = modèle par défaut défini dans ai.js
  voiceURI: '',
  voiceName: '',
  rate: 0.9,
  recoLang: 'en-US',
  autoSpeak: true,
  autoSend: true,
};

function read(name, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(name, value) {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
    return true;
  } catch {
    return false; // stockage plein ou désactivé
  }
}

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...read('settings', {}) };
}
export function saveSettings(settings) {
  return write('settings', settings);
}

// La clé API est rangée à part : elle n'entre jamais dans l'export ni dans l'historique.
export function getKey() {
  return read('key', '');
}
export function setKey(key) {
  return write('key', key);
}
export function clearKey() {
  localStorage.removeItem(PREFIX + 'key');
}

export function loadModels() {
  return read('models', []);
}
export function saveModels(models) {
  write('models', models);
}

export function loadSessions() {
  return read('sessions', []);
}

// Ajoute la session, ou la remplace si elle existe déjà (même identifiant).
export function upsertSession(session) {
  const all = loadSessions().filter(s => s.id !== session.id);
  all.push(session);
  return write('sessions', all.slice(-MAX_SESSIONS));
}

export function eraseHistory() {
  localStorage.removeItem(PREFIX + 'sessions');
}

export function exportData() {
  const { ...settings } = loadSettings();
  return {
    application: 'English Coach',
    exportedAt: new Date().toISOString(),
    settings,
    sessions: loadSessions(),
  };
}

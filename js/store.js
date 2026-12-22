// store.js : tout ce qui est enregistré sur l'appareil (réglages, clés, historique).
// On utilise localStorage, le petit espace de stockage que le navigateur réserve à un site.
//
// Attention : toutes les applications servies par chmouteau-hash.github.io (Palier,
// Matin clair…) partagent ce stockage. Chaque donnée porte le préfixe « english-coach: »
// pour ne jamais se mélanger avec celles des autres.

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
  azureVoice: '',              // vide = voix du téléphone
  azureRegion: 'francecentral',
  rate: 0.9,
  recoLang: 'en-US',
  pause: 3,                    // secondes de silence avant de considérer la phrase finie (0 = au toucher)
  autoSpeak: true,
  autoSend: true,
  handsFree: true,             // le micro s'ouvre seul après le coach
  rev: 2,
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
const remove = name => { try { localStorage.removeItem(PREFIX + name); } catch { /* stockage désactivé */ } };

export function loadSettings() {
  const saved = read('settings', {});
  // Passage à la 2.1 : on applique une fois les nouveaux réglages du micro.
  if (saved.rev !== DEFAULT_SETTINGS.rev) { delete saved.pause; delete saved.handsFree; delete saved.rev; }
  return { ...DEFAULT_SETTINGS, ...saved };
}
export const saveSettings = settings => write('settings', settings);

// Les clés sont rangées à part : elles n'entrent jamais dans l'export ni dans l'historique.
export const getKey = () => read('key', '');
export const setKey = key => write('key', key);
export const clearKey = () => remove('key');
export const getAzureKey = () => read('azure-key', '');
export const setAzureKey = key => write('azure-key', key);
export const clearAzureKey = () => remove('azure-key');

export const loadModels = () => read('models', []);
export const saveModels = models => write('models', models);

/* ---------- Sessions ---------- */

export const loadSessions = () => read('sessions', []);
export function upsertSession(session) {
  const all = loadSessions().filter(s => s.id !== session.id);
  all.push(session);
  return write('sessions', all.slice(-MAX_SESSIONS));
}

/* ---------- Vocabulaire à revoir ---------- */

export const loadVocab = () => read('vocab', []);
export function addVocab(items) {
  const all = loadVocab();
  for (const item of items) {
    if (!all.some(v => v.word.toLowerCase() === item.word.toLowerCase())) all.push({ ...item, at: Date.now() });
  }
  write('vocab', all.slice(-300));
}
export const removeVocab = word => write('vocab', loadVocab().filter(v => v.word !== word));

/* ---------- Mots difficiles à prononcer ---------- */

export const loadHardWords = () => read('hard-words', {});

// Un mot entre dans la liste sous 60/100 ; il en sort après deux réussites à 80 ou plus.
export function recordPronunciation(words) {
  const all = loadHardWords();
  for (const { word, score, error } of words) {
    const id = String(word || '').toLowerCase();
    if (!/^[a-z][a-z'-]*$/.test(id) || error === 'Omission' || error === 'Insertion' || score == null) continue;
    if (score < 60) all[id] = { count: (all[id]?.count || 0) + 1, last: score, wins: 0, at: Date.now() };
    else if (all[id]) {
      all[id].last = score;
      all[id].wins = score >= 80 ? all[id].wins + 1 : 0;
      if (all[id].wins >= 2) delete all[id];
    }
  }
  write('hard-words', all);
}

/* ---------- Consommation Azure du mois ---------- */

const month = () => new Date().toISOString().slice(0, 7);
export function azureUsage() {
  const usage = read('azure-usage', {});
  return usage.month === month() ? usage : { month: month(), seconds: 0, chars: 0 };
}
export function addAzureUsage({ seconds = 0, chars = 0 }) {
  const usage = azureUsage();
  usage.seconds += seconds;
  usage.chars += chars;
  write('azure-usage', usage);
}

/* ---------- Export et effacement ---------- */

export function eraseHistory() {
  ['sessions', 'vocab', 'hard-words'].forEach(remove);
}
export function exportData() {
  return {
    application: 'English Coach', exportedAt: new Date().toISOString(),
    settings: loadSettings(), sessions: loadSessions(), vocabulary: loadVocab(), hardWords: loadHardWords(),
  };
}

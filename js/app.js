// app.js : le chef d'orchestre. Il relie l'écran, la voix (speech.js),
// l'IA (ai.js) et le stockage local (store.js).

import * as store from './store.js';
import * as speech from './speech.js';
import { askCoach, listModels, DEFAULT_MODEL } from './ai.js';

/* ---------- Libellés ---------- */

const LEVELS = { A1: 'A1 · Débutant', A2: 'A2 · Élémentaire', B1: 'B1 · Intermédiaire', B2: 'B2 · Avancé', C1: 'C1 · Autonome' };
const TOPICS = { libre: 'Libre', voyage: 'Voyage', travail: 'Travail', quotidien: 'Vie quotidienne' };
const CATEGORY_LABELS = {
  tense: 'Temps des verbes', article: 'Articles (a, an, the)', preposition: 'Prépositions',
  word_order: 'Ordre des mots', vocabulary: 'Vocabulaire', agreement: 'Accords',
  pronoun: 'Pronoms', spelling: 'Orthographe', other: 'Autres',
};
const OPENERS = {
  libre: 'Hi! How are you today?',
  voyage: "Hi! Let's talk about travel. Where would you like to go next?",
  travail: "Hi! Let's talk about work. What is your job?",
  quotidien: "Hi! Let's talk about daily life. What did you do today?",
};
const API_ERRORS = {
  'no-key': "Ajoutez d'abord votre clé API dans les réglages.",
  'offline': "Pas de connexion Internet. Le coach a besoin du réseau pour répondre ; votre phrase est conservée.",
  'invalid-key': "La clé API est refusée. Vérifiez-la dans les réglages (elle commence par « sk-ant- »).",
  'forbidden': "Cette clé n'a pas le droit d'utiliser ce service. Vérifiez-la dans la Console Anthropic.",
  'model': "Le modèle d'IA choisi n'est pas disponible. Choisissez-en un autre dans les réglages.",
  'quota': "Trop de demandes en peu de temps. Patientez une minute puis réessayez.",
  'credits': "Vos crédits API sont épuisés pour ce mois. Ils se renouvellent à la prochaine échéance de l'abonnement.",
  'overloaded': "Le service d'IA est momentanément surchargé. Réessayez dans un instant.",
  'unknown': "Le coach n'a pas pu répondre.",
};

const ICON_SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4v-5Z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/* ---------- Petits outils ---------- */

const $ = selector => document.querySelector(selector);

// Crée un élément de page. Le texte passe toujours par textContent : rien de ce que
// renvoie l'IA n'est interprété comme du code.
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (name === 'class') node.className = value;
    else if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter(c => c != null));
  return node;
}

const formatDate = time => new Date(time).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/* ---------- État ---------- */

const state = {
  settings: store.loadSettings(),
  session: null,
  busy: false,       // une réponse de l'IA est en attente
  listener: null,    // écoute du micro en cours
  micBroken: false,  // le micro est inutilisable : on reste au clavier
  playingButton: null,
};

const ui = {
  messages: $('#messages'), input: $('#input-text'), mic: $('#btn-mic'), hint: $('#mic-hint'),
  banner: $('#banner'), bannerText: $('#banner-text'),
};

/* ---------- Bandeau de messages ---------- */

let bannerTimer;
function showBanner(text, kind = 'info') {
  clearTimeout(bannerTimer);
  ui.bannerText.textContent = text;
  ui.banner.className = `banner ${kind}`;
  ui.banner.hidden = false;
  if (kind === 'info') bannerTimer = setTimeout(hideBanner, 6000);
}
function hideBanner() { ui.banner.hidden = true; }

/* ---------- Navigation ---------- */

function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  $('#btn-end').hidden = name !== 'chat';
  if (name === 'suivi') renderSuivi();
  if (name !== 'chat') stopListening();
}

/* ---------- Lecture à voix haute ---------- */

function play(text, button) {
  const wasPlaying = state.playingButton === button && speech.isSpeaking();
  state.playingButton?.classList.remove('playing');
  state.playingButton = null;
  if (wasPlaying) { speech.stopSpeaking(); return; }
  state.playingButton = button;
  button?.classList.add('playing');
  speech.speak(text, state.settings, () => {
    button?.classList.remove('playing');
    if (state.playingButton === button) state.playingButton = null;
  });
}

function speakerButton(text, label) {
  if (!speech.ttsSupported) return null;
  const button = el('button', { type: 'button', class: 'icon-btn', 'aria-label': label });
  button.innerHTML = ICON_SPEAKER; // icône fixe écrite dans ce fichier, jamais du texte de l'IA
  button.addEventListener('click', () => play(text, button));
  return button;
}

/* ---------- Affichage de la conversation ---------- */

function scrollDown() { ui.messages.scrollTop = ui.messages.scrollHeight; }

function addCoachBubble(text) {
  const button = speakerButton(text, 'Réécouter la réponse');
  ui.messages.append(el('div', { class: 'msg coach', lang: 'en' }, el('p', { text }), button));
  scrollDown();
  return button;
}

function correctionCard(correction) {
  const good = correction.isCorrect;
  return el('div', { class: `fix${good ? ' good' : ''}` },
    el('div', { class: 'tag', text: good ? 'Bien dit' : 'Correction' }),
    good ? null : el('div', { class: 'en', lang: 'en' },
      el('span', { text: correction.corrected }),
      speakerButton(correction.corrected, 'Écouter la phrase corrigée')),
    correction.better ? el('p', { class: 'better' }, 'Plus naturel : ', el('em', { lang: 'en', text: correction.better })) : null,
    correction.explanationFr ? el('p', { class: 'why', text: correction.explanationFr }) : null,
  );
}

function addCorrection(correction) {
  if (!correction) return;
  if (state.settings.correctionMode === 'bilan') {
    ui.messages.append(el('div', { class: 'note', text: correction.isCorrect ? 'Phrase correcte' : 'Correction gardée pour le bilan' }));
  } else {
    ui.messages.append(correctionCard(correction));
  }
  scrollDown();
}

function updateChips() {
  $('#chip-level').textContent = state.settings.level;
  $('#chip-topic').textContent = TOPICS[state.settings.topic];
}

/* ---------- Session ---------- */

function startSession({ speakOpener = false } = {}) {
  const opener = OPENERS[state.settings.topic] || OPENERS.libre;
  state.session = {
    id: `s${Date.now()}`, startedAt: Date.now(), endedAt: null,
    level: state.settings.level, topic: state.settings.topic,
    opener, turns: [], usage: { input: 0, output: 0 },
  };
  ui.messages.replaceChildren();
  const button = addCoachBubble(opener);
  if (speakOpener && state.settings.autoSpeak) play(opener, button);
  updateChips();
}

function endSession() {
  stopListening();
  speech.stopSpeaking();
  const session = state.session;
  if (!session.turns.length) {
    showBanner("Rien à résumer pour l'instant : dites une première phrase.");
    return;
  }
  session.endedAt = Date.now();
  store.upsertSession(session);

  const toFix = session.turns.filter(t => t.correction && !t.correction.isCorrect);
  const body = $('#recap-body');
  body.replaceChildren(
    el('p', { text: `${session.turns.length} phrase${session.turns.length > 1 ? 's' : ''}, dont ${session.turns.length - toFix.length} sans rien à corriger.` }),
    toFix.length
      ? toFix.map(turn => el('div', {}, el('p', { class: 'help', lang: 'en', text: `Vous avez dit : ${turn.user}` }), correctionCard(turn.correction)))
      : el('p', { text: 'Aucune correction : bravo.' }),
  );
  $('#recap').showModal();
}

/* ---------- Envoi d'une phrase ---------- */

async function send(rawText, mode) {
  const text = rawText.trim();
  if (!text || state.busy) return;
  const key = store.getKey();
  if (!key) {
    showBanner(API_ERRORS['no-key'], 'error');
    showView('reglages');
    return;
  }
  hideBanner();
  speech.stopSpeaking();
  state.busy = true;
  ui.mic.disabled = true;
  ui.input.value = '';

  const userBubble = el('div', { class: 'msg user', lang: 'en', text });
  const typing = el('div', { class: 'msg coach typing', text: 'Le coach réfléchit…' });
  ui.messages.append(userBubble, typing);
  scrollDown();

  try {
    const session = state.session;
    const result = await askCoach({ key, settings: state.settings, opener: session.opener, turns: session.turns, userText: text });
    typing.remove();
    session.turns.push({ at: Date.now(), mode, user: text, reply: result.reply, correction: result.correction });
    session.usage.input += result.usage.input;
    session.usage.output += result.usage.output;
    if (!store.upsertSession(session)) showBanner("Le stockage du téléphone est plein : exportez puis effacez l'historique dans Suivi.", 'error');

    const button = addCoachBubble(result.reply);
    addCorrection(result.correction);
    if (state.settings.autoSpeak) play(result.reply, button);
  } catch (error) {
    typing.remove();
    userBubble.remove();
    ui.input.value = text; // la phrase n'est pas perdue : il suffit de renvoyer
    const message = API_ERRORS[error.code] || API_ERRORS.unknown;
    showBanner(error.code === 'unknown' && error.message ? `${message} (${error.message})` : message, 'error');
  } finally {
    state.busy = false;
    ui.mic.disabled = false;
  }
}

/* ---------- Micro ---------- */

function setMicIdle(hint) {
  state.listener = null;
  ui.mic.classList.remove('listening');
  ui.mic.setAttribute('aria-label', 'Parler');
  ui.hint.textContent = hint ?? 'Touchez le micro et parlez en anglais';
}

function fallBackToKeyboard(message) {
  state.micBroken = true;
  ui.mic.hidden = true;
  ui.hint.textContent = 'Dictée vocale indisponible : écrivez votre phrase.';
  if (message) showBanner(message, 'error');
  ui.input.focus();
}

function stopListening() {
  state.listener?.stop();
}

function toggleMic() {
  if (state.listener) { stopListening(); return; }
  if (state.busy) return;
  speech.stopSpeaking();
  hideBanner();
  ui.input.value = '';
  ui.mic.classList.add('listening');
  ui.mic.setAttribute('aria-label', "Arrêter l'écoute");
  ui.hint.textContent = "Je vous écoute… touchez à nouveau pour arrêter";

  let fatal = false;
  state.listener = speech.listen({
    lang: state.settings.recoLang,
    onInterim: text => { ui.input.value = text; },
    onError: error => {
      if (error.fatal) { fatal = true; fallBackToKeyboard(error.message); }
      else showBanner(error.message, 'error');
    },
    onDone: text => {
      if (fatal) { state.listener = null; return; }
      setMicIdle();
      if (!text) return;
      ui.input.value = text;
      if (state.settings.autoSend) send(text, 'voice');
      else ui.hint.textContent = 'Vérifiez votre phrase puis envoyez-la';
    },
  });
  if (!state.listener && !state.micBroken) setMicIdle();
}

/* ---------- Écran Suivi ---------- */

function renderSuivi() {
  const sessions = store.loadSessions();
  const turns = sessions.flatMap(s => s.turns);
  const tokens = sessions.reduce((sum, s) => sum + (s.usage?.input || 0) + (s.usage?.output || 0), 0);

  $('#stats').replaceChildren(
    el('div', { class: 'stat' }, el('b', { text: String(sessions.length) }), el('span', { text: 'sessions' })),
    el('div', { class: 'stat' }, el('b', { text: String(turns.length) }), el('span', { text: 'phrases dites' })),
    el('div', { class: 'stat' }, el('b', { text: tokens.toLocaleString('fr-FR') }), el('span', { text: 'tokens consommés' })),
  );

  // Erreurs récurrentes : on compte par type, et on garde les exemples les plus récents.
  const byCategory = {};
  for (const turn of turns) {
    if (!turn.correction || turn.correction.isCorrect) continue;
    const categories = turn.correction.categories?.length ? turn.correction.categories : ['other'];
    for (const category of categories) (byCategory[category] ||= []).push(turn);
  }
  const ranked = Object.entries(byCategory).sort((a, b) => b[1].length - a[1].length);
  $('#errors').replaceChildren(...(ranked.length
    ? ranked.map(([category, list]) => el('details', {},
        el('summary', {}, `${CATEGORY_LABELS[category] || category} `, el('small', { text: `· ${list.length} fois` })),
        list.slice(-3).reverse().map(turn => el('div', { class: 'example' },
          el('div', { class: 'said', lang: 'en', text: turn.user }),
          el('div', { class: 'right', lang: 'en', text: turn.correction.corrected }),
          el('div', { text: turn.correction.explanationFr }))),
      ))
    : [el('p', { class: 'empty', text: "Rien à réviser pour l'instant. Les erreurs apparaîtront ici après vos premières conversations." })]));

  $('#sessions').replaceChildren(...(sessions.length
    ? sessions.slice().reverse().map(session => el('details', {},
        el('summary', {}, `${formatDate(session.startedAt)} `,
          el('small', { text: `· ${TOPICS[session.topic] || session.topic} · ${session.level} · ${session.turns.length} phrase${session.turns.length > 1 ? 's' : ''}` })),
        session.turns.map(turn => el('div', { class: 'example' },
          el('div', { class: 'right', lang: 'en', text: `Vous : ${turn.user}` }),
          el('div', { class: 'help', lang: 'en', text: `Coach : ${turn.reply}` }),
          turn.correction && !turn.correction.isCorrect ? el('div', { text: `→ ${turn.correction.corrected}` }) : null)),
      ))
    : [el('p', { class: 'empty', text: 'Aucune session enregistrée.' })]));
}

function exportData() {
  const blob = new Blob([JSON.stringify(store.exportData(), null, 2)], { type: 'application/json' });
  const link = el('a', { href: URL.createObjectURL(blob), download: `english-coach-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* ---------- Écran Réglages ---------- */

function fillSelect(select, entries, current) {
  select.replaceChildren(...entries.map(([value, label]) => el('option', { value, text: label, selected: value === current })));
}

function updateSetting(name, value) {
  state.settings[name] = value;
  store.saveSettings(state.settings);
  updateChips();
}

function renderModels() {
  const known = store.loadModels();
  const entries = [['', `Par défaut (${DEFAULT_MODEL})`], ...known.map(m => [m.id, m.name])];
  if (state.settings.model && !known.some(m => m.id === state.settings.model)) entries.push([state.settings.model, state.settings.model]);
  fillSelect($('#set-model'), entries, state.settings.model);
}

function renderVoices(voices) {
  const select = $('#set-voice');
  if (!speech.ttsSupported || !voices.length) {
    fillSelect(select, [['', 'Voix par défaut du téléphone']], '');
    $('#voice-help').textContent = "Aucune voix anglaise détectée pour l'instant. Le téléphone utilisera sa voix par défaut ; vous pouvez installer des voix anglaises dans les réglages de synthèse vocale d'Android.";
    return;
  }
  const entries = [['', 'Voix par défaut du téléphone'], ...voices.map((v, i) => [String(i), `${v.name} (${speech.accentLabel(v.lang)})`])];
  const currentIndex = voices.findIndex(v => v.name === state.settings.voiceName && v.voiceURI === state.settings.voiceURI);
  fillSelect(select, entries, currentIndex >= 0 ? String(currentIndex) : '');
  select.onchange = () => {
    const voice = voices[Number(select.value)];
    state.settings.voiceURI = select.value === '' ? '' : voice.voiceURI;
    state.settings.voiceName = select.value === '' ? '' : voice.name;
    store.saveSettings(state.settings);
  };
}

function setKeyStatus(text, kind = '') {
  const status = $('#key-status');
  status.textContent = text;
  status.className = `status ${kind}`;
}

async function saveAndTestKey() {
  const input = $('#set-key');
  const key = input.value.trim() || store.getKey();
  if (!key) { setKeyStatus('Collez votre clé dans le champ ci-dessus.', 'ko'); return; }
  setKeyStatus('Vérification en cours…');
  try {
    const models = await listModels(key);
    store.setKey(key);
    store.saveModels(models);
    input.value = '';
    input.placeholder = 'Clé enregistrée sur ce téléphone';
    renderModels();
    setKeyStatus('Clé valide et enregistrée sur ce téléphone.', 'ok');
  } catch (error) {
    setKeyStatus(API_ERRORS[error.code] || API_ERRORS.unknown, 'ko');
  }
}

function initSettings() {
  const s = state.settings;
  fillSelect($('#set-level'), Object.entries(LEVELS), s.level);
  fillSelect($('#onb-level'), Object.entries(LEVELS), s.level);
  fillSelect($('#set-topic'), Object.entries(TOPICS), s.topic);
  $('#set-correction').value = s.correctionMode;
  $('#set-reco').value = s.recoLang;
  $('#set-rate').value = s.rate;
  $('#rate-value').textContent = `× ${Number(s.rate).toFixed(2)}`;
  $('#set-autospeak').checked = s.autoSpeak;
  $('#set-autosend').checked = s.autoSend;
  renderModels();
  renderVoices([]);
  speech.onVoicesReady(renderVoices);

  if (store.getKey()) {
    $('#set-key').placeholder = 'Clé enregistrée sur ce téléphone';
    setKeyStatus('Une clé est enregistrée.', 'ok');
  }

  $('#set-level').onchange = e => updateSetting('level', e.target.value);
  $('#set-topic').onchange = e => {
    updateSetting('topic', e.target.value);
    if (!state.session.turns.length) startSession(); // la phrase d'ouverture suit le thème
  };
  $('#set-correction').onchange = e => updateSetting('correctionMode', e.target.value);
  $('#set-model').onchange = e => updateSetting('model', e.target.value);
  $('#set-reco').onchange = e => updateSetting('recoLang', e.target.value);
  $('#set-autospeak').onchange = e => updateSetting('autoSpeak', e.target.checked);
  $('#set-autosend').onchange = e => updateSetting('autoSend', e.target.checked);
  $('#set-rate').oninput = e => {
    updateSetting('rate', Number(e.target.value));
    $('#rate-value').textContent = `× ${Number(e.target.value).toFixed(2)}`;
  };
  $('#btn-voice-test').onclick = () => play('Hello! I am your English coach. Nice to meet you.', null);
  $('#btn-key-save').onclick = saveAndTestKey;
  $('#btn-key-show').onclick = e => {
    const input = $('#set-key');
    input.type = input.type === 'password' ? 'text' : 'password';
    e.target.textContent = input.type === 'password' ? 'Voir' : 'Cacher';
  };
  $('#btn-key-clear').onclick = () => {
    if (!confirm('Supprimer la clé API de ce téléphone ?')) return;
    store.clearKey();
    $('#set-key').value = '';
    $('#set-key').placeholder = 'sk-ant-…';
    setKeyStatus('Clé supprimée.');
  };
}

/* ---------- Démarrage ---------- */

function init() {
  initSettings();

  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
  $('#banner-close').onclick = hideBanner;
  $('#btn-end').onclick = endSession;
  $('#btn-export').onclick = exportData;
  $('#btn-erase').onclick = () => {
    if (!confirm("Effacer tout l'historique des sessions ? Cette action est définitive.")) return;
    store.eraseHistory();
    renderSuivi();
  };
  $('#recap').addEventListener('close', () => startSession({ speakOpener: true }));

  ui.mic.onclick = toggleMic;
  $('#form-text').addEventListener('submit', event => {
    event.preventDefault();
    stopListening();
    send(ui.input.value, 'text');
  });

  if (!speech.recoSupported) {
    fallBackToKeyboard();
    showBanner("Ce navigateur ne propose pas la dictée vocale. Utilisez le clavier : sa touche micro fonctionne aussi. Pour la voix, ouvrez l'application avec Chrome.");
  }
  window.addEventListener('offline', () => showBanner("Vous êtes hors connexion : le coach ne pourra pas répondre.", 'error'));
  window.addEventListener('online', hideBanner);

  startSession();

  const onboarding = $('#onboarding');
  if (!state.settings.onboarded) {
    onboarding.addEventListener('close', () => {
      state.settings.level = $('#onb-level').value;
      state.settings.onboarded = true;
      store.saveSettings(state.settings);
      $('#set-level').value = state.settings.level;
      updateChips();
      if (!store.getKey()) {
        showView('reglages');
        showBanner('Dernière étape : collez votre clé API ci-dessous, puis touchez « Enregistrer et tester ».');
      }
    }, { once: true });
    onboarding.showModal();
  }

  // Le « service worker » est un petit programme qui garde l'application en mémoire
  // pour qu'elle s'ouvre même sans réseau et puisse s'installer sur l'écran d'accueil.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();

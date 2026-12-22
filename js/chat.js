// chat.js : l'écran de conversation (libre, leçon, jeu de rôle, test de niveau).

import * as store from './store.js';
import * as speech from './speech.js';
import * as azure from './azure.js';
import { record, recorderSupported } from './recorder.js';
import { askCoach, sessionReport, estimateLevel } from './ai.js';
import { openHelp, initHelp } from './help.js';
import { TOPICS } from './content.js';
import { openTrainer, weakWords, grade } from './pronounce.js';
import { $, el, play, silence, speakerButton, settings, updateSetting, showBanner, hideBanner, errorText, plural } from './ui.js';

const state = {
  session: null,
  busy: false,       // une réponse est en attente
  capture: null,     // écoute en cours : { stop, cancel }
  run: 0,            // change à chaque interruption, pour ignorer les réponses périmées
  micBroken: false,
  lastPrompt: '',    // dernière phrase du coach, utile au bilan et au test
  hint: '',
  pending: null,     // phrase dictée en attente de relecture, avec sa prononciation
  navigate: () => {},
};
const useAzure = () => azure.azureReady() && recorderSupported;
// Pour le test de niveau, on laisse toujours le temps de chercher ses mots.
const pauseTime = () => (settings.pause && state.session?.kind === 'test' ? Math.max(settings.pause, 5) : settings.pause);
const micPossible = () => !state.micBroken && (useAzure() || speech.recoSupported);

export const hasOpenSession = () => Boolean(state.session?.turns.length && !state.session.endedAt);
export const currentTitle = () => state.session?.title;

/* ---------- Affichage ---------- */

const box = () => $('#messages');
const scrollDown = () => { box().scrollTop = box().scrollHeight; };

function addCoachBubble(text, french) {
  const translation = el('p', { class: 'fr', hidden: true, text: french || '' });
  const button = speakerButton(text, 'Réécouter la réponse');
  box().append(el('div', { class: 'msg coach' },
    el('div', { class: 'body' }, el('p', { lang: 'en', text }), translation,
      french ? el('button', { type: 'button', class: 'textlink', text: 'Traduire', onclick: event => {
        translation.hidden = !translation.hidden;
        event.currentTarget.textContent = translation.hidden ? 'Traduire' : 'Masquer';
      } }) : null),
    button));
  scrollDown();
  return button;
}

export function correctionCard(correction) {
  const good = correction.isCorrect;
  return el('div', { class: `fix${good ? ' good' : ''}` },
    el('div', { class: 'tag', text: good ? 'Bien dit' : 'Correction' }),
    good ? null : el('div', { class: 'en' }, el('span', { lang: 'en', text: correction.corrected }), speakerButton(correction.corrected, 'Écouter la phrase corrigée')),
    correction.better ? el('p', { class: 'better' }, 'Plus naturel : ', el('em', { lang: 'en', text: correction.better })) : null,
    correction.explanationFr ? el('p', { class: 'why', text: correction.explanationFr }) : null,
    good ? null : el('div', { class: 'links' },
      el('button', { type: 'button', class: 'textlink', text: 'Répéter cette phrase', onclick: () => practise([correction.corrected]) }),
      el('button', { type: 'button', class: 'textlink', text: "Je n'ai pas compris", onclick: () => help(`Je n'ai pas compris cette correction : « ${correction.corrected} ». Explique-la-moi autrement.`) })));
}

function help(question) { interrupt(); openHelp({ session: state.session, lastPrompt: state.lastPrompt }, question); }
function practise(items) { interrupt(); openTrainer(items); }

function pronunciationCard(pron) {
  const weak = weakWords(pron);
  return el('div', { class: 'pron' },
    el('span', { class: `pill ${grade(pron.score)}`, text: `Prononciation ${pron.score ?? '–'}/100` }),
    weak.length
      ? weak.map((w, i) => el('button', { type: 'button', class: `word ${grade(w.score)}`, lang: 'en', text: w.word, 'aria-label': `Travailler ${w.word}`, onclick: () => practise(weak.map(x => x.word).slice(i).concat(weak.map(x => x.word).slice(0, i))) }))
      : el('span', { class: 'help', text: 'Aucun mot à reprendre' }));
}

/* ---------- Session ---------- */

// `plan` : { kind, id, title, guide, opener, openerFr, focus?, phrases?, goal?, role? }
export function startSession(plan) {
  interrupt();
  state.session = {
    ...plan, planId: plan.id, id: `s${Date.now()}`, startedAt: Date.now(), endedAt: null,
    level: settings.level, turns: [], usage: { input: 0, output: 0 },
  };
  state.pending = null;
  $('#input-text').value = '';
  box().replaceChildren();
  $('#chat-title').textContent = plan.title;
  const brief = plan.kind === 'role' ? `${plan.role} : le coach joue ce rôle. Votre mission : ${plan.goal}`
    : plan.kind === 'lesson' ? `À pratiquer : ${plan.focus}. Essayez d'utiliser : ${plan.phrases.join('  ·  ')}`
    : plan.kind === 'test' ? `${plan.questions} questions. Répondez avec des phrases aussi complètes que possible ; les corrections viendront à la fin.` : '';
  if (brief) box().append(el('div', { class: 'brief', text: brief }));
  state.hint = '';
  state.lastPrompt = plan.opener;
  $('#btn-hint').hidden = plan.kind === 'test';
  refreshMic();
  state.navigate('chat');
  speakReply(plan.opener, addCoachBubble(plan.opener, plan.openerFr));
}
export function startFree() {
  const topic = TOPICS[settings.topic] || TOPICS.libre;
  startSession({ kind: 'free', id: settings.topic, title: `Conversation : ${topic.label}`, guide: topic.guide, opener: topic.opener, openerFr: topic.openerFr });
}

function speakReply(text, button) {
  const next = () => { if (settings.handsFree && $('#view-chat').classList.contains('active') && !document.hidden && !document.querySelector('dialog[open]')) startCapture(); };
  if (settings.autoSpeak) play(text, button, { onEnd: next }); else next();
}

// Coupe tout : écoute, lecture, mains libres. Appelé quand on quitte l'écran.
export function interrupt() {
  state.run++;
  state.capture?.cancel();
  state.capture = null;
  silence();
  if (!state.busy) refreshMic();
}

/* ---------- Envoi d'une phrase ---------- */

async function send(rawText, { mode = 'text', pron = null, seconds = 0 } = {}) {
  const text = rawText.trim();
  if (!text || state.busy) return;
  const key = store.getKey();
  if (!key) { showBanner(errorText({ code: 'no-key' }), 'error'); state.navigate('reglages'); return; }
  hideBanner();
  silence();
  state.busy = true;
  state.pending = null;
  $('#input-text').value = '';
  $('#hint-box').hidden = true;
  refreshMic('Le coach réfléchit…');

  const session = state.session;
  const isTest = session.kind === 'test';
  const quiet = isTest || settings.correctionMode === 'bilan';
  const bubble = el('div', { class: 'msg user', lang: 'en', text });
  const typing = el('div', { class: 'msg coach typing', text: '…' });
  const pronCard = pron && !quiet ? pronunciationCard(pron) : null;
  box().append(...[bubble, pronCard, typing].filter(Boolean));
  scrollDown();

  let answer = null;
  try {
    const result = await askCoach({ key, model: settings.model, session, userText: text });
    session.usage.input += result.usage.input;
    session.usage.output += result.usage.output;
    session.turns.push({
      at: Date.now(), mode, seconds, user: text, coachBefore: state.lastPrompt, reply: result.reply, correction: result.correction,
      pron: pron ? { score: pron.score, accuracy: pron.accuracy, fluency: pron.fluency, weak: weakWords(pron).map(w => w.word) } : null,
    });
    if (!store.upsertSession(session)) showBanner("Le stockage du téléphone est plein : exportez puis effacez l'historique dans Suivi.", 'error');
    if (session !== state.session) return;
    typing.remove();
    if (isTest && session.turns.length >= session.questions) { state.busy = false; endSession(); return; }
    state.hint = result.hint;
    state.lastPrompt = result.reply;
    answer = [result.reply, addCoachBubble(result.reply, result.replyFr)];
    if (result.correction) box().append(quiet ? el('div', { class: 'note', text: isTest ? `Question ${session.turns.length + 1} sur ${session.questions}` : result.correction.isCorrect ? 'Phrase correcte' : 'Correction gardée pour le bilan' }) : correctionCard(result.correction));
    scrollDown();
  } catch (error) {
    if (session !== state.session) return;
    [typing, bubble, pronCard].forEach(node => node?.remove());
    $('#input-text').value = text; // la phrase n'est pas perdue : il suffit de renvoyer
    state.pending = { text, mode, pron, seconds };
    showBanner(`${errorText(error)} Votre phrase est conservée.`, 'error');
  } finally {
    state.busy = false;
    refreshMic();
  }
  if (answer && $('#view-chat').classList.contains('active') && !document.querySelector('dialog[open]')) speakReply(...answer);
}

/* ---------- Micro ---------- */

function refreshMic(hint) {
  const mic = $('#btn-mic');
  mic.hidden = !micPossible();
  mic.disabled = state.busy;
  mic.classList.remove('listening');
  mic.setAttribute('aria-label', 'Parler');
  $('#mic-hint').textContent = hint || (micPossible() ? 'Touchez le micro et parlez en anglais' : 'Dictée vocale indisponible : écrivez votre phrase');
}
function showListening() {
  $('#btn-mic').disabled = false;
  $('#btn-mic').classList.add('listening');
  $('#btn-mic').setAttribute('aria-label', "Terminer ma phrase");
  $('#mic-hint').textContent = 'Prenez votre temps. Touchez le micro quand vous avez fini';
}
function micFailed(message, fatal) {
  if (fatal) state.micBroken = true;
  refreshMic();
  showBanner(message, 'error');
}
function heard(text, extra) {
  refreshMic();
  if (!text) { $('#mic-hint').textContent = "Je n'ai rien entendu. Touchez le micro pour reprendre"; return; }
  $('#input-text').value = text;
  if (settings.autoSend || settings.handsFree) { send(text, extra); return; }
  state.pending = { text, ...extra };
  $('#mic-hint').textContent = 'Vérifiez votre phrase puis envoyez-la';
}

function startCapture() {
  if (state.busy || state.capture || !micPossible()) return;
  silence();
  hideBanner();
  $('#input-text').value = '';
  state.pending = null;
  if (useAzure()) captureWithAzure(); else captureWithPhone();
}

// Azure transcrit et note la prononciation en une seule fois.
async function captureWithAzure() {
  const run = state.run;
  $('#btn-mic').disabled = true;
  $('#mic-hint').textContent = 'Ouverture du micro…';
  try {
    const recording = await record({ pause: pauseTime() });
    if (run !== state.run) { recording.cancel(); return; }
    state.capture = recording;
    showListening();
    const take = await recording.done;
    if (run !== state.run) return;
    state.capture = null;
    if (!take) { heard(''); return; }
    state.busy = true;
    refreshMic('Analyse de votre prononciation…');
    const pron = await azure.assess(take);
    state.busy = false;
    if (run !== state.run) { refreshMic(); return; }
    if (pron) store.recordPronunciation(pron.words);
    heard(pron?.text || '', { mode: 'voice', pron, seconds: take.seconds });
  } catch (error) {
    state.busy = false;
    state.capture = null;
    if (run !== state.run) { refreshMic(); return; }
    micFailed(errorText(error), String(error.code).startsWith('mic-'));
  }
}

function captureWithPhone() {
  const run = state.run;
  let failed = false, firstWord = 0;
  showListening();
  const listener = speech.listen({
    lang: settings.recoLang, pause: pauseTime(),
    onInterim: text => {
      firstWord ||= Date.now();
      if (run !== state.run) return;
      $('#input-text').value = text;
      $('#input-text').scrollLeft = $('#input-text').scrollWidth; // garde visible la fin de la phrase
    },
    onError: error => { failed = true; if (run === state.run) { state.capture = null; micFailed(error.message, error.fatal); } },
    onDone: text => {
      if (run !== state.run || failed) return;
      state.capture = null;
      heard(text, { mode: 'voice', seconds: firstWord ? (Date.now() - firstWord) / 1000 : 0 });
    },
  });
  if (listener) state.capture = { stop: listener.stop, cancel: listener.stop };
  else if (!failed) refreshMic();
}

/* ---------- Bilan ---------- */

const average = list => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);

export function sessionScores(session) {
  const judged = session.turns.filter(t => t.correction);
  const known = field => session.turns.map(t => t.pron?.[field]).filter(v => typeof v === 'number');
  return {
    grammar: judged.length ? Math.round(100 * judged.filter(t => t.correction.isCorrect).length / judged.length) : null,
    pronunciation: average(known('accuracy')),
    fluency: average(known('fluency')),
  };
}
const scoreTile = (value, label, unit = '') => el('div', { class: 'stat' }, el('b', { text: value == null ? '–' : `${value}${unit}` }), el('span', { text: label }));

async function endSession() {
  const session = state.session;
  interrupt();
  if (state.busy) return;
  if (!session.turns.length) { state.navigate('accueil'); return; }
  session.endedAt = Date.now();
  store.upsertSession(session);

  const scores = sessionScores(session);
  const toFix = session.turns.filter(t => t.correction && !t.correction.isCorrect);
  const weak = [...new Set(session.turns.flatMap(t => t.pron?.weak || []))];
  const report = el('div', { class: 'report' }, el('p', { class: 'help', text: 'Le coach rédige votre bilan…' }));
  $('#recap-title').textContent = session.kind === 'test' ? 'Votre niveau' : 'Bilan de la session';
  $('#recap-body').replaceChildren(
    el('div', { class: 'stats' }, scoreTile(scores.grammar, 'phrases correctes', ' %'), scoreTile(scores.pronunciation, 'prononciation'), scoreTile(scores.fluency, 'fluidité')),
    scores.pronunciation == null ? el('p', { class: 'help', text: azure.azureReady() ? "Prononciation non notée : aucune phrase dite au micro." : 'Prononciation et fluidité se mesurent avec Azure (voir Réglages).' }) : null,
    report,
    weak.length ? el('div', {}, el('h3', { text: 'Mots à reprendre' }), el('div', { class: 'words' }, weak.slice(0, 8).map(word => el('span', { class: 'word bad', lang: 'en', text: word }))),
      el('button', { type: 'button', class: 'btn', text: 'Les travailler maintenant', onclick: () => { $('#recap').close(); openTrainer(weak); } })) : null,
    toFix.length ? el('details', {}, el('summary', { text: `Voir ${plural(toFix.length, 'correction')}` }),
      toFix.map(turn => el('div', {}, el('p', { class: 'help' }, 'Vous avez dit : ', el('span', { lang: 'en', text: turn.user })), correctionCard(turn.correction)))) : null);
  // Les éléments « null » sont écartés par el(), mais pas par replaceChildren.
  [...$('#recap-body').childNodes].forEach(node => node.nodeType === Node.TEXT_NODE && node.remove());
  $('#recap').showModal();

  try {
    const args = { key: store.getKey(), model: settings.model, session };
    if (session.kind === 'test') {
      const result = await estimateLevel(args);
      session.result = { level: result.level, reason: result.reason };
      const apply = el('button', { type: 'button', class: 'btn primary', text: `Régler l'application sur ${result.level}`, onclick: () => {
        updateSetting('level', result.level);
        $('#set-level').value = result.level;
        apply.disabled = true;
        apply.textContent = `Niveau réglé sur ${result.level}`;
      } });
      report.replaceChildren(el('p', { class: 'level', text: result.level }), el('p', { text: result.reason }), apply,
        el('p', { class: 'help', text: 'Estimation indicative sur quelques phrases, pas une certification.' }));
    } else {
      const result = await sessionReport(args);
      session.report = { summary: result.summary, takeaways: result.takeaways, vocabulary: result.vocabulary };
      session.usage.input += result.usage.input;
      session.usage.output += result.usage.output;
      store.addVocab(result.vocabulary);
      report.replaceChildren(...[
        el('p', { text: result.summary }),
        result.takeaways.length ? el('div', {}, el('h3', { text: 'À retenir' }), el('ul', {}, result.takeaways.map(text => el('li', { text })))) : null,
        result.vocabulary.length ? el('div', {}, el('h3', { text: 'Vocabulaire ajouté à revoir' }), result.vocabulary.map(v => el('p', { class: 'vocab' }, el('b', { lang: 'en', text: v.word }), ` : ${v.fr}`))) : null,
      ].filter(Boolean));
    }
    store.upsertSession(session);
  } catch (error) {
    report.replaceChildren(el('p', { class: 'help', text: `Bilan rédigé indisponible. ${errorText(error)}` }));
  }
}

/* ---------- Branchements ---------- */

export function initChat(navigate) {
  state.navigate = navigate;
  $('#btn-mic').onclick = () => (state.capture ? state.capture.stop() : startCapture());
  $('#btn-end').onclick = endSession;
  $('#btn-back').onclick = () => navigate('accueil');
  $('#form-text').addEventListener('submit', event => {
    event.preventDefault();
    if (state.busy) return;
    const text = $('#input-text').value.trim();
    const pending = state.pending?.text === text ? state.pending : {}; // corrigée à la main : la note ne vaut plus
    interrupt();
    send(text, pending);
  });
  // On réécoute une phrase micro ouvert : on ferme le micro pour qu'il n'entende pas le coach,
  // puis on le rouvre à la fin de la lecture.
  let resume = false;
  $('#view-chat').addEventListener('click', event => {
    if (event.target.closest('.icon-btn') && state.capture) { resume = settings.handsFree; interrupt(); }
  }, true);
  const reopen = () => {
    if (settings.handsFree && $('#view-chat').classList.contains('active') && !document.querySelector('dialog[open]') && !state.session?.endedAt) startCapture();
  };
  document.addEventListener('lecture-finie', () => { if (resume) { resume = false; reopen(); } });
  $('#trainer').addEventListener('close', () => setTimeout(reopen, 400));
  initHelp(() => setTimeout(reopen, 400));
  $('#btn-help').onclick = () => help();
  // Vous préférez écrire : le micro se ferme pour ne pas effacer votre saisie.
  $('#input-text').addEventListener('focus', () => { if (state.capture) interrupt(); });
  $('#btn-hint').onclick = () => {
    const hint = $('#hint-box');
    if (!hint.hidden) { hint.hidden = true; return; }
    hint.replaceChildren(state.hint ? el('span', { lang: 'en', text: state.hint }) : el('span', { text: 'Répondez avec une phrase simple : une idée arrivera après votre premier message.' }), ...(state.hint ? [speakerButton(state.hint, "Écouter l'idée")] : []));
    hint.hidden = false;
  };
  const hands = $('#btn-hands');
  const paint = () => { hands.setAttribute('aria-pressed', String(settings.handsFree)); hands.textContent = `Mains libres : ${settings.handsFree ? 'oui' : 'non'}`; };
  hands.onclick = () => {
    updateSetting('handsFree', !settings.handsFree);
    paint();
    if (settings.handsFree) { showBanner("Mains libres : le micro s'ouvre tout seul après le coach. Il se met en pause si vous ne dites rien."); startCaptureSoon(); }
  };
  const startCaptureSoon = () => setTimeout(() => settings.handsFree && startCapture(), 300);
  paint();
  $('#recap').addEventListener('close', () => { if (!$('#trainer').open) navigate('accueil'); });
  // Téléphone verrouillé ou autre application au premier plan : on coupe le micro.
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
}

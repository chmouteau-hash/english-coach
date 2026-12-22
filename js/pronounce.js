// pronounce.js : l'atelier de prononciation. On écoute le modèle, on répète, et on voit
// quels mots et quels sons corriger.
//  - Avec une clé Azure : note sur 100, mot par mot et son par son.
//  - Sans clé : contrôle simple, la dictée du téléphone indique les mots qu'elle a reconnus.

import * as store from './store.js';
import * as speech from './speech.js';
import * as azure from './azure.js';
import { record, recorderSupported } from './recorder.js';
import { sound } from './phonemes.js';
import { DRILLS } from './content.js';
import { $, el, play, silence, speakerButton, settings, errorText, plural } from './ui.js';

export const grade = score => (score == null ? 'na' : score >= 80 ? 'good' : score >= 60 ? 'mid' : 'bad');
const ERROR_NOTES = { Omission: 'Mot non prononcé (ou non entendu).', Insertion: "Mot ajouté : il n'est pas dans la phrase." };

export const weakWords = pron => {
  const seen = new Set();
  return (pron?.words || []).filter(w => w.score != null && w.score < 80 && !w.error.match(/Omission|Insertion/))
    .sort((a, b) => a.score - b.score)
    .filter(w => !seen.has(w.word.toLowerCase()) && seen.add(w.word.toLowerCase())).slice(0, 4);
};

/* ---------- Détail d'un mot ---------- */

export function wordDetail(word) {
  if (ERROR_NOTES[word.error]) return el('div', { class: 'word-detail' }, el('b', { lang: 'en', text: word.word }), el('p', { text: ERROR_NOTES[word.error] }));
  const weak = word.phonemes.filter(p => p.score != null && p.score < 80).sort((a, b) => a.score - b.score).slice(0, 2);
  return el('div', { class: 'word-detail' },
    el('div', { class: 'en' }, el('b', { lang: 'en', text: word.word }), el('small', { text: `${Math.round(word.score ?? 0)}/100` }), speakerButton(word.word, `Écouter ${word.word}`)),
    word.phonemes.length ? el('div', { class: 'sounds' }, word.phonemes.map(p => el('span', { class: grade(p.score), text: p.ipa || '·' }))) : null,
    weak.length
      ? weak.map(p => {
          const info = sound(p.ipa);
          return el('p', {},
            el('b', { text: `Son /${p.ipa}/` }), info ? ` (comme dans « ${info.ex} »)` : '',
            p.heard ? ` : on a plutôt entendu /${p.heard}/. ` : '. ',
            info?.tip || 'Réécoutez le modèle lentement et imitez-le.');
        })
      : el('p', { text: 'Bien prononcé.' }),
  );
}

/* ---------- Fenêtre d'entraînement ---------- */

const trainer = { items: [], index: 0, recording: null, listener: null, voiceUrl: null, run: 0 };

export function openTrainer(items, index = 0) {
  silence();
  trainer.items = items;
  trainer.index = index;
  if (!$('#trainer').open) $('#trainer').showModal();
  showItem();
}

function abort() {
  trainer.run++;
  trainer.recording?.cancel();
  trainer.listener?.stop();
  trainer.recording = trainer.listener = null;
  if (trainer.voiceUrl) URL.revokeObjectURL(trainer.voiceUrl);
  trainer.voiceUrl = null;
}

function setMic(mode, hint) {
  const mic = $('#tr-mic');
  mic.classList.toggle('listening', mode === 'on');
  mic.disabled = mode === 'wait';
  mic.setAttribute('aria-label', mode === 'on' ? "Arrêter l'enregistrement" : 'Répéter la phrase');
  $('#tr-hint').textContent = hint;
}

function showItem() {
  abort();
  $('#tr-count').textContent = trainer.items.length > 1 ? `${trainer.index + 1} sur ${trainer.items.length}` : '';
  $('#tr-text').textContent = trainer.items[trainer.index];
  $('#tr-result').replaceChildren();
  $('#tr-prev').disabled = trainer.index === 0;
  $('#tr-next').disabled = trainer.index >= trainer.items.length - 1;
  $('#tr-nav').hidden = trainer.items.length < 2;
  setMic('off', 'Écoutez le modèle, puis touchez le micro et répétez');
}

async function toggleRecording() {
  if (trainer.recording) { trainer.recording.stop(); return; }
  if (trainer.listener) { trainer.listener.stop(); return; }
  silence();
  const run = ++trainer.run;
  $('#tr-result').replaceChildren();
  if (azure.azureReady() && recorderSupported) await recordWithAzure(run);
  else checkWithPhone(run);
}

async function recordWithAzure(run) {
  const text = trainer.items[trainer.index];
  setMic('wait', 'Ouverture du micro…');
  try {
    const recording = await record({ pause: 1.8, maxSeconds: 25 });
    if (run !== trainer.run) { recording.cancel(); return; }
    trainer.recording = recording;
    setMic('on', 'Je vous écoute…');
    const take = await recording.done;
    if (run !== trainer.run) return;
    trainer.recording = null;
    if (!take) { setMic('off', "Je n'ai rien entendu. Réessayez."); return; }
    setMic('wait', 'Analyse de votre prononciation…');
    const result = await azure.assess(take, text);
    if (run !== trainer.run) return;
    if (!result) { setMic('off', "Je n'ai pas reconnu de parole. Réessayez un peu plus fort."); return; }
    store.recordPronunciation(result.words);
    if (trainer.voiceUrl) URL.revokeObjectURL(trainer.voiceUrl);
    trainer.voiceUrl = URL.createObjectURL(take.wav);
    showResult(result, trainer.voiceUrl);
    setMic('off', 'Touchez le micro pour réessayer');
  } catch (error) {
    if (run !== trainer.run) return;
    trainer.recording = null;
    setMic('off', errorText(error));
  }
}

function showResult(result, voiceUrl) {
  const detail = el('div');
  const buttons = result.words.map(word => el('button', {
    type: 'button', lang: 'en', class: `word ${word.error === 'Omission' ? 'missing' : grade(word.score)}`, text: word.word,
    onclick: event => {
      buttons.forEach(b => b.classList.toggle('selected', b === event.currentTarget));
      detail.replaceChildren(wordDetail(word));
    },
  }));
  const own = new Audio(voiceUrl);
  $('#tr-result').replaceChildren(
    el('div', { class: `score ${grade(result.score)}` }, el('b', { text: String(result.score ?? '–') }), el('span', { text: 'sur 100' }),
      el('small', { text: [result.accuracy != null && `Sons ${result.accuracy}`, result.fluency != null && `Fluidité ${result.fluency}`, result.completeness != null && `Mots dits ${result.completeness} %`].filter(Boolean).join(' · ') })),
    el('div', { class: 'words' }, buttons),
    detail,
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn small', text: 'Réécouter ma voix', onclick: () => { silence(); own.currentTime = 0; own.play(); } }),
      el('button', { type: 'button', class: 'btn small', text: 'Comparer au modèle', onclick: () => { own.pause(); play(trainer.items[trainer.index]); } })),
  );
  // On ouvre d'emblée le mot le plus faible : c'est lui qu'il faut travailler.
  const worst = result.words.reduce((low, w, i) => ((w.score ?? 100) < (result.words[low].score ?? 100) ? i : low), 0);
  buttons[worst]?.click();
}

/* ---------- Contrôle simple, sans Azure ---------- */

const plain = text => text.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);

function checkWithPhone(run) {
  const target = trainer.items[trainer.index];
  setMic('on', 'Je vous écoute…');
  let message = '';
  trainer.listener = speech.listen({
    lang: settings.recoLang, pause: 1.8, maxSeconds: 25, onInterim: () => {}, onError: error => { message = error.message; },
    onDone: heard => {
      if (run !== trainer.run) return;
      trainer.listener = null;
      setMic('off', message || (heard ? 'Touchez le micro pour réessayer' : "Je n'ai rien entendu. Réessayez."));
      if (!heard) return;
      const pool = plain(heard);
      const words = plain(target).map(word => {
        const at = pool.indexOf(word);
        if (at >= 0) pool.splice(at, 1);
        return { word, ok: at >= 0 };
      });
      $('#tr-result').replaceChildren(
        el('p', {}, el('b', { text: words.every(w => w.ok) ? 'Tous les mots ont été compris. ' : 'Mots compris par le téléphone : ' }), `${words.filter(w => w.ok).length} sur ${words.length}.`),
        el('div', { class: 'words' }, words.map(w => el('span', { class: `word ${w.ok ? 'good' : 'bad'}`, lang: 'en', text: w.word }))),
        el('p', { class: 'help', lang: 'en', text: `Entendu : ${heard}` }),
        el('p', { class: 'help', text: "Contrôle simple : il dit si vous êtes compris, pas quel son corriger. Pour la note et les conseils son par son, activez Azure dans les réglages." }));
    },
  });
  if (!trainer.listener) setMic('off', message || 'La dictée vocale est indisponible sur ce navigateur.');
}

/* ---------- Écran Prononciation ---------- */

export function renderPronounce(goToSettings) {
  $('#pron-setup').replaceChildren(...(azure.azureReady() ? [] : [el('div', { class: 'card notice' },
    el('b', { text: 'Activez la note de prononciation' }),
    el('p', { text: "Aujourd'hui, le téléphone vérifie seulement s'il vous comprend. Avec une clé Azure gratuite, chaque son est noté et corrigé." }),
    el('button', { type: 'button', class: 'btn primary', text: 'Configurer Azure', onclick: goToSettings }))]));

  const hard = Object.entries(store.loadHardWords()).sort((a, b) => b[1].count - a[1].count || a[1].last - b[1].last).map(([word]) => word);
  $('#pron-hard').replaceChildren(...(hard.length
    ? [el('button', { type: 'button', class: 'btn primary', text: `M'entraîner sur ${plural(hard.length, 'mot')}`, onclick: () => openTrainer(hard) }),
       el('div', { class: 'words' }, hard.slice(0, 20).map((word, i) => el('button', { type: 'button', class: 'word bad', lang: 'en', text: word, onclick: () => openTrainer(hard, i) })))]
    : [el('p', { class: 'empty', text: 'Les mots mal prononcés dans vos conversations et exercices apparaîtront ici. Un mot disparaît après deux réussites.' })]));

  $('#pron-drills').replaceChildren(...DRILLS.map(drill => el('button', { type: 'button', class: 'card link', onclick: () => openTrainer(drill.items) },
    el('b', { text: drill.title }), el('span', { text: drill.why }))));

  const sentences = [...new Set(store.loadSessions().flatMap(s => s.turns).filter(t => t.correction && !t.correction.isCorrect && t.correction.corrected.length < 160).map(t => t.correction.corrected))].slice(-10).reverse();
  $('#pron-mine').replaceChildren(sentences.length
    ? el('button', { type: 'button', class: 'card link', onclick: () => openTrainer(sentences) }, el('b', { text: 'Mes phrases corrigées' }), el('span', { text: `${plural(sentences.length, 'phrase')} de vos conversations, à redire correctement` }))
    : el('p', { class: 'empty', text: 'Vos phrases corrigées en conversation viendront ici.' }));
}

export function initTrainer() {
  $('#tr-mic').onclick = toggleRecording;
  $('#tr-listen').onclick = event => play(trainer.items[trainer.index], event.currentTarget);
  $('#tr-slow').onclick = event => play(trainer.items[trainer.index], event.currentTarget, { slow: true });
  $('#tr-prev').onclick = () => { trainer.index--; silence(); showItem(); };
  $('#tr-next').onclick = () => { trainer.index++; silence(); showItem(); };
  $('#tr-close').onclick = () => $('#trainer').close();
  $('#trainer').addEventListener('close', () => { abort(); silence(); });
}

// suivi.js : l'écran de suivi (chiffres, vocabulaire, erreurs, sessions, export).

import * as store from './store.js';
import { sessionScores } from './chat.js';
import { $, el, speakerButton, formatDate, plural } from './ui.js';

const CATEGORY_LABELS = {
  tense: 'Temps des verbes', article: 'Articles (a, an, the)', preposition: 'Prépositions', word_order: 'Ordre des mots',
  vocabulary: 'Vocabulaire', agreement: 'Accords', pronoun: 'Pronoms', spelling: 'Orthographe', other: 'Autres',
};
const OLD_TOPICS = { libre: 'Libre', voyage: 'Voyage', travail: 'Travail', quotidien: 'Vie quotidienne' };
const empty = text => el('p', { class: 'empty', text });
const stat = (value, label) => el('div', { class: 'stat' }, el('b', { text: String(value) }), el('span', { text: label }));

export function renderSuivi() {
  const sessions = store.loadSessions();
  const turns = sessions.flatMap(s => s.turns);
  const recent = sessions.slice(-10).map(s => sessionScores(s).pronunciation).filter(v => v != null);
  $('#stats').replaceChildren(
    stat(sessions.length, 'sessions'), stat(turns.length, 'phrases dites'),
    stat(recent.length ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length) : '–', 'prononciation récente'));

  const vocab = store.loadVocab();
  $('#vocab').replaceChildren(...(vocab.length ? [el('details', {}, el('summary', { text: plural(vocab.length, 'expression') }),
    vocab.slice().reverse().map(v => el('div', { class: 'example' },
      el('div', { class: 'en' }, el('span', {}, el('b', { lang: 'en', text: v.word }), ` : ${v.fr}`), speakerButton(v.word, `Écouter ${v.word}`)),
      el('div', { class: 'help', lang: 'en', text: v.example }),
      el('button', { type: 'button', class: 'textlink', text: 'Je le connais', onclick: event => { store.removeVocab(v.word); event.currentTarget.closest('.example').remove(); } }))))]
    : [empty('Les expressions utiles de chaque bilan arriveront ici.')]));

  const byCategory = {};
  for (const turn of turns) {
    if (!turn.correction || turn.correction.isCorrect) continue;
    for (const category of turn.correction.categories?.length ? turn.correction.categories : ['other']) (byCategory[category] ||= []).push(turn);
  }
  const ranked = Object.entries(byCategory).sort((a, b) => b[1].length - a[1].length);
  $('#errors').replaceChildren(...(ranked.length
    ? ranked.map(([category, list]) => el('details', {},
        el('summary', {}, `${CATEGORY_LABELS[category] || category} `, el('small', { text: `· ${list.length} fois` })),
        list.slice(-3).reverse().map(turn => el('div', { class: 'example' },
          el('div', { class: 'said', lang: 'en', text: turn.user }),
          el('div', { class: 'right', lang: 'en', text: turn.correction.corrected }),
          el('div', { text: turn.correction.explanationFr })))))
    : [empty('Rien à réviser pour l\'instant.')]));

  $('#sessions').replaceChildren(...(sessions.length
    ? sessions.slice().reverse().map(session => el('details', {},
        el('summary', {}, `${session.title || OLD_TOPICS[session.topic] || 'Conversation'} `,
          el('small', { text: `· ${formatDate(session.startedAt)} · ${plural(session.turns.length, 'phrase')}` })),
        session.result ? el('p', { text: `Niveau estimé : ${session.result.level}. ${session.result.reason}` }) : null,
        session.report?.summary ? el('p', { text: session.report.summary }) : null,
        session.turns.map(turn => el('div', { class: 'example' },
          el('div', { class: 'right' }, 'Vous : ', el('span', { lang: 'en', text: turn.user }), turn.pron?.score != null ? el('small', { text: ` (${turn.pron.score}/100)` }) : null),
          turn.correction && !turn.correction.isCorrect ? el('div', { lang: 'en', text: `→ ${turn.correction.corrected}` }) : null,
          el('div', { class: 'help' }, 'Coach : ', el('span', { lang: 'en', text: turn.reply })))),
        (session.help || []).map(h => el('div', { class: 'example' }, el('b', { text: `Votre question : ${h.question}` }), el('p', { text: h.answer })))))
    : [empty('Aucune session enregistrée.')]));
}

function exportData() {
  const blob = new Blob([JSON.stringify(store.exportData(), null, 2)], { type: 'application/json' });
  const link = el('a', { href: URL.createObjectURL(blob), download: `english-coach-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function initSuivi() {
  $('#btn-export').onclick = exportData;
  $('#btn-erase').onclick = () => {
    if (!confirm("Effacer les sessions, le vocabulaire et les mots difficiles ? Cette action est définitive.")) return;
    store.eraseHistory();
    renderSuivi();
  };
}

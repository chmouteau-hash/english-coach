// help.js : « Question en français ». Une parenthèse pendant la conversation : vous demandez
// en français ce que vous n'avez pas compris, le coach explique, puis la conversation reprend.
// Ces échanges ne sont ni corrigés, ni comptés dans vos scores.

import * as store from './store.js';
import * as speech from './speech.js';
import { askHelp } from './ai.js';
import { $, el, silence, speakerButton, settings, errorText } from './ui.js';

const state = { context: null, busy: false, listener: null, run: 0 };
const QUICK = [
  ['Que veut dire sa phrase ?', 'Que veut dire ta dernière phrase, mot à mot et dans l\'ensemble ?'],
  ['Que puis-je répondre ?', 'Que puis-je répondre à ta dernière phrase ? Donne-moi deux ou trois possibilités simples.'],
  ['Ma dernière erreur', 'Explique-moi plus en détail ma dernière erreur, avec un autre exemple.'],
];

// context : { session, lastPrompt } ; question : à envoyer tout de suite (facultatif)
export function openHelp(context, question = '') {
  silence();
  state.run++;
  state.context = context;
  context.session.help ||= [];
  $('#help-thread').replaceChildren(...context.session.help.flatMap(item => [ask(item.question), answer(item)]));
  $('#help-input').value = '';
  setMic(false);
  if (!$('#help').open) $('#help').showModal();
  scrollDown();
  if (question) send(question);
  else if (settings.handsFree) listen();
}

const ask = text => el('div', { class: 'msg user sans', text });
const answer = item => el('div', { class: 'msg coach sans' }, el('div', { class: 'body' },
  item.answer.split(/\n+/).filter(Boolean).map(text => el('p', { text })),
  item.examples.map(example => el('div', { class: 'help-example' },
    el('div', {}, el('b', { lang: 'en', text: example.en }), example.fr ? el('span', { text: example.fr }) : null),
    speakerButton(example.en, `Écouter : ${example.en}`)))));
const scrollDown = () => { $('#help-thread').scrollTop = $('#help-thread').scrollHeight; };

async function send(raw) {
  const question = raw.trim();
  if (!question || state.busy) return;
  stopListening();
  const { session, lastPrompt } = state.context;
  const waiting = el('div', { class: 'msg coach sans typing', text: 'Le coach réfléchit…' });
  const bubble = ask(question);
  $('#help-thread').append(bubble, waiting);
  $('#help-input').value = '';
  scrollDown();
  state.busy = true;
  setMic(false);
  try {
    const result = await askHelp({ key: store.getKey(), model: settings.model, session, lastPrompt, question });
    const item = { at: Date.now(), question, answer: result.answer, examples: result.examples };
    session.help.push(item);
    session.usage.input += result.usage.input;
    session.usage.output += result.usage.output;
    if (session.turns.length) store.upsertSession(session);
    if (session === state.context.session) {
      const node = answer(item);
      waiting.replaceWith(node);
      node.scrollIntoView({ block: 'nearest' });
    }
  } catch (error) {
    waiting.replaceWith(el('p', { class: 'status ko', text: errorText(error) }));
    bubble.remove();
    $('#help-input').value = question; // la question n'est pas perdue
  } finally {
    state.busy = false;
    setMic(false);
  }
}

function setMic(on, hint) {
  const mic = $('#help-mic');
  mic.hidden = !speech.recoSupported;
  mic.disabled = state.busy;
  mic.classList.toggle('listening', on);
  mic.setAttribute('aria-label', on ? 'Terminer ma question' : 'Poser ma question en français');
  $('#help-hint').textContent = hint || (on ? 'Je vous écoute, en français…' : speech.recoSupported ? 'Touchez le micro et parlez en français' : 'Écrivez votre question');
}
function stopListening() {
  state.run++;
  state.listener?.stop();
  state.listener = null;
}

// La dictée de Google sert ici même si Azure est activé : il n'y a rien à noter.
function listen() {
  if (state.busy || state.listener || !speech.recoSupported) return;
  silence();
  const run = ++state.run;
  let problem = '';
  setMic(true);
  state.listener = speech.listen({
    lang: 'fr-FR', pause: settings.pause,
    onInterim: text => { if (run === state.run) $('#help-input').value = text; },
    onError: error => { problem = error.message; },
    onDone: text => {
      if (run !== state.run) return;
      state.listener = null;
      setMic(false, problem || (text ? '' : 'Touchez le micro et parlez en français'));
      if (text) send(text);
    },
  });
  if (!state.listener) setMic(false, problem);
}

export function initHelp(onClose) {
  $('#help-quick').replaceChildren(...QUICK.map(([label, question]) => el('button', { type: 'button', class: 'btn small', text: label, onclick: () => send(question) })));
  $('#help-mic').onclick = () => (state.listener ? state.listener.stop() : listen());
  $('#help-form').addEventListener('submit', event => { event.preventDefault(); send($('#help-input').value); });
  $('#help-input').addEventListener('focus', () => { if (state.listener) { stopListening(); setMic(false); } });
  $('#help-thread').addEventListener('click', event => { if (event.target.closest('.icon-btn') && state.listener) { stopListening(); setMic(false); } }, true);
  $('#help-close').onclick = () => $('#help').close();
  $('#help').addEventListener('close', () => { stopListening(); silence(); onClose(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.listener) { stopListening(); setMic(false); } });
}

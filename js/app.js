// app.js : le point d'entrée. Il démarre l'application, gère les onglets et l'accueil.

import * as store from './store.js';
import * as speech from './speech.js';
import { LESSONS, SCENARIOS, LEVEL_TEST, TOPICS } from './content.js';
import { $, el, settings, updateSetting, showBanner, hideBanner, silence } from './ui.js';
import { initChat, startSession, startFree, interrupt, hasOpenSession, currentTitle } from './chat.js';
import { initTrainer, renderPronounce } from './pronounce.js';
import { initSuivi, renderSuivi } from './suivi.js';
import { initReglages, renderReglages, fillSelect, LEVELS } from './reglages.js';

const RENDER = { accueil: renderHome, prononciation: () => renderPronounce(() => navigate('reglages', '#azure')), suivi: renderSuivi, reglages: renderReglages };

function navigate(name, anchor) {
  if (name !== 'chat') { interrupt(); silence(); }
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tabs button').forEach(b => {
    const active = b.dataset.view === name;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('.tabs').hidden = name === 'chat';
  $('.topbar').hidden = name === 'chat';
  $('#chip-level').textContent = `Niveau ${settings.level}`;
  RENDER[name]?.();
  if (anchor) $(anchor).scrollIntoView(); else $(`#view-${name}`).scrollTop = 0;
}

/* ---------- Accueil ---------- */

// La leçon du jour change chaque jour, en évitant celles déjà faites tant qu'il en reste.
function lessonOfTheDay() {
  const sessions = store.loadSessions();
  const today = new Date().toDateString();
  const done = new Set(sessions.filter(s => s.kind === 'lesson' && new Date(s.startedAt).toDateString() !== today).map(s => s.planId));
  const left = LESSONS.filter(l => !done.has(l.id));
  const pool = left.length ? left : LESSONS;
  return pool[Math.floor(Date.now() / 86400000) % pool.length];
}
const startLesson = lesson => startSession({ kind: 'lesson', ...lesson });
const card = (title, text, onclick) => el('button', { type: 'button', class: 'card link', onclick }, el('b', { text: title }), el('span', { text }));

function renderHome() {
  const lesson = lessonOfTheDay();
  $('#home-resume').replaceChildren(...(hasOpenSession() ? [card('Reprendre', currentTitle(), () => navigate('chat'))] : []));
  $('#home-lesson').replaceChildren(
    el('span', { class: 'tag', text: 'Leçon du jour' }), el('h2', { text: lesson.title }), el('p', { text: lesson.focus }),
    el('button', { type: 'button', class: 'btn accent', text: 'Commencer', onclick: () => startLesson(lesson) }));
  fillSelect($('#home-topic'), Object.entries(TOPICS).map(([id, t]) => [id, t.label]), settings.topic);
  $('#home-roles').replaceChildren(...SCENARIOS.map(s => card(s.title, s.goal, () => startSession({ kind: 'role', ...s }))));
  $('#home-lessons').replaceChildren(...LESSONS.map(l => card(l.title, l.focus, () => startLesson(l))));
}

/* ---------- Démarrage ---------- */

function init() {
  initChat(navigate);
  initTrainer();
  initSuivi();
  initReglages();
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => navigate(b.dataset.view)));
  $('#banner-close').onclick = hideBanner;
  $('#btn-free').onclick = startFree;
  $('#home-topic').onchange = event => { updateSetting('topic', event.target.value); $('#set-topic').value = event.target.value; };
  $('#btn-test').onclick = () => startSession({ kind: 'test', ...LEVEL_TEST });
  window.addEventListener('offline', () => showBanner('Vous êtes hors connexion : le coach ne pourra pas répondre.', 'error'));
  window.addEventListener('online', hideBanner);
  if (!speech.recoSupported && !store.getAzureKey()) showBanner("Ce navigateur ne propose pas la dictée vocale. Ouvrez l'application avec Chrome, ou utilisez le clavier.");
  navigate('accueil');

  if (!settings.onboarded) {
    fillSelect($('#onb-level'), Object.entries(LEVELS), settings.level);
    $('#onboarding').addEventListener('close', () => {
      updateSetting('level', $('#onb-level').value);
      updateSetting('onboarded', true);
      $('#set-level').value = settings.level;
      navigate(store.getKey() ? 'accueil' : 'reglages');
      if (!store.getKey()) showBanner('Dernière étape : collez votre clé API, puis touchez « Enregistrer et tester ».');
    }, { once: true });
    $('#onboarding').showModal();
  }
  // Le « service worker » garde l'application en mémoire pour qu'elle s'ouvre sans réseau.
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

init();

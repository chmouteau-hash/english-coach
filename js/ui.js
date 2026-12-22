// ui.js : l'état partagé et les petits outils d'affichage utilisés par tous les écrans.

import * as store from './store.js';
import * as voice from './voice.js';

export const settings = store.loadSettings();
export function updateSetting(name, value) {
  settings[name] = value;
  store.saveSettings(settings);
}

export const $ = selector => document.querySelector(selector);
export const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
export const formatDate = time => new Date(time).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Crée un élément de page. Le texte passe toujours par textContent : rien de ce que
// renvoie l'IA n'est interprété comme du code.
export function el(tag, attrs = {}, ...children) {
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

export const ERRORS = {
  'no-key': "Ajoutez d'abord votre clé API dans les réglages.",
  'offline': 'Pas de connexion Internet. Vérifiez le réseau puis réessayez.',
  'invalid-key': 'La clé API est refusée. Elle a peut-être expiré : vérifiez-la dans les réglages.',
  'forbidden': "Cette clé n'a pas le droit d'utiliser ce service. Vérifiez-la dans la Console Anthropic.",
  'model': "Le modèle d'IA choisi n'est pas disponible. Choisissez-en un autre dans les réglages.",
  'quota': 'Trop de demandes en peu de temps. Patientez une minute puis réessayez.',
  'credits': "Vos crédits API sont épuisés pour ce mois. Ils se renouvellent à la prochaine échéance de l'abonnement.",
  'overloaded': "Le service d'IA est momentanément surchargé. Réessayez dans un instant.",
  'mic-denied': 'Le micro est refusé. Autorisez-le dans les réglages du navigateur pour ce site, ou utilisez le clavier.',
  'mic-missing': 'Aucun micro détecté. Utilisez le clavier.',
  'az-nokey': "Ajoutez d'abord votre clé Azure dans les réglages.",
  'az-connect': "Azure n'a pas répondu. Vérifiez la clé Azure, la région choisie et la connexion Internet.",
  'az-timeout': "Azure met trop de temps à répondre. Réessayez dans un instant.",
  'az-quota': 'La limite Azure est atteinte (débit ou quota gratuit du mois). Réessayez plus tard.',
  'unknown': "L'opération n'a pas abouti. Réessayez.",
};
export const errorText = error => ERRORS[error?.code] || ERRORS.unknown;

let bannerTimer;
export function showBanner(text, kind = 'info') {
  clearTimeout(bannerTimer);
  $('#banner-text').textContent = text;
  $('#banner').className = `banner ${kind}`;
  $('#banner').hidden = false;
  if (kind === 'info') bannerTimer = setTimeout(hideBanner, 7000);
}
export function hideBanner() { $('#banner').hidden = true; }

/* ---------- Lecture à voix haute ---------- */

const ICON_SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4v-5Z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

let activeButton = null;
// Lit un texte ; toucher à nouveau le même bouton arrête la lecture.
export function play(text, button = null, { slow = false, onEnd } = {}) {
  const same = button && activeButton === button;
  activeButton?.classList.remove('playing');
  activeButton = null;
  voice.stop();
  if (same) return;
  activeButton = button;
  button?.classList.add('playing');
  voice.say(text, settings, {
    slow,
    onEnd: () => {
      button?.classList.remove('playing');
      if (activeButton === button) activeButton = null;
      onEnd?.();
    },
    onFallback: () => showBanner('Voix Azure indisponible : la voix du téléphone prend le relais.'),
  });
}
export function silence() {
  activeButton?.classList.remove('playing');
  activeButton = null;
  voice.stop();
}
export function speakerButton(text, label) {
  const button = el('button', { type: 'button', class: 'icon-btn', 'aria-label': label });
  button.innerHTML = ICON_SPEAKER; // icône fixe écrite dans ce fichier, jamais du texte de l'IA
  button.addEventListener('click', () => play(text, button, { onEnd: () => document.dispatchEvent(new Event('lecture-finie')) }));
  return button;
}

// reglages.js : l'écran des réglages (clés, niveau, voix).

import * as store from './store.js';
import * as speech from './speech.js';
import * as azure from './azure.js';
import { listModels, DEFAULT_MODEL } from './ai.js';
import { TOPICS } from './content.js';
import { $, el, play, settings, updateSetting, errorText } from './ui.js';

export const LEVELS = { A1: 'A1 · Débutant', A2: 'A2 · Élémentaire', B1: 'B1 · Intermédiaire', B2: 'B2 · Avancé', C1: 'C1 · Autonome' };

const option = (value, label, current) => el('option', { value, text: label, selected: value === current });
export function fillSelect(select, entries, current) {
  select.replaceChildren(...entries.map(([value, label]) => option(value, label, current)));
}
function setStatus(id, text, kind = '') {
  $(id).textContent = text;
  $(id).className = `status ${kind}`;
}

function renderModels() {
  const known = store.loadModels();
  const entries = [['', `Par défaut (${DEFAULT_MODEL})`], ...known.map(m => [m.id, m.name])];
  if (settings.model && !known.some(m => m.id === settings.model)) entries.push([settings.model, settings.model]);
  fillSelect($('#set-model'), entries, settings.model);
}

function renderVoices() {
  const voices = speech.englishVoices();
  const select = $('#set-voice');
  const chosen = voices.findIndex(v => v.name === settings.voiceName && v.voiceURI === settings.voiceURI);
  const current = settings.azureVoice && azure.azureReady() ? `az:${settings.azureVoice}` : chosen >= 0 ? String(chosen) : '';
  select.replaceChildren(
    ...(azure.azureReady() ? [el('optgroup', { label: 'Voix naturelles (Azure)' }, azure.AZURE_VOICES.map(([id, label]) => option(`az:${id}`, label, current)))] : []),
    el('optgroup', { label: 'Voix du téléphone' }, option('', 'Voix par défaut', current), voices.map((v, i) => option(String(i), `${v.name} (${speech.accentLabel(v.lang)})`, current))));
  select.onchange = () => {
    const isAzure = select.value.startsWith('az:');
    const voice = !isAzure && select.value !== '' ? voices[Number(select.value)] : null;
    updateSetting('azureVoice', isAzure ? select.value.slice(3) : '');
    updateSetting('voiceURI', voice?.voiceURI || '');
    updateSetting('voiceName', voice?.name || '');
  };
}

function renderAzureUsage() {
  const { seconds, chars } = store.azureUsage();
  $('#az-usage').textContent = azure.azureReady()
    ? `Ce mois-ci, sur ce téléphone : ${Math.ceil(seconds / 60)} min de voix analysée sur ${azure.FREE_SECONDS / 60} gratuites, ${chars.toLocaleString('fr-FR')} caractères lus sur ${azure.FREE_CHARS.toLocaleString('fr-FR')}.` : '';
}

async function saveKey() {
  const input = $('#set-key');
  const key = input.value.trim() || store.getKey();
  if (!key) { setStatus('#key-status', 'Collez votre clé dans le champ ci-dessus.', 'ko'); return; }
  setStatus('#key-status', 'Vérification en cours…');
  try {
    const models = await listModels(key);
    store.setKey(key);
    store.saveModels(models);
    input.value = '';
    input.placeholder = 'Clé enregistrée';
    renderModels();
    setStatus('#key-status', 'Clé valide et enregistrée sur ce téléphone.', 'ok');
  } catch (error) { setStatus('#key-status', errorText(error), 'ko'); }
}

async function saveAzure() {
  const input = $('#set-azkey');
  const key = input.value.trim() || store.getAzureKey();
  const region = $('#set-azregion').value;
  if (!key) { setStatus('#az-status', 'Collez votre clé Azure dans le champ ci-dessus.', 'ko'); return; }
  setStatus('#az-status', 'Vérification en cours : Azure prononce puis note une phrase…');
  $('#btn-az-save').disabled = true;
  try {
    const firstTime = !azure.azureReady();
    const score = await azure.testAzure({ key, region });
    store.setAzureKey(key);
    updateSetting('azureRegion', region);
    if (firstTime) updateSetting('azureVoice', azure.AZURE_VOICES[0][0]);
    input.value = '';
    input.placeholder = 'Clé enregistrée';
    renderVoices();
    setStatus('#az-status', `Azure fonctionne (note de test : ${score}/100). La prononciation est activée.`, 'ok');
  } catch (error) {
    setStatus('#az-status', errorText(error), 'ko');
  } finally {
    $('#btn-az-save').disabled = false;
    renderAzureUsage();
  }
}

export function renderReglages() { renderVoices(); renderAzureUsage(); }

export function initReglages() {
  const s = settings;
  fillSelect($('#set-level'), Object.entries(LEVELS), s.level);
  fillSelect($('#set-topic'), Object.entries(TOPICS).map(([id, t]) => [id, t.label]), s.topic);
  fillSelect($('#set-azregion'), Object.entries(azure.REGIONS), s.azureRegion);
  renderModels();
  renderVoices();
  speech.onVoicesReady(renderVoices);

  for (const [id, name] of [['#set-level', 'level'], ['#set-topic', 'topic'], ['#set-correction', 'correctionMode'], ['#set-model', 'model'], ['#set-reco', 'recoLang']]) {
    if (name !== 'model') $(id).value = s[name];
    $(id).onchange = event => updateSetting(name, event.target.value);
  }
  $('#set-pause').value = String(s.pause);
  $('#set-pause').onchange = event => updateSetting('pause', Number(event.target.value));
  for (const [id, name] of [['#set-autospeak', 'autoSpeak'], ['#set-autosend', 'autoSend']]) {
    $(id).checked = s[name];
    $(id).onchange = event => updateSetting(name, event.target.checked);
  }
  const showRate = () => { $('#rate-value').textContent = `× ${Number(settings.rate).toFixed(2)}`; };
  $('#set-rate').value = s.rate;
  $('#set-rate').oninput = event => { updateSetting('rate', Number(event.target.value)); showRate(); };
  showRate();
  $('#btn-voice-test').onclick = () => play('Hello! I am your English coach. Nice to meet you.');

  if (store.getKey()) { $('#set-key').placeholder = 'Clé enregistrée'; setStatus('#key-status', 'Une clé est enregistrée.', 'ok'); }
  $('#btn-key-save').onclick = saveKey;
  $('#btn-key-clear').onclick = () => {
    if (!confirm('Supprimer la clé API de ce téléphone ?')) return;
    store.clearKey();
    $('#set-key').value = '';
    $('#set-key').placeholder = 'sk-ant-…';
    setStatus('#key-status', 'Clé supprimée.');
  };

  if (azure.azureReady()) { $('#set-azkey').placeholder = 'Clé enregistrée'; setStatus('#az-status', 'La prononciation est activée.', 'ok'); }
  $('#btn-az-save').onclick = saveAzure;
  $('#btn-az-clear').onclick = () => {
    if (!confirm('Supprimer la clé Azure et désactiver la note de prononciation ?')) return;
    store.clearAzureKey();
    updateSetting('azureVoice', '');
    $('#set-azkey').value = '';
    $('#set-azkey').placeholder = 'Clé 1 de votre ressource Speech';
    setStatus('#az-status', 'Clé supprimée.');
    renderReglages();
  };
}

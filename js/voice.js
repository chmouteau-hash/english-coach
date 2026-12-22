// voice.js : choisit qui parle. Voix naturelle Azure si elle est activée,
// sinon (ou en cas de panne) la voix intégrée au téléphone.

import * as phone from './speech.js';
import * as azure from './azure.js';

let current = 0;             // numéro de la lecture en cours : une nouvelle lecture annule l'ancienne
let audio = null;
const cache = new Map();     // évite de repayer la même phrase quand on la réécoute

export function stop() {
  current++;
  audio?.pause();
  audio = null;
  phone.stopSpeaking();
}

export async function say(text, settings, { slow = false, onEnd = () => {}, onFallback } = {}) {
  stop();
  const id = current;
  const finish = () => { if (id === current) onEnd(); };
  const rate = (Number(settings.rate) || 1) * (slow ? 0.65 : 1);
  if (settings.azureVoice && azure.azureReady()) {
    try {
      const name = `${settings.azureVoice}|${rate}|${text}`;
      if (!cache.has(name)) {
        const file = await azure.synthesize(text, { voice: settings.azureVoice, rate });
        if (cache.size > 40) {
          const [oldest] = cache.keys();
          URL.revokeObjectURL(cache.get(oldest));
          cache.delete(oldest);
        }
        cache.set(name, URL.createObjectURL(file));
      }
      if (id !== current) return;
      audio = new Audio(cache.get(name));
      audio.onended = finish;
      await audio.play();
      return;
    } catch {
      if (id !== current) return;
      onFallback?.();
    }
  }
  phone.speak(text, { ...settings, rate }, finish);
}

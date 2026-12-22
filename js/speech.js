// speech.js : la voix, dans les deux sens.
//  - reconnaissance vocale (le téléphone transforme ce que vous dites en texte) ;
//  - synthèse vocale (le téléphone lit un texte à voix haute).
// Les deux reposent sur la « Web Speech API », une fonction intégrée au navigateur.
// Sur Chrome, la reconnaissance envoie le son du micro à Google pour le transcrire.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const recoSupported = Boolean(Recognition);
export const ttsSupported = 'speechSynthesis' in window;

/* ---------- Synthèse vocale ---------- */

// Android écrit « en_US », les autres « en-US » : on harmonise.
const normLang = lang => String(lang || '').replace('_', '-');

const ACCENTS = {
  US: 'américain', GB: 'britannique', AU: 'australien', IN: 'indien', IE: 'irlandais',
  CA: 'canadien', NZ: 'néo-zélandais', ZA: 'sud-africain', NG: 'nigérian', SG: 'singapourien',
};

export function accentLabel(lang) {
  const region = normLang(lang).split('-')[1]?.toUpperCase();
  return ACCENTS[region] ? `accent ${ACCENTS[region]}` : normLang(lang);
}

export function englishVoices() {
  if (!ttsSupported) return [];
  return speechSynthesis.getVoices()
    .filter(v => normLang(v.lang).toLowerCase().startsWith('en'))
    .sort((a, b) => normLang(a.lang).localeCompare(normLang(b.lang)) || a.name.localeCompare(b.name));
}

// La liste des voix arrive souvent avec un temps de retard : on prévient quand elle est prête.
export function onVoicesReady(callback) {
  if (!ttsSupported) return;
  let tries = 0;
  const check = () => {
    if (englishVoices().length || ++tries > 20) callback(englishVoices());
    else setTimeout(check, 250);
  };
  speechSynthesis.addEventListener?.('voiceschanged', () => callback(englishVoices()));
  check();
}

function findVoice({ voiceURI, voiceName }) {
  const voices = englishVoices();
  return voices.find(v => v.voiceURI === voiceURI && v.name === voiceName)
      || voices.find(v => v.name === voiceName)
      || null;
}

export function stopSpeaking() {
  if (ttsSupported) speechSynthesis.cancel();
}

export function isSpeaking() {
  return ttsSupported && (speechSynthesis.speaking || speechSynthesis.pending);
}

// Lit `text` à voix haute. `onEnd` est appelé à la fin, ou si la lecture est coupée.
export function speak(text, settings, onEnd = () => {}) {
  if (!ttsSupported || !text) { onEnd(); return; }
  const start = () => {
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = findVoice(settings);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = normLang(voice.lang);
    } else {
      utterance.lang = settings.recoLang || 'en-US';
    }
    utterance.rate = Number(settings.rate) || 1;
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
    speechSynthesis.speak(utterance);
  };
  if (isSpeaking()) {
    speechSynthesis.cancel();
    setTimeout(start, 120); // laisse au navigateur le temps de couper la lecture précédente
  } else {
    start();
  }
}

/* ---------- Reconnaissance vocale ---------- */

// Traduit les codes d'erreur du navigateur en situations compréhensibles.
// `fatal: true` signifie « inutile de réessayer, passez au clavier ».
const RECO_ERRORS = {
  'not-allowed': { fatal: true, message: "Le micro est refusé. Autorisez-le dans les réglages du navigateur pour ce site, ou utilisez le clavier." },
  'service-not-allowed': { fatal: true, message: "La dictée vocale est bloquée sur ce téléphone. Utilisez le clavier (sa touche micro fonctionne aussi)." },
  'audio-capture': { fatal: true, message: "Aucun micro détecté. Utilisez le clavier." },
  'language-not-supported': { fatal: true, message: "Ce navigateur ne sait pas transcrire l'anglais. Utilisez le clavier." },
  'network': { fatal: false, message: "La dictée vocale a besoin d'Internet. Vérifiez la connexion ou utilisez le clavier." },
  'no-speech': { fatal: false, message: "Je n'ai rien entendu. Touchez le micro et réessayez." },
};

// Ajoute un morceau de transcription. Sur Android, Chrome renvoie parfois la phrase entière
// à chaque fois au lieu de la suite : dans ce cas on remplace au lieu de répéter.
function join(before, piece) {
  const a = before.trim(), b = piece.trim();
  if (!a || b.toLowerCase().startsWith(a.toLowerCase())) return b || a;
  if (!b || a.toLowerCase().endsWith(b.toLowerCase())) return a;
  return `${a} ${b}`;
}

// Démarre une écoute. Renvoie un objet avec `stop()`, ou null si c'est impossible.
// La dictée du téléphone se coupe au premier petit silence. On la relance donc aussitôt,
// en cumulant le texte, jusqu'à un vrai silence de `pause` secondes ou jusqu'à `stop()`.
//  pause            : secondes de silence qui terminent la phrase (0 = seulement au toucher)
//  onInterim(texte) : transcription provisoire, pendant que vous parlez
//  onDone(texte)    : transcription finale (peut être vide)
//  onError({fatal, message})
export function listen({ lang, pause = 3, waitSeconds = 12, maxSeconds = 180, onInterim, onDone, onError }) {
  if (!recoSupported) return null;
  const startedAt = Date.now();
  let kept = '';        // texte des écoutes précédentes
  let current = '';     // texte de l'écoute en cours
  let lastHeard = 0, finishing = false, finished = false, failure = null, quickEnds = 0;
  let reco = null;

  const finish = () => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    const text = join(kept, current);
    if (failure && !text) onError(failure);
    onDone(text);
  };
  const stop = () => {
    if (finishing) return;
    finishing = true;
    try { reco.stop(); } catch { /* déjà arrêtée */ }
    setTimeout(finish, 1500); // au cas où le navigateur n'annoncerait pas la fin
  };

  const begin = () => {
    const session = reco = new Recognition();
    const beganAt = Date.now();
    session.lang = lang || 'en-US';
    session.interimResults = true;
    session.continuous = true;
    session.maxAlternatives = 1;
    session.onspeechstart = () => { if (lastHeard) lastHeard = Date.now(); };
    session.onresult = event => {
      let text = '';
      for (const result of event.results) text = join(text, result[0].transcript);
      if (!text) return;
      current = text;
      lastHeard = Date.now();
      onInterim(join(kept, current));
    };
    session.onerror = event => {
      if (event.error === 'aborted' || event.error === 'no-speech') return; // un silence n'est pas une panne
      failure = RECO_ERRORS[event.error] || { fatal: false, message: 'La dictée vocale a échoué. Réessayez ou utilisez le clavier.' };
    };
    session.onend = () => {
      if (finished || session !== reco) return;
      kept = join(kept, current);
      current = '';
      quickEnds = Date.now() - beganAt < 400 ? quickEnds + 1 : 0;
      if (finishing || failure || quickEnds > 4) { finish(); return; }
      setTimeout(() => {
        if (finishing || finished) { finish(); return; }
        try { begin(); } catch { finish(); }
      }, 60);
    };
    session.start();
  };

  const timer = setInterval(() => {
    const now = Date.now();
    if ((lastHeard && pause > 0 && now - lastHeard > pause * 1000)
      || (!lastHeard && now - startedAt > waitSeconds * 1000)
      || now - startedAt > maxSeconds * 1000) stop();
  }, 200);

  try {
    begin();
  } catch {
    clearInterval(timer);
    onError({ fatal: false, message: 'Le micro est déjà utilisé. Patientez une seconde et réessayez.' });
    return null;
  }
  return { stop };
}

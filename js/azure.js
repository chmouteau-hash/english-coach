// azure.js : la note de prononciation et les voix naturelles (Microsoft Azure Speech).
// Optionnel : rien n'est chargé ni envoyé tant que vous n'avez pas enregistré de clé Azure.
// Avec ce service, le son de votre voix est transmis à Microsoft pour être analysé.

import * as store from './store.js';

export const REGIONS = {
  francecentral: 'France Centre', westeurope: 'Europe Ouest (Pays-Bas)', northeurope: 'Europe Nord (Irlande)',
  swedencentral: 'Suède Centre', germanywestcentral: 'Allemagne Centre-Ouest', eastus: 'États-Unis Est',
};
export const AZURE_VOICES = [
  ['en-US-AvaNeural', 'Ava, femme, américaine'], ['en-US-JennyNeural', 'Jenny, femme, américaine'],
  ['en-US-AndrewNeural', 'Andrew, homme, américain'], ['en-US-GuyNeural', 'Guy, homme, américain'],
  ['en-GB-SoniaNeural', 'Sonia, femme, britannique'], ['en-GB-RyanNeural', 'Ryan, homme, britannique'],
  ['en-AU-NatashaNeural', 'Natasha, femme, australienne'],
];
// Limites mensuelles du palier gratuit F0 (page tarifs Azure, consultée le 22/12/2026).
export const FREE_SECONDS = 5 * 3600;
export const FREE_CHARS = 500000;

export const azureReady = () => Boolean(store.getAzureKey());

export class AzureError extends Error {
  constructor(code, detail = '') { super(detail || code); this.code = code; }
}

let sdkPromise;
function loadSdk() {
  sdkPromise ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'lib/speech-sdk.min.js';
    script.onload = () => {
      window.SpeechSDK.Recognizer.enableTelemetry(false); // pas de statistiques d'usage envoyées
      resolve(window.SpeechSDK);
    };
    script.onerror = () => { sdkPromise = null; script.remove(); reject(new AzureError('az-connect')); };
    document.head.append(script);
  });
  return sdkPromise;
}

function speechConfig(sdk, credentials) {
  const { key = store.getAzureKey(), region = store.loadSettings().azureRegion } = credentials || {};
  if (!key) throw new AzureError('az-nokey');
  if (navigator.onLine === false) throw new AzureError('offline');
  const config = sdk.SpeechConfig.fromSubscription(key, region);
  // Sans cela, le module crée un « worker » que notre liste blanche de sécurité bloque,
  // et toute phrase de plus de 5 secondes reste sans réponse.
  config.setProperty(sdk.PropertyId.WebWorkerLoadType, 'off');
  return config;
}

function explain(detail = '') {
  const low = String(detail).toLowerCase();
  if (low.includes('429') || low.includes('quota') || low.includes('too many')) return new AzureError('az-quota', detail);
  return new AzureError('az-connect', detail);
}

const withTimeout = (promise, ms) => Promise.race([
  promise, new Promise((_, reject) => setTimeout(() => reject(new AzureError('az-timeout')), ms)),
]);

/* ---------- Évaluation de la prononciation ---------- */

function parseSegment(json) {
  const best = JSON.parse(json).NBest?.[0];
  if (!best) return null;
  const overall = best.PronunciationAssessment || {};
  return {
    text: best.Display || best.Lexical || '',
    score: overall.PronScore, accuracy: overall.AccuracyScore, fluency: overall.FluencyScore, completeness: overall.CompletenessScore,
    words: (best.Words || []).map(w => ({
      word: w.Word,
      score: w.PronunciationAssessment?.AccuracyScore ?? null,
      error: w.PronunciationAssessment?.ErrorType || 'None',
      phonemes: (w.Phonemes || []).map(p => {
        const heard = p.PronunciationAssessment?.NBestPhonemes?.[0]?.Phoneme || '';
        return { ipa: p.Phoneme, score: p.PronunciationAssessment?.AccuracyScore ?? null, heard: heard === p.Phoneme ? '' : heard };
      }),
    })),
  };
}

function mergeSegments(segments) {
  const words = segments.flatMap(s => s.words);
  if (!words.length) return null;
  const average = field => {
    const known = segments.filter(s => typeof s[field] === 'number' && s.words.length);
    const weight = known.reduce((sum, s) => sum + s.words.length, 0);
    return weight ? Math.round(known.reduce((sum, s) => sum + s[field] * s.words.length, 0) / weight) : null;
  };
  return {
    text: segments.map(s => s.text).join(' ').trim(), words,
    score: average('score'), accuracy: average('accuracy'), fluency: average('fluency'), completeness: average('completeness'),
  };
}

// Évalue un enregistrement. Avec `reference`, on compare à la phrase à lire ;
// sans, on évalue la parole libre et on récupère aussi sa transcription.
// Renvoie null si aucune parole n'a été reconnue.
export async function assess({ wav, seconds }, reference = '', credentials) {
  const sdk = await loadSdk();
  const config = speechConfig(sdk, credentials);
  config.speechRecognitionLanguage = 'en-US'; // seul accent pour lequel Azure détaille chaque son
  config.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, '2000');
  const recognizer = new sdk.SpeechRecognizer(config, sdk.AudioConfig.fromWavFileInput(wav));
  const assessment = new sdk.PronunciationAssessmentConfig(
    reference, sdk.PronunciationAssessmentGradingSystem.HundredMark, sdk.PronunciationAssessmentGranularity.Phoneme, Boolean(reference));
  assessment.phonemeAlphabet = 'IPA';
  assessment.nbestPhonemeCount = 1;
  assessment.applyTo(recognizer);
  store.addAzureUsage({ seconds });

  const jsonOf = result => result.properties.getProperty(sdk.PropertyId.SpeechServiceResponse_JsonResult);
  const run = reference
    ? new Promise((resolve, reject) => recognizer.recognizeOnceAsync(result => {
        if (result.reason === sdk.ResultReason.RecognizedSpeech) resolve([parseSegment(jsonOf(result))]);
        else if (result.reason === sdk.ResultReason.Canceled) {
          const details = sdk.CancellationDetails.fromResult(result);
          if (details.reason === sdk.CancellationReason.Error) reject(explain(details.errorDetails)); else resolve([]);
        } else resolve([]);
      }, error => reject(explain(error))))
    : new Promise((resolve, reject) => {
        const segments = [];
        recognizer.recognized = (_, event) => {
          if (event.result.reason === sdk.ResultReason.RecognizedSpeech) segments.push(parseSegment(jsonOf(event.result)));
        };
        recognizer.canceled = (_, event) => {
          if (event.reason === sdk.CancellationReason.Error) reject(explain(event.errorDetails)); else resolve(segments);
        };
        recognizer.sessionStopped = () => resolve(segments);
        recognizer.startContinuousRecognitionAsync(undefined, error => reject(explain(error)));
      });
  try {
    return mergeSegments((await withTimeout(run, 20000 + seconds * 1000)).filter(Boolean));
  } finally {
    try { recognizer.close(); } catch { /* déjà fermé */ }
  }
}

/* ---------- Voix naturelles ---------- */

const escapeXml = text => text.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

export async function synthesize(text, { voice = AZURE_VOICES[0][0], rate = 1, wav = false, credentials } = {}) {
  const sdk = await loadSdk();
  const config = speechConfig(sdk, credentials);
  config.speechSynthesisOutputFormat = wav
    ? sdk.SpeechSynthesisOutputFormat.Riff16Khz16BitMonoPcm : sdk.SpeechSynthesisOutputFormat.Audio24Khz48KBitRateMonoMp3;
  const synthesizer = new sdk.SpeechSynthesizer(config, null); // null : on gère nous-mêmes la lecture
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voice.slice(0, 5)}"><voice name="${voice}"><prosody rate="${Math.round((rate - 1) * 100)}%">${escapeXml(text)}</prosody></voice></speak>`;
  store.addAzureUsage({ chars: text.length });
  try {
    const audio = await withTimeout(new Promise((resolve, reject) => synthesizer.speakSsmlAsync(ssml, result => {
      if (result.reason === sdk.ResultReason.SynthesizingAudioCompleted) resolve(result.audioData);
      else reject(explain(result.errorDetails));
    }, error => reject(explain(error)))), 15000);
    return new File([audio], wav ? 'voix.wav' : 'voix.mp3', { type: wav ? 'audio/wav' : 'audio/mpeg' });
  } finally {
    try { synthesizer.close(); } catch { /* déjà fermé */ }
  }
}

// Vérifie la clé pour de vrai : on fait dire « Hello » à Azure, puis on lui fait noter le résultat.
export async function testAzure(credentials) {
  const wav = await synthesize('Hello, how are you?', { wav: true, credentials });
  const result = await assess({ wav, seconds: 2 }, 'Hello, how are you?', credentials);
  if (!result) throw new AzureError('az-connect');
  return result.score;
}

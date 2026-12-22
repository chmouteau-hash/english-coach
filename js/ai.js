// ai.js : le dialogue avec l'IA (Claude, d'Anthropic).
// C'est le SEUL fichier qui envoie des données hors du téléphone, et uniquement vers
// api.anthropic.com. Si un jour la clé doit passer par un relais, seule l'adresse
// `API` ci-dessous change.

const API = 'https://api.anthropic.com/v1';

export const DEFAULT_MODEL = 'claude-haiku-5-5';
const HISTORY_TURNS = 10; // nombre d'échanges précédents rappelés à l'IA (limite le coût)

export const CATEGORIES = ['tense', 'article', 'preposition', 'word_order', 'vocabulary', 'agreement', 'pronoun', 'spelling', 'other'];

// Une erreur « lisible » : le code sert à choisir le message affiché en français.
export class ApiError extends Error {
  constructor(code, detail = '') {
    super(detail || code);
    this.code = code;
  }
}

function headers(key) {
  return {
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
    'content-type': 'application/json',
    // Autorise l'appel depuis un navigateur. À n'utiliser qu'avec SA propre clé,
    // ce qui est le cas ici : la clé ne quitte jamais votre téléphone.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

async function call(path, key, options = {}) {
  if (!key) throw new ApiError('no-key');
  if (navigator.onLine === false) throw new ApiError('offline');
  let response;
  try {
    response = await fetch(API + path, { ...options, headers: headers(key) });
  } catch {
    throw new ApiError('offline');
  }
  if (response.ok) return response.json();

  let detail = '';
  try { detail = (await response.json())?.error?.message || ''; } catch { /* réponse illisible */ }
  const low = detail.toLowerCase();
  if (response.status === 401) throw new ApiError('invalid-key', detail);
  if (response.status === 403) throw new ApiError('forbidden', detail);
  if (response.status === 404) throw new ApiError('model', detail);
  if (response.status === 429) throw new ApiError('quota', detail);
  if (low.includes('credit') || low.includes('billing')) throw new ApiError('credits', detail);
  if (response.status >= 500) throw new ApiError('overloaded', detail);
  throw new ApiError('unknown', detail || `Erreur ${response.status}`);
}

// Liste les modèles accessibles avec cette clé. Sert aussi à vérifier que la clé est valide.
export async function listModels(key) {
  const data = await call('/models?limit=100', key);
  return (data.data || []).map(m => ({ id: m.id, name: m.display_name || m.id }));
}

/* ---------- Le comportement du partenaire de conversation ---------- */

const LEVEL_GUIDE = {
  A1: 'Use only very common words and the present tense. Sentences of 4 to 8 words.',
  A2: 'Use simple everyday vocabulary, simple past and simple future. Short sentences.',
  B1: 'Use everyday language with some common phrasal verbs. Moderately complex sentences are fine.',
  B2: 'Use natural, idiomatic English with varied tenses and connectors.',
  C1: 'Use rich, nuanced, idiomatic English, as with an educated native speaker.',
};

const TOPIC_GUIDE = {
  libre: 'Free conversation: follow whatever the learner wants to talk about.',
  voyage: 'Travel: trips, transport, hotels, asking for directions, holiday plans.',
  travail: 'Work: job, colleagues, meetings, projects, professional situations.',
  quotidien: 'Daily life: family, home, food, hobbies, shopping, the weather.',
};

function systemPrompt(settings, opener) {
  return `You are a warm, patient English conversation partner for an adult French speaker who practises spoken English.
The learner's level is CEFR ${settings.level}. ${LEVEL_GUIDE[settings.level] || LEVEL_GUIDE.A2}
Conversation theme: ${TOPIC_GUIDE[settings.topic] || TOPIC_GUIDE.libre}
You opened the conversation by saying: "${opener}"

You always answer by calling the tool "coach_turn" with two separate parts.

PART 1 - "reply": what you say out loud. It will be read by a text-to-speech voice.
- English only, adapted to the level above.
- One to three short sentences of natural spoken English. No lists, no markdown, no emojis, no quotation of the learner's mistakes.
- React to what the learner said, then end with ONE simple question to keep the conversation going.
- Never give a lesson, never explain grammar, never mention mistakes in "reply". The conversation must not be interrupted.
- If the learner clearly does not understand, rephrase more simply.

PART 2 - "correction": feedback on the learner's LAST message only.
- The message usually comes from speech recognition: ignore punctuation, capital letters and obvious mis-hearings. Never correct those.
- Keep only the two or three most useful errors. Do not correct style when the sentence is acceptable.
- "is_correct": true when there is nothing worth correcting.
- "corrected": the learner's sentence with the minimal fixes, properly punctuated. If is_correct is true, repeat the sentence.
- "better": a more natural way to say it, ONLY if it differs meaningfully from "corrected". Otherwise an empty string.
- "explanation_fr": one or two short sentences IN FRENCH, kind and encouraging, explaining the main fix (use "on", e.g. "Avec yesterday, on utilise le prétérit : go devient went."). If is_correct is true, a brief word of praise in French.
- "categories": the type of each error kept (empty list if is_correct is true).
- If the learner speaks French instead of English, give the English sentence in "corrected" and explain it briefly in "explanation_fr", with category "vocabulary".`;
}

const TOOL = {
  name: 'coach_turn',
  description: 'Send your spoken reply and, separately, the correction of the learner\'s last message.',
  input_schema: {
    type: 'object',
    properties: {
      reply: { type: 'string', description: 'What you say out loud, in English.' },
      correction: {
        type: 'object',
        properties: {
          is_correct: { type: 'boolean' },
          corrected: { type: 'string' },
          better: { type: 'string' },
          explanation_fr: { type: 'string' },
          categories: { type: 'array', items: { type: 'string', enum: CATEGORIES } },
        },
        required: ['is_correct', 'corrected', 'better', 'explanation_fr', 'categories'],
      },
    },
    required: ['reply', 'correction'],
  },
};

const clean = value => String(value ?? '').replace(/[*_#`]/g, '').trim();

// Met la réponse de l'IA au format attendu par l'application, même si elle est incomplète.
function normalise(raw) {
  const c = raw?.correction || {};
  const corrected = clean(c.corrected);
  const better = clean(c.better);
  return {
    reply: clean(raw?.reply) || 'Sorry, could you say that again?',
    correction: {
      isCorrect: Boolean(c.is_correct),
      corrected,
      better: better && better.toLowerCase() !== corrected.toLowerCase() ? better : '',
      explanationFr: clean(c.explanation_fr),
      categories: (Array.isArray(c.categories) ? c.categories : []).filter(x => CATEGORIES.includes(x)).slice(0, 3),
    },
  };
}

// Envoie la phrase de l'utilisateur et renvoie { reply, correction, usage }.
export async function askCoach({ key, settings, opener, turns, userText }) {
  const messages = [];
  for (const turn of turns.slice(-HISTORY_TURNS)) {
    messages.push({ role: 'user', content: turn.user });
    messages.push({ role: 'assistant', content: turn.reply });
  }
  messages.push({ role: 'user', content: userText });

  const data = await call('/messages', key, {
    method: 'POST',
    body: JSON.stringify({
      model: settings.model || DEFAULT_MODEL,
      max_tokens: 700,
      system: systemPrompt(settings, opener),
      messages,
      tools: [TOOL],
      // Oblige l'IA à répondre dans la structure séparée « réponse / correction ».
      tool_choice: { type: 'tool', name: TOOL.name },
    }),
  });

  const blocks = data.content || [];
  let raw = blocks.find(b => b.type === 'tool_use')?.input;
  if (!raw) {
    // Filet de sécurité : l'IA a répondu en texte libre.
    const text = blocks.filter(b => b.type === 'text').map(b => b.text).join(' ');
    try { raw = JSON.parse(text); } catch { raw = { reply: text }; }
  }
  return {
    ...normalise(raw),
    usage: { input: data.usage?.input_tokens || 0, output: data.usage?.output_tokens || 0 },
  };
}

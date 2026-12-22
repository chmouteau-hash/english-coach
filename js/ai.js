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

// Décrit à l'IA le cadre de la conversation : libre, leçon, jeu de rôle ou test.
function setting(session) {
  switch (session.kind) {
    case 'lesson': return `This is a guided lesson: "${session.title}". Language focus: ${session.focus}. ${session.guide}
Create natural occasions to use this focus and phrases such as: ${(session.phrases || []).join(' / ')}. Never name the grammar point in "reply".`;
    case 'role': return `This is a role-play: "${session.title}". ${session.guide}
Stay in character in "reply". The learner's goal (given in French): ${session.goal} When it is reached, close the scene naturally and ask if they want to try something else.`;
    case 'test': return session.guide;
    default: return `Conversation theme: ${session.guide}`;
  }
}

function systemPrompt(session) {
  return `You are a warm, patient English conversation partner for an adult French speaker who practises spoken English.
The learner's level is CEFR ${session.level}. ${LEVEL_GUIDE[session.level] || LEVEL_GUIDE.A2}
${setting(session)}
You opened the conversation by saying: "${session.opener}"

You always answer by calling the tool "coach_turn".

"reply": what you say out loud. It will be read by a text-to-speech voice.
- English only, adapted to the level above.
- One to three short sentences of natural spoken English. No lists, no markdown, no emojis, no quotation of the learner's mistakes.
- React to what the learner said, then end with ONE simple question to keep the conversation going.
- Never give a lesson, never explain grammar, never mention mistakes in "reply". The conversation must not be interrupted.
- If the learner clearly does not understand, rephrase more simply.
"reply_fr": a natural French translation of "reply".
"hint": one short example of what the learner could answer next, in English, at their level.

"correction": feedback on the learner's LAST message only.
- The message usually comes from speech recognition: ignore punctuation, capital letters and obvious mis-hearings. Never correct those.
- Keep only the two or three most useful errors. Do not correct style when the sentence is acceptable.
- "is_correct": true when there is nothing worth correcting.
- "corrected": the learner's sentence with the minimal fixes, properly punctuated. If is_correct is true, repeat the sentence.
- "better": a more natural way to say it, ONLY if it differs meaningfully from "corrected". Otherwise an empty string.
- "explanation_fr": one or two short sentences IN FRENCH, kind and encouraging, explaining the main fix (use "on", e.g. "Avec yesterday, on utilise le prétérit : go devient went."). If is_correct is true, a brief word of praise in French.
- "categories": the type of each error kept (empty list if is_correct is true).
- If the learner speaks French instead of English, give the English sentence in "corrected" and explain it briefly in "explanation_fr", with category "vocabulary".`;
}

const text = description => ({ type: 'string', description });

const TURN_TOOL = {
  name: 'coach_turn',
  description: 'Send your spoken reply and, separately, the correction of the learner\'s last message.',
  input_schema: {
    type: 'object',
    properties: {
      reply: text('What you say out loud, in English.'),
      reply_fr: text('French translation of reply.'),
      hint: text('Example of an answer the learner could give, in English.'),
      correction: {
        type: 'object',
        properties: {
          is_correct: { type: 'boolean' },
          corrected: { type: 'string' }, better: { type: 'string' }, explanation_fr: { type: 'string' },
          categories: { type: 'array', items: { type: 'string', enum: CATEGORIES } },
        },
        required: ['is_correct', 'corrected', 'better', 'explanation_fr', 'categories'],
      },
    },
    required: ['reply', 'reply_fr', 'hint', 'correction'],
  },
};

const REPORT_TOOL = {
  name: 'session_report',
  description: 'Send the end-of-session report.',
  input_schema: {
    type: 'object',
    properties: {
      summary_fr: text('One or two encouraging but honest sentences in French about this session.'),
      takeaways_fr: { type: 'array', items: { type: 'string' }, description: 'Two or three short, concrete points to remember, in French, based on real errors.' },
      vocabulary: {
        type: 'array', description: 'Three to five useful English words or phrases for this learner, from this conversation.',
        items: { type: 'object', properties: { word: { type: 'string' }, fr: { type: 'string' }, example: { type: 'string' } }, required: ['word', 'fr', 'example'] },
      },
    },
    required: ['summary_fr', 'takeaways_fr', 'vocabulary'],
  },
};

const LEVEL_TOOL = {
  name: 'level_result',
  description: 'Send the estimated CEFR level.',
  input_schema: {
    type: 'object',
    properties: { level: { type: 'string', enum: ['A1', 'A2', 'B1', 'B2', 'C1'] }, reason_fr: text('Two short sentences in French: what justifies this level, and what to work on first.') },
    required: ['level', 'reason_fr'],
  },
};

const HELP_TOOL = {
  name: 'help_answer',
  description: 'Answer the learner\'s question in French.',
  input_schema: {
    type: 'object',
    properties: {
      answer_fr: text('The answer, in French, plain text, two to five short sentences.'),
      examples: {
        type: 'array', description: 'Zero to three short English examples with their French translation.',
        items: { type: 'object', properties: { en: { type: 'string' }, fr: { type: 'string' } }, required: ['en', 'fr'] },
      },
    },
    required: ['answer_fr', 'examples'],
  },
};

const clean = value => String(value ?? '').replace(/[*_#`]/g, '').trim();

// Interroge l'IA en l'obligeant à répondre dans la structure de l'outil donné.
async function askTool({ key, model, system, messages, tool, maxTokens }) {
  const data = await call('/messages', key, {
    method: 'POST',
    body: JSON.stringify({
      model: model || DEFAULT_MODEL, max_tokens: maxTokens, system, messages,
      tools: [tool], tool_choice: { type: 'tool', name: tool.name },
    }),
  });
  const blocks = data.content || [];
  let raw = blocks.find(b => b.type === 'tool_use')?.input;
  if (!raw) {
    // Filet de sécurité : l'IA a répondu en texte libre.
    const free = blocks.filter(b => b.type === 'text').map(b => b.text).join(' ');
    try { raw = JSON.parse(free); } catch { raw = { reply: free }; }
  }
  return { raw, usage: { input: data.usage?.input_tokens || 0, output: data.usage?.output_tokens || 0 } };
}

// Envoie la phrase de l'utilisateur et renvoie la réponse et la correction, séparées.
export async function askCoach({ key, model, session, userText }) {
  const messages = session.turns.slice(-HISTORY_TURNS).flatMap(turn => [
    { role: 'user', content: turn.user }, { role: 'assistant', content: turn.reply },
  ]);
  messages.push({ role: 'user', content: userText });
  const { raw, usage } = await askTool({ key, model, system: systemPrompt(session), messages, tool: TURN_TOOL, maxTokens: 1000 });

  const c = raw?.correction;
  const corrected = clean(c?.corrected);
  const better = clean(c?.better);
  return {
    usage,
    reply: clean(raw?.reply) || 'Sorry, could you say that again?',
    replyFr: clean(raw?.reply_fr),
    hint: clean(raw?.hint),
    // Sans correction exploitable, on n'affiche rien plutôt qu'un encart vide.
    correction: c && (c.is_correct || corrected) ? {
      isCorrect: Boolean(c.is_correct), corrected,
      better: better && better.toLowerCase() !== corrected.toLowerCase() ? better : '',
      explanationFr: clean(c.explanation_fr),
      categories: (Array.isArray(c.categories) ? c.categories : []).filter(x => CATEGORIES.includes(x)).slice(0, 3),
    } : null,
  };
}

const transcript = session => session.turns.map(t => `Coach: ${t.coachBefore || ''}\nLearner: ${t.user}`).join('\n');

// Répond à une question posée en français, à partir de la conversation en cours.
export async function askHelp({ key, model, session, lastPrompt, question }) {
  const turns = session.turns.slice(-HISTORY_TURNS).map(t => `Coach: ${t.coachBefore || ''}\nLearner: ${t.user}`
    + (t.correction && !t.correction.isCorrect ? `\n(Correction shown: ${t.correction.corrected} | ${t.correction.explanationFr})` : '')).join('\n');
  const messages = (session.help || []).slice(-6).flatMap(h => [{ role: 'user', content: h.question }, { role: 'assistant', content: h.answer }]);
  messages.push({ role: 'user', content: question });
  const { raw, usage } = await askTool({
    key, model, messages, tool: HELP_TOOL, maxTokens: 800,
    system: `You are a kind English teacher. An adult French speaker, level CEFR ${session.level}, pauses an English conversation to ask you a question in French about what they did or did not understand.
Answer by calling "help_answer".
- Answer in French, simply and directly, as if spoken. Explain any grammar term you use. No markdown.
- Rely on the conversation below. "Ta phrase" or "ta dernière phrase" means the coach's last line.
- Put English examples in "examples", not in long lists inside the answer.
- If the learner has misunderstood something, say so kindly and clearly. If you are not sure what they refer to, say what you understood.
- You only see a transcription, never the voice: if asked about their pronunciation, say so and suggest the "Prononcer" tab.
- Do not continue the conversation itself: it resumes afterwards.

Conversation (${session.title}):
${turns}
Coach (last line): ${lastPrompt}`,
  });
  const answer = String(raw?.answer_fr || raw?.reply || '').replace(/[*_#`]/g, '').trim();
  if (!answer) throw new ApiError('unknown');
  return {
    usage, answer,
    examples: (Array.isArray(raw?.examples) ? raw.examples : []).map(e => ({ en: clean(e?.en), fr: clean(e?.fr) })).filter(e => e.en).slice(0, 3),
  };
}

export async function sessionReport({ key, model, session }) {
  const errors = session.turns.filter(t => t.correction && !t.correction.isCorrect).map(t => `- ${t.user} -> ${t.correction.corrected}`).join('\n');
  const { raw, usage } = await askTool({
    key, model, tool: REPORT_TOOL, maxTokens: 900,
    system: `You are an English coach for an adult French speaker, level CEFR ${session.level}. Write the report of the session by calling "session_report". Do not comment on pronunciation: you only see a transcription.`,
    messages: [{ role: 'user', content: `Transcript:\n${transcript(session)}\n\nCorrections made:\n${errors || 'none'}\n\nQuestions the learner asked in French (what was unclear to them):\n${(session.help || []).map(h => `- ${h.question}`).join('\n') || 'none'}` }],
  });
  const list = value => (Array.isArray(value) ? value : []);
  return {
    usage, summary: clean(raw?.summary_fr),
    takeaways: list(raw?.takeaways_fr).map(clean).filter(Boolean).slice(0, 3),
    vocabulary: list(raw?.vocabulary).map(v => ({ word: clean(v?.word), fr: clean(v?.fr), example: clean(v?.example) })).filter(v => v.word && v.fr).slice(0, 5),
  };
}

export async function estimateLevel({ key, model, session }) {
  const { raw, usage } = await askTool({
    key, model, tool: LEVEL_TOOL, maxTokens: 400,
    system: 'You are an experienced CEFR examiner. From the transcript of a short spoken interview (speech recognition, so ignore punctuation and mis-hearings), estimate the learner\'s level. When hesitating between two levels, choose the lower one. Call "level_result".',
    messages: [{ role: 'user', content: transcript(session) }],
  });
  if (!LEVEL_GUIDE[raw?.level]) throw new ApiError('unknown');
  return { usage, level: raw.level, reason: clean(raw.reason_fr) };
}

// phonemes.js : un conseil en français pour chaque son de l'anglais (accent américain).
// Les sons sont écrits en alphabet phonétique international (API), celui des dictionnaires.
// `ex` : mot anglais d'exemple. `tip` : le geste à faire.

const SOUNDS = {
  'θ': { ex: 'think', tip: "Placez le bout de la langue entre les dents et soufflez, sans voix. Ce n'est ni un « s » ni un « f »." },
  'ð': { ex: 'this', tip: "Langue entre les dents comme pour « think », mais en faisant vibrer la voix. Ce n'est ni un « z » ni un « d »." },
  'h': { ex: 'house', tip: 'Expirez un vrai souffle, comme pour faire de la buée sur une vitre.' },
  'ɹ': { ex: 'right', tip: 'Reculez la langue sans toucher le palais et arrondissez un peu les lèvres. Rien ne racle dans la gorge.' },
  'ɪ': { ex: 'ship', tip: 'Un « i » court et relâché, entre « i » et « é ». Ne souriez pas.' },
  'i': { ex: 'sheep', tip: 'Un « i » long et tendu : étirez les lèvres et tenez le son.' },
  'ʊ': { ex: 'full', tip: 'Un « ou » court et relâché, lèvres peu arrondies.' },
  'u': { ex: 'food', tip: 'Un « ou » long, lèvres bien arrondies.' },
  'æ': { ex: 'cat', tip: 'Entre « a » et « è » : ouvrez grand la bouche et étirez les lèvres.' },
  'ʌ': { ex: 'cup', tip: 'Un « a » bref et neutre, bouche à peine ouverte. Ni « o » ni « eu ».' },
  'ə': { ex: 'about', tip: 'La voyelle effacée : un « e » très bref, sans aucun effort.' },
  'ɑ': { ex: 'hot', tip: 'Un « a » grave, bouche grande ouverte, langue en arrière.' },
  'ɔ': { ex: 'law', tip: 'Un « o » ouvert et long, mâchoire basse.' },
  'ɛ': { ex: 'bed', tip: 'Un « è » bref et net.' },
  'ɝ': { ex: 'bird', tip: 'Un « eu » prononcé avec la langue recourbée en arrière, comme un « r » tenu.' },
  'ɚ': { ex: 'teacher', tip: 'Un « e » bref qui finit en « r » anglais, langue en arrière.' },
  'eɪ': { ex: 'day', tip: 'Deux sons enchaînés : « é » qui glisse vers « i ».' },
  'aɪ': { ex: 'time', tip: 'Deux sons enchaînés : « a » qui glisse vers « i ».' },
  'ɔɪ': { ex: 'boy', tip: 'Deux sons enchaînés : « o » qui glisse vers « i ».' },
  'aʊ': { ex: 'now', tip: 'Deux sons enchaînés : « a » qui glisse vers « ou ».' },
  'oʊ': { ex: 'go', tip: "Deux sons enchaînés : « o » qui glisse vers « ou ». Ce n'est pas un « o » français fixe." },
  'ŋ': { ex: 'sing', tip: 'Comme la fin de « parking » : on n\'entend pas de « g » séparé.' },
  'tʃ': { ex: 'chair', tip: 'Un « tch » net, avec le « t » au début.' },
  'dʒ': { ex: 'job', tip: 'Un « dj » net : n\'oubliez pas le « d » au début.' },
  'ʃ': { ex: 'she', tip: 'Le « ch » de « chat ».' },
  'ʒ': { ex: 'vision', tip: 'Le « j » de « jour ».' },
  'j': { ex: 'yes', tip: 'Le « y » de « yaourt », bien audible.' },
  'w': { ex: 'water', tip: 'Le « ou » de « oui » : arrondissez les lèvres.' },
  'p': { ex: 'pen', tip: "Ajoutez un petit souffle d'air après le « p » en début de mot." },
  't': { ex: 'time', tip: 'Langue derrière les dents du haut, sans les toucher, avec un petit souffle.' },
  'k': { ex: 'car', tip: "Ajoutez un petit souffle d'air après le « k » en début de mot." },
  'd': { ex: 'day', tip: 'Langue derrière les dents du haut. En fin de mot, faites-le entendre.' },
  'b': { ex: 'big', tip: 'Comme en français. En fin de mot, faites-le entendre.' },
  'g': { ex: 'go', tip: 'Comme en français. En fin de mot, faites-le entendre.' },
  's': { ex: 'see', tip: 'Un « s » net, à faire entendre aussi en fin de mot.' },
  'z': { ex: 'zoo', tip: 'Un « s » avec la voix. Le « s » final est souvent un « z » : « dogs », « is ».' },
  'l': { ex: 'light', tip: 'Langue derrière les dents. En fin de mot, il est plus sombre, langue en arrière : « full ».' },
  'm': { ex: 'man', tip: 'Fermez vraiment les lèvres, sans nasaliser la voyelle qui précède.' },
  'n': { ex: 'no', tip: 'Prononcez vraiment le « n », sans nasaliser la voyelle qui précède.' },
  'f': { ex: 'fish', tip: 'Comme en français.' },
  'v': { ex: 'very', tip: "Dents du haut sur la lèvre du bas, avec la voix. En fin de mot, faites-le entendre." },
};

const ALIASES = { 'r': 'ɹ', 'ɡ': 'g', 'iː': 'i', 'uː': 'u', 'ɑː': 'ɑ', 'ɔː': 'ɔ', 'ɜː': 'ɝ', 'ɝː': 'ɝ', 'e': 'ɛ', 'əʊ': 'oʊ', 'ɾ': 't' };

export function sound(ipa) {
  const symbol = String(ipa || '').replace(/[ˈˌ.\s\u0361]/g, '');
  return SOUNDS[symbol] || SOUNDS[ALIASES[symbol]] || null;
}

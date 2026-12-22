// recorder.js : enregistre votre voix avec le micro du téléphone.
// L'enregistrement reste en mémoire le temps de l'exercice ; il n'est jamais sauvegardé.
// Il s'arrête tout seul après un silence, puis il est converti en WAV 16 kHz,
// le format attendu par le service de prononciation.

export const recorderSupported = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

function encodeWav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new File([view.buffer], 'voix.wav', { type: 'audio/wav' });
}

async function toWav(blob) {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * 16000)), 16000);
    const source = offline.createBufferSource();
    source.buffer = audio;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return { wav: encodeWav(rendered.getChannelData(0), 16000), seconds: audio.duration };
  } finally {
    context.close();
  }
}

// Démarre l'enregistrement. Renvoie { stop, cancel, done } ; `done` est une promesse qui
// donne { wav, seconds }, ou null si vous n'avez rien dit ou si l'on a annulé.
export async function record({ pause = 3, maxSeconds = 180, waitSeconds = 12 } = {}) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (error) {
    throw Object.assign(new Error('micro'), { code: error.name === 'NotFoundError' ? 'mic-missing' : 'mic-denied' });
  }
  const context = new AudioContext();
  await context.resume().catch(() => {});
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = event => event.data.size && chunks.push(event.data);

  const buffer = new Float32Array(analyser.fftSize);
  const startedAt = performance.now();
  let floor = 0.01, spoke = false, loudFrames = 0, lastVoice = 0, cancelled = false, manual = false;

  const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(buffer);
    const level = Math.sqrt(buffer.reduce((sum, v) => sum + v * v, 0) / buffer.length);
    const now = (performance.now() - startedAt) / 1000;
    const loud = level > Math.max(0.012, floor * 2.5);
    if (!loud) floor = floor * 0.95 + level * 0.05; // s'adapte au bruit de la pièce
    loudFrames = loud ? loudFrames + 1 : 0;
    if (loudFrames >= 2) { spoke = true; lastVoice = now; }
    if ((spoke && pause > 0 && now - lastVoice > pause) || (!spoke && now > waitSeconds) || now > maxSeconds) stop();
  }, 60);

  const done = new Promise((resolve, reject) => {
    recorder.onstop = async () => {
      clearInterval(timer);
      stream.getTracks().forEach(track => track.stop());
      context.close();
      if (cancelled || (!spoke && !manual)) { resolve(null); return; }
      try { resolve(await toWav(new Blob(chunks, { type: recorder.mimeType }))); } catch (error) { reject(error); }
    };
  });
  recorder.start();
  return { stop: () => { manual = true; stop(); }, cancel: () => { cancelled = true; stop(); }, done };
}

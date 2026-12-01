// Voice input (browser speech recognition) and Bangla ⇄ English translation.
import { api, settings } from './core.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const voiceSupported = !!SR;

/**
 * Listen once. onText(text, final) is called as words arrive.
 * Resolves with the final text ('' if nothing was heard). Never searches by itself.
 */
let current = null;
export function listen(onText) {
  if (!SR) return Promise.reject(new Error('Voice input works in Chrome and Edge.'));
  if (current) { current.stop(); return Promise.resolve(null); }
  return new Promise((resolve, reject) => {
    const rec = new SR();
    current = rec;
    rec.lang = settings.get('voiceLang');
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalText += t; else interim += t;
      }
      onText((finalText + ' ' + interim).trim(), false);
    };
    rec.onerror = (ev) => {
      current = null;
      reject(new Error(ev.error === 'not-allowed' ? 'Microphone permission is blocked. Allow the microphone for this site and try again.'
        : ev.error === 'no-speech' ? 'I did not hear anything. Try again.' : 'Voice input stopped (' + ev.error + ').'));
    };
    rec.onend = () => { current = null; resolve(finalText.trim()); };
    rec.start();
  });
}
export const isListening = () => !!current;

// ---------- translation ----------
const BN = /[ঀ-৿]/;
const translators = {};
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// Chrome's built-in translator works on your device, but only once its language
// pack is ready; until then the free online service is used.
async function browserTranslate(text, from, to) {
  if (!settings.get('browserTranslator') || !('Translator' in self)) return null;
  const key = from + to;
  try {
    if (!translators[key]) {
      const av = await withTimeout(self.Translator.availability({ sourceLanguage: from, targetLanguage: to }), 3000);
      if (av !== 'available') {
        if (av === 'downloadable' && !translators[key + ':dl']) {
          translators[key + ':dl'] = true;
          self.Translator.create({ sourceLanguage: from, targetLanguage: to }).then((t) => (translators[key] = t)).catch(() => {});
        }
        return null;
      }
      translators[key] = await withTimeout(self.Translator.create({ sourceLanguage: from, targetLanguage: to }), 5000);
    }
    return await withTimeout(translators[key].translate(text), 6000);
  } catch (_) { return null; }
}

/** Translate in the chosen direction. Returns null when the text is already in the target language. */
export async function translate(text) {
  const [from, to] = settings.get('trDir').split('-');
  if (from === 'bn' && !BN.test(text)) return null;
  if (from === 'en' && BN.test(text)) return null;
  const local = await browserTranslate(text, from, to);
  if (local) return { text: local, by: 'your browser' };
  const r = await api('/api/translate', { text, from, to });
  if (r && r.text) return { text: r.text, by: 'MyMemory' };
  throw new Error((r && r.error) || 'Could not translate.');
}

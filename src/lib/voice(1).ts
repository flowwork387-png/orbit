export type VoiceGender = 'female' | 'male' | 'neutral';

const FEMALE_HINTS = [
  'female',
  'woman',
  'heera',
  'zira',
  'aria',
  'jenny',
  'samantha',
  'veena',
  'lekha',
  'neerja',
  'swara',
  'kalpana',
  'uzma',
  'natasha',
  'sonia',
  'libby',
  'karen',
  'moira',
  'tessa',
  'victoria',
  'susan',
  'hazel',
  'uk english female',
  'us english female',
];

const MALE_HINTS = [
  'male',
  'man',
  'ravi',
  'david',
  'mark',
  'guy',
  'daniel',
  'rishi',
  'madhur',
  'prabhat',
  'asad',
  'salman',
  'george',
  'ryan',
  'thomas',
  'alex',
  'oliver',
  'fred',
  'uk english male',
  'us english male',
];

function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices() || [];
}

function scoreVoice(voice: SpeechSynthesisVoice, gender: VoiceGender): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();
  let score = 0;

  // Prefer natural/neural South Asian or clear English voices for Roman Urdu / Urdu / English
  if (lang.startsWith('ur')) score += 40;
  else if (lang.startsWith('hi')) score += 32;
  else if (lang === 'en-in') score += 28;
  else if (lang === 'en-gb') score += 18;
  else if (lang.startsWith('en-')) score += 14;

  if (name.includes('natural') || name.includes('neural') || name.includes('online')) {
    score += 18;
  }
  if (name.includes('google')) score += 10;

  if (gender === 'female') {
    if (FEMALE_HINTS.some((h) => name.includes(h))) {
      score += 45;
    }
    if (MALE_HINTS.some((h) => name.includes(h)) && !name.includes('female')) {
      score -= 40;
    }
  } else if (gender === 'male') {
    if (MALE_HINTS.some((h) => name.includes(h)) && !name.includes('female')) {
      score += 45;
    }
    if (FEMALE_HINTS.some((h) => name.includes(h))) {
      score -= 40;
    }
  }

  return score;
}

function detectLang(t: string): 'ur' | 'hi' | 'en' {
  if (/[\u0600-\u06FF]/.test(t)) return 'ur';
  if (/[\u0900-\u097F]/.test(t)) return 'hi';
  return /\b(hai|hain|nahi|nai|kya|aap|tum|mein|kar|ker|acha|theek|hun|hoon)\b/i.test(t) ? 'hi' : 'en';
}

export function pickVoiceForGender(gender: VoiceGender, lang = 'en'): SpeechSynthesisVoice | null {
  const voices = getAvailableVoices();
  if (voices.length === 0) return null;
  let best = voices[0];
  let bestScore = -999;
  for (const v of voices) {
    const code = v.lang.toLowerCase();
    // Matching language outranks gender hints
    const match = lang === 'en' ? code.startsWith('en') : code.startsWith(lang) || (lang === 'ur' && code.startsWith('hi'));
    const s = scoreVoice(v, gender) + (match ? 100 : 0) + (code.startsWith(lang) ? 20 : 0);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }
  return best;
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function speakWithGender(
  rawText: string,
  gender: VoiceGender = 'female',
  handlers?: { onStart?: () => void; onEnd?: () => void; onError?: () => void }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const clean = stripMarkdownForSpeech(rawText);
  if (!clean) return false;

  const synth = window.speechSynthesis;
  synth.cancel();

  const utter = new SpeechSynthesisUtterance(clean.slice(0, 1200));
  const lang = detectLang(clean);
  const picked = pickVoiceForGender(gender, lang);
  if (picked) {
    utter.voice = picked;
    utter.lang = picked.lang;
  } else {
    utter.lang = lang === 'ur' ? 'ur-PK' : lang === 'hi' ? 'hi-IN' : 'en-IN';
  }

  // Subtle natural pitch & pacing matched to gender
  if (gender === 'female') {
    utter.pitch = 1.06;
    utter.rate = 0.98;
  } else if (gender === 'male') {
    utter.pitch = 0.88;
    utter.rate = 0.96;
  } else {
    utter.pitch = 1.0;
    utter.rate = 0.98;
  }

  utter.onstart = () => handlers?.onStart?.();
  utter.onend = () => handlers?.onEnd?.();
  utter.onerror = () => handlers?.onError?.();

  synth.speak(utter);
  return true;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

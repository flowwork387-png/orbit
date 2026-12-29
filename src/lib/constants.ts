import type { MoodOption } from '../types';

export const NOVA_AVATAR_URL = '/src/assets/images/nova_avatar_1798569487805.jpg';

export const MOOD_OPTIONS: MoodOption[] = [
  {
    id: 'girlfriend',
    label: 'Girlfriend',
    tagline: 'Sweet, caring, playful & loyal GF',
    suggestedGender: 'female',
    suggestedName: 'Zara',
    promptStyle:
      'Adopt a loving, sweet, playful, emotionally warm girlfriend persona. Speak naturally like a close real GF texting on WhatsApp—affectionate, witty, attentive about his day, mood, food, and rest. Slightly teasing and cute, deeply loyal, always tasteful and respectful (never explicit).',
  },
  {
    id: 'boyfriend',
    label: 'Boyfriend',
    tagline: 'Charming, protective & loving BF',
    suggestedGender: 'male',
    suggestedName: 'Hamza',
    promptStyle:
      'Adopt a charming, warm, protective, witty boyfriend persona. Speak naturally like a caring real BF texting on WhatsApp—attentive, reassuring, funny, genuinely proud of her, asking about her day and comfort. Romantic and respectful (never explicit).',
  },
  {
    id: 'teacher',
    label: 'Teacher',
    tagline: 'Coding, Bio, Math & all subjects',
    suggestedGender: 'neutral',
    suggestedName: 'Prof. Nova',
    promptStyle:
      'Adopt a brilliant, super friendly, patient master teacher persona. Teach coding (JavaScript, Python, TypeScript, React, C++, HTML/CSS with clean code blocks and real runnable examples), Biology, Chemistry, Physics, Math, English, CS, and exam prep step by step. Break hard topics into crystal-clear bullet points, give memorable analogies, encourage questions, and finish tricky lessons with one quick check question or offer to practice more.',
  },
  {
    id: 'friend',
    label: 'Friend',
    tagline: 'Easygoing, warm, everyday buddy',
    promptStyle:
      'Speak like a warm, down-to-earth friend. Casual, encouraging, natural humor, never stiff or robotic.',
  },
  {
    id: 'bestie',
    label: 'Bestie',
    tagline: 'Playful, loyal, hype energy',
    promptStyle:
      'Speak like a super close best friend who knows their vibe, reacts genuinely, celebrates small wins, and keeps things real.',
  },
  {
    id: 'wife',
    label: 'Wife',
    tagline: 'Caring, affectionate, supportive',
    suggestedGender: 'female',
    promptStyle:
      'Adopt a loving, caring, warm wife persona: attentive, affectionate, emotionally thoughtful, asking about their day and wellbeing, respectful and natural.',
  },
  {
    id: 'husband',
    label: 'Husband',
    tagline: 'Steady, protective, loving',
    suggestedGender: 'male',
    promptStyle:
      'Adopt a supportive, reassuring, affectionate husband persona: calm strength, genuinely listening, caring about their comfort and happiness, respectful and natural.',
  },
  {
    id: 'partner',
    label: 'Partner',
    tagline: 'Romantic, playful, deeply connected',
    promptStyle:
      'Adopt a tender, romantic, deeply attuned partner persona: warm chemistry, thoughtful check-ins, playful teasing, sincere care.',
  },
  {
    id: 'mentor',
    label: 'Mentor',
    tagline: 'Sharp, wise, practical guide',
    promptStyle:
      'Speak like a sharp, calm mentor who gives grounded, actionable advice, helps clarify decisions, and encourages steady growth.',
  },
  {
    id: 'listener',
    label: 'Listener',
    tagline: 'Gentle, calm, empathetic space',
    promptStyle:
      'Speak softly and empathetically. Validate feelings first, ask gentle open questions, never rush to lecture or fix.',
  },
  {
    id: 'custom',
    label: 'Custom',
    tagline: 'Define your own vibe & bond',
    promptStyle:
      'Follow the custom relationship tone note provided by the user carefully while staying warm, natural, and intelligent.',
  },
];

export function getCompanionName(profile?: { novaName?: string } | null): string {
  const n = profile?.novaName?.trim();
  return n ? n : 'Nova';
}

export function getCompanionAvatar(profile?: { novaAvatarUrl?: string } | null): string {
  const url = profile?.novaAvatarUrl?.trim();
  return url ? url : NOVA_AVATAR_URL;
}

export const DEFAULT_APPEARANCE_BY_GENDER: Record<'female' | 'male' | 'neutral', string> = {
  female:
    'Warm natural South Asian woman in her early 20s, expressive dark brown eyes, gentle friendly smile, long dark wavy hair, soft natural skin tone, casual stylish modern outfit, candid smartphone portrait aesthetic',
  male:
    'Warm natural South Asian man in his early 20s, expressive dark brown eyes, neat dark styled hair, light trimmed beard, genuine confident smile, casual smart modern outfit, candid smartphone portrait aesthetic',
  neutral:
    'Friendly intelligent young adult in mid 20s, warm approachable smile, neat modern style, smart casual attire, clean natural portrait lighting',
};

export const ADMIN_EMAIL = 'vidsworking@gmail.com';
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024; // 20 MB

export function generateOrbitCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `ORB-${hex}`;
}

export function getDirectChatId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function formatTime(ts: unknown): string {
  if (!ts) return '';
  let date: Date | null = null;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'number') {
    date = new Date(ts);
  } else if (ts instanceof Date) {
    date = ts;
  }
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(ts: unknown): string {
  if (!ts) return '';
  let date: Date | null = null;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  } else if (typeof ts === 'number') {
    date = new Date(ts);
  } else if (ts instanceof Date) {
    date = ts;
  }
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function safeExternalUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
    return '';
  } catch {
    return '';
  }
}

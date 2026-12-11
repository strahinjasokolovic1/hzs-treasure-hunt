// Token tima na ovom uredjaju. Drugi telefon ulazi u isti tim sa 4-cifrenim kodom.
const KEY = 'hzs-th-session';

export type StoredSession = { token: string; code: string; teamId: string };

export function loadSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: StoredSession) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function clearSession() {
  localStorage.removeItem(KEY);
}

import { localStore, type KeyValueStore } from '../util/storage';
import type { Hands, Mode } from './engine';

export interface PracticeRecord {
  songId: string;
  hands: Hands;
  mode: Mode;
  tempoPct: number;
  accuracy: number;
  durationS: number;
  /** ms since 1970. */
  at: number;
}

const SESSIONS = 'keys.practice.sessions';
const FAVORITES = 'keys.practice.favorites';
const KEEP = 500;
const DAY = 86_400_000;

const read = <T>(store: KeyValueStore, key: string, fallback: T): T => {
  try { return (JSON.parse(store.get(key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
};

/** Practice history and favourite songs, on this device. */
export class Progress {
  constructor(private readonly store: KeyValueStore = localStore) {}

  get sessions(): PracticeRecord[] {
    const list = read<unknown>(this.store, SESSIONS, []);
    return Array.isArray(list) ? list.filter((r): r is PracticeRecord => typeof r?.songId === 'string' && Number.isFinite(r.at)) : [];
  }

  add(record: PracticeRecord): void {
    this.store.set(SESSIONS, JSON.stringify([...this.sessions, record].slice(-KEEP)));
  }

  get favorites(): Set<string> { return new Set(read<string[]>(this.store, FAVORITES, []).filter((s) => typeof s === 'string')); }

  toggleFavorite(id: string): void {
    const f = this.favorites;
    if (!f.delete(id)) f.add(id);
    this.store.set(FAVORITES, JSON.stringify([...f]));
  }

  best(songId: string): number | null {
    const scores = this.sessions.filter((r) => r.songId === songId).map((r) => r.accuracy);
    return scores.length ? Math.max(...scores) : null;
  }

  /** Days in a row with practice, up to today (or yesterday, while today is still open). */
  streak(now = Date.now()): number {
    const days = new Set(this.sessions.map((r) => dayOf(r.at)));
    let day = dayOf(now);
    if (!days.has(day)) day -= 1;
    let n = 0;
    while (days.has(day)) { n++; day--; }
    return n;
  }

  /** Minutes practised in the last seven days. */
  minutesThisWeek(now = Date.now()): number {
    return Math.round(this.sessions.filter((r) => r.at > now - 7 * DAY).reduce((s, r) => s + r.durationS, 0) / 60);
  }
}

/** Local calendar day number. */
const dayOf = (ms: number): number => {
  const d = new Date(ms);
  return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY);
};

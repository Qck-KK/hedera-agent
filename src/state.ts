// Tiny local state: today's spend and last trade time.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const FILE = 'state.json';
type State = { day: string; spentTodayUsdc: number; lastTradeAt: number | null };

const today = () => new Date().toISOString().slice(0, 10);

export function loadState(): State {
  const s: State = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { day: today(), spentTodayUsdc: 0, lastTradeAt: null };
  if (s.day !== today()) return { ...s, day: today(), spentTodayUsdc: 0 };
  return s;
}
export function saveState(s: State) {
  writeFileSync(FILE, JSON.stringify(s, null, 2));
}

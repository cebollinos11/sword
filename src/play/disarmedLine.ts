import { inDuel, type MatchState } from '../sim';

/**
 * What the local Fighter `me` is told while its Weapon is lost (docs/plans/disarm.md): to get it. null while it has it, once it has fallen, or when
 * the Match is over. Read from the state, so a Rollback takes it back. Pure; render only.
 */
export function disarmedLine(match: Pick<MatchState, 'duel' | 'status'>, me: number): string | null {
  const f = match.duel.fighters[me];
  return f?.lost && inDuel(f) && f.hp > 0 && match.status.status !== 'Over' ? 'Disarmed! Get your weapon' : null;
}

/** Show `text` on HUD line `el`, or hide it (null). */
export function showLine(el: HTMLElement, text: string | null): void {
  el.hidden = text === null;
  if (text !== null) setText(el, text);
}

/** Make `text` what `el` says, if it is not already: writing the same text again still makes the browser lay the page out again. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

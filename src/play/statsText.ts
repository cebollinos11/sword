/** Short texts of the HUD, apart from `hud.ts` so `battleHud.ts` can use them without loading it (it loads the styles, which load `battleHud.ts`). */
import type { Ping } from '../net';

/** The HUD's corner counter: frames per second, and online the ping with its network and CPU parts (ms) and the Input Delay (Ticks). */
export function statsText(fps: number, ping: Ping | null | undefined): string {
  if (ping == null) return `${fps} fps`;
  return `${fps} fps · ${Math.round(ping.total)} ms (net ${Math.round(ping.network)} · cpu ${Math.round(ping.cpu)}) · delay ${ping.inputDelay}`;
}

/** m:ss. */
export function runTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

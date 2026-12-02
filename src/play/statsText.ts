/** Apart from `hud.ts` so the Battle HUD can use it without loading the Delver HUD (which loads the styles, which load the Battle HUD). */
import type { Ping } from '../net';

/** The HUD's corner counter: frames per second, and online the ping with its network and CPU parts (ms) and the Input Delay (Ticks). */
export function statsText(fps: number, ping: Ping | null | undefined): string {
  if (ping == null) return `${fps} fps`;
  return `${fps} fps · ${Math.round(ping.total)} ms (net ${Math.round(ping.network)} · cpu ${Math.round(ping.cpu)}) · delay ${ping.inputDelay}`;
}

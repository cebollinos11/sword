import { BATTLE_HUD_CSS } from './battleHud';
import { CHARGE_RING_CSS } from './chargeRing';
import { TROOP_CHOICE_CSS } from './troopChoice';
import { PLAYER_TAGS_CSS } from './playerTags';
import { DAMAGE_NUMBERS_CSS } from './damageNumbers';
import { SPOTTED_MARKS_CSS } from './spottedMarks';
import { FLOOR_MAP_CSS } from './floorMapView';
import { INVENTORY_CSS } from './inventoryScreen';
import { MENU_CSS } from './menuStyles';
import { PIXEL_CSS } from './pixelTheme';
import { GRADE_CSS } from './gradeLook';
import { cursor, CURSOR_CSS } from './cursors';

const CSS = `
.hud, .menu { position: fixed; inset: 0; color: #fff; }
.hud { pointer-events: none; }
.hud[hidden], .menu[hidden] { display: none; }
.hud-minimap { position: absolute; right: 0.6rem; top: 3rem; overflow: hidden; border: calc(var(--px) * 2) solid #000; box-shadow: 0 0 0 var(--px) #c09c64; pointer-events: none; }
.hud-minimap[hidden] { display: none; }
@media (max-width: 640px) { .hud-minimap canvas { width: 100px !important; height: 100px !important; } }
.hud-belt { position: absolute; left: max(0.6rem, env(safe-area-inset-left)); bottom: max(0.8rem, env(safe-area-inset-bottom)); display: flex; gap: 0.35rem; pointer-events: none; }
.hud-belt[hidden] { display: none; }
.hud-belt-slot { position: relative; width: 2.6rem; height: 2.6rem; box-sizing: border-box; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.5); border: calc(var(--px) * 2) solid #000; box-shadow: 0 0 0 var(--px) #c09c64; }
.hud-belt-slot i { display: block; width: 2rem; height: 2rem; }
.hud-belt-slot i svg { width: 100%; height: 100%; }
.hud-belt-key { position: absolute; left: 0.1rem; top: -0.1rem; font-size: 0.95rem; line-height: 1; color: #fff; text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) calc(var(--px) * -1) 0 #000; }
.hud-belt-hp { position: absolute; right: 0.1rem; bottom: -0.1rem; font-size: 0.95rem; line-height: 1; color: #fff; text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) calc(var(--px) * -1) 0 #000; }
.hud-cinematic .hud-belt { display: none; }
.hud-stats { position: absolute; top: 0.3rem; right: 0.5rem; font-size: 0.85rem; opacity: 0.7; text-shadow: var(--px) var(--px) 0 #000; font-variant-numeric: tabular-nums; }
.hud-dev { position: absolute; top: 1.5rem; right: 0.5rem; font-size: 0.8rem; opacity: 0.8; text-shadow: var(--px) var(--px) 0 #000; font-variant-numeric: tabular-nums; white-space: pre; text-align: right; }
.hud-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; padding: 0.5rem 0.6rem; }
.hud-team { flex: 1; max-width: 15rem; display: flex; flex-direction: column; gap: calc(var(--px) * 3); }
.hud-fighter { display: flex; flex-wrap: wrap; align-items: center; column-gap: 0.4rem; transition: opacity 300ms steps(4, end); }
.hud-side-1 .hud-fighter { flex-direction: row-reverse; }
.hud-fighter.fallen { opacity: 0.35; }
.hud-label { flex: 0 0 4.6rem; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 1.1rem; line-height: 1; opacity: 0.85; text-shadow: var(--px) var(--px) 0 #000; }
.hud-you .hud-label { font-weight: 700; opacity: 1; }
.hud-side-1 { text-align: right; }
.hud-bar { position: relative; height: 1.3rem; background: #0d0a14; border: calc(var(--px) * 2) solid #000; box-shadow: 0 0 0 var(--px) #f3e6c8; overflow: hidden; }
.hud-fighter .hud-bar { flex: 1 1 0; min-width: 0; height: calc(var(--px) * 9); box-sizing: border-box; border-width: var(--px); }
.hud-fighter:not(.hud-you) .hud-bar { height: calc(var(--px) * 5); box-shadow: 0 0 0 var(--px) #a79d8c; }
.hud-side-1 .hud-bar { transform: scaleX(-1); }
.hud-fill { height: 100%; width: 100%; transition: width 120ms steps(4, end);
  background-image: repeating-linear-gradient(90deg, transparent 0 calc(var(--px) * 5), #0006 calc(var(--px) * 5) calc(var(--px) * 6)); }
.hud-hp { position: absolute; inset: 0; font-size: 1.1rem; line-height: 1.2rem; text-align: center; text-shadow: var(--px) var(--px) 0 #000; }
.hud-fighter .hud-hp { font-size: 1rem; line-height: calc(var(--px) * 7); }
.hud-fighter:not(.hud-you) .hud-hp { display: none; }
.hud-side-1 .hud-hp { transform: scaleX(-1); }
.hud-daggers { flex: 0 0 100%; display: flex; align-items: center; gap: 0.2rem; margin-top: calc(var(--px) * 2); padding-left: 5rem; box-sizing: border-box; height: 0.8rem; }
.hud-dagger { width: 0.3rem; height: 0.75rem; background: #e8ecf0; box-shadow: inset calc(var(--px) * -1) 0 0 #9aa4ae; clip-path: polygon(50% 0, 100% 70%, 100% 100%, 0 100%, 0 70%); }
.hud-dagger.spear { width: 0.22rem; height: 0.8rem; background: linear-gradient(#e8ecf0 0 28%, #8a5a35 28%); box-shadow: none; clip-path: polygon(50% 0, 100% 22%, 75% 28%, 75% 100%, 25% 100%, 25% 28%, 0 22%); }
.hud-dagger.fuma { width: 0.75rem; height: 0.75rem; clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%); }
.hud-dagger.hook { width: 0.65rem; height: 0.8rem; clip-path: polygon(40% 100%, 40% 35%, 15% 45%, 15% 65%, 0 50%, 10% 25%, 40% 5%, 60% 5%, 90% 25%, 100% 50%, 85% 65%, 85% 45%, 60% 35%, 60% 100%); }
.hud-dagger.rocket { width: 0.5rem; height: 0.85rem; background: linear-gradient(#ffc83c 0 30%, #e0323a 30% 45%, #ffc83c 45% 52%, #e0323a 52% 72%, #a8784a 72%); box-shadow: none; clip-path: polygon(50% 0, 100% 30%, 85% 30%, 85% 72%, 60% 72%, 60% 100%, 40% 100%, 40% 72%, 15% 72%, 15% 30%, 0 30%); }
.hud-dagger.boulder { width: 0.75rem; height: 0.7rem; background: #8d8a84; box-shadow: none; clip-path: polygon(20% 15%, 55% 0, 90% 25%, 100% 65%, 70% 100%, 25% 95%, 0 55%); }
.hud-dagger.card { width: 0.55rem; height: 0.8rem; background: radial-gradient(circle at 50% 50%, #d01424 0 32%, #fffaf0 34%); box-shadow: none; clip-path: none; }
.hud-dagger.spent { opacity: 0.2; }
.hud-dagger.gained { animation: hud-gained 0.3s steps(3, end); }
@keyframes hud-gained { 0% { transform: scale(1.8); filter: brightness(2); } 100% { transform: scale(1); filter: none; } }
.hud-kills { display: none; align-items: center; gap: var(--px); margin-left: 0.35rem; }
.hud-kills.visible { display: flex; }
.hud-kill { width: calc(var(--px) * 2); height: calc(var(--px) * 2); background: #e8ecf0; opacity: 0.2; }
.hud-kill.lit { opacity: 1; }
.hud-slow { margin-left: 0.4rem; font-size: 0.91rem; line-height: 1; font-weight: 700; color: #ffb060; text-shadow: var(--px) var(--px) 0 #000; opacity: 0; transition: opacity 150ms steps(4, end); }
.hud-slow.visible { opacity: 1; }
/* Poise (docs/plans/poise.md): a steel shield pip per point of armour, dim once spent, and a bar that fills to the refill; red when it breaks. */
.hud-poise { flex: 0 0 100%; display: flex; align-items: center; gap: 0.2rem; margin-top: calc(var(--px) * 2); padding-left: 5rem; box-sizing: border-box; height: 0.8rem; }
.hud-poise-pip { width: 0.6rem; height: 0.7rem; background: #a8c8ec; box-shadow: inset calc(var(--px) * -1) calc(var(--px) * -1) 0 #5f7fa4; clip-path: polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%); }
.hud-poise-pip.spent { opacity: 0.2; }
.hud-poise-track { width: 2.4rem; height: calc(var(--px) * 2); margin-left: 0.3rem; background: #0d0a14; box-shadow: 0 0 0 var(--px) #000; visibility: hidden; }
.hud-poise.refilling .hud-poise-track { visibility: visible; }
.hud-poise-fill { display: block; height: 100%; width: 0%; background: #a8c8ec; }
.hud-poise.broken .hud-poise-pip { animation: hud-poise-broken 0.45s steps(3, end); }
@keyframes hud-poise-broken { 0% { background: #ff5a4a; transform: scale(1.6); } 100% { background: #a8c8ec; transform: scale(1); } }
/* Rage (docs/plans/rage.md): at the bottom centre, the Special and its key over the bar. --rage (0 to 1) heats it: the fill brightens from a dull red, gold once the Special is ready, white-hot when full. */
.hud-rage { --rage: 0; --w: min(17rem, 48vw); position: absolute; left: 50%; bottom: max(0.8rem, env(safe-area-inset-bottom)); width: var(--w); margin-left: calc(var(--w) / -2); pointer-events: none; }
.hud-rage[hidden], .hud-cinematic .hud-rage { display: none; }
.hud-form { --w: min(12rem, 40vw); position: absolute; left: 50%; bottom: calc(max(0.8rem, env(safe-area-inset-bottom)) + 5.2rem); width: var(--w); margin-left: calc(var(--w) / -2); text-align: center; font-size: 1.17rem; line-height: 1.2; font-weight: 700; color: #d9a2ff; text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) calc(var(--px) * -1) 0 #000; pointer-events: none; }
.hud-form[hidden], .hud-cinematic .hud-form { display: none; }
.hud-form-track { height: 0.5rem; margin-top: calc(var(--px) * 2); background: #0d0a14; box-shadow: 0 0 0 var(--px) #000, 0 0 0 calc(var(--px) * 2) #d9a2ff; }
.hud-form-left { display: block; height: 100%; background: linear-gradient(#ffffff8c 0 30%, transparent 30%) #a44be8; }
.hud-form.ending { color: #ff6a58; }
.hud-form.ending .hud-form-left { animation: hud-rage-ending 0.17s steps(2, end) infinite; }
@media (prefers-reduced-motion: reduce) { .hud-form-left { animation: none !important; } }
.hud-rage-fire { position: absolute; left: 0; bottom: 0.9rem; width: 100%; height: 3.2rem; image-rendering: pixelated; }
.hud-rage-special { position: relative; display: flex; align-items: center; justify-content: center; gap: 0.45rem; margin-bottom: calc(var(--px) * 4); font-size: 1.17rem; line-height: 1.2; font-weight: 700; color: #a79fb3;
  text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) 0 0 #000, var(--px) 0 0 #000, 0 calc(var(--px) * -1) 0 #000, 0 var(--px) 0 #000; }
.hud-rage-special kbd { padding: 0 0.4rem; font: inherit; text-shadow: none; color: #a79fb3; background: #0d0a14; box-shadow: 0 0 0 var(--px) currentColor, 0 calc(var(--px) * 3) 0 var(--px) #000; }
.hud-rage-special kbd.held { transform: translateY(calc(var(--px) * 2)); box-shadow: 0 0 0 var(--px) currentColor, 0 var(--px) 0 var(--px) #000; }
.hud-rage-times { color: #fff6d6; }
.hud-rage-times:empty { display: none; }
.hud-rage-track { position: relative; height: 0.9rem; background: #0d0a14; box-shadow: 0 0 0 var(--px) #000, 0 0 0 calc(var(--px) * 2) #f3e6c8; }
.hud-rage-fill { position: absolute; inset: 0 auto 0 0; width: 0%; background: linear-gradient(#ffffff59 0 25%, transparent 25% 75%, #00000059 75%) #c8362c; filter: brightness(calc(0.6 + 1.1 * var(--rage))); }
/* The Special's icon: faded until there is Rage for it. */
.hud-rage-icon { width: 2.4rem; height: 2.4rem; margin: -0.3rem 0; filter: grayscale(0.7) brightness(0.65); }
.hud-rage:is(.ready, .on, .running) .hud-rage-icon { filter: none; }
/* The time an effect has left (docs/plans/specials.md), over the Rage there is. */
.hud-rage-left { position: absolute; inset: 0 auto 38% 0; background: linear-gradient(#ffffff8c 0 30%, transparent 30%) var(--effect); box-shadow: 0 var(--px) 0 #000; }
.hud-rage-left[hidden] { display: none; }
.hud-rage-change, .hud-rage-missing { position: absolute; top: 0; bottom: 0; opacity: 0; }
.hud-rage-missing { background: repeating-linear-gradient(135deg, #ff4a3a 0 calc(var(--px) * 3), #5a0f12 calc(var(--px) * 3) calc(var(--px) * 6)); }
.hud-rage-notch { position: absolute; top: calc(var(--px) * -2); bottom: calc(var(--px) * -2); width: calc(var(--px) * 2); margin-left: calc(var(--px) * -1); background: #f3e6c8; box-shadow: 0 0 0 var(--px) #000; }
.hud-rage-burst { position: absolute; inset: 0; opacity: 0; box-shadow: 0 0 0 calc(var(--px) * 2) #ffd56a, 0 0 1rem #ffb52e; }
.hud-rage.ready .hud-rage-special, .hud-rage.ready kbd { color: #ffd56a; }
.hud-rage.ready kbd:not(.held) { animation: hud-rage-key 0.9s steps(2, end) infinite; }
.hud-rage.ready .hud-rage-fill { background-color: #ffa31f; filter: none; }
.hud-rage.ready .hud-rage-track { box-shadow: 0 0 0 var(--px) #000, 0 0 0 calc(var(--px) * 2) #ffd56a, 0 0 calc(1.1rem * var(--rage)) calc(var(--px) * 2) #ff8a1f; }
.hud-rage.full .hud-rage-fill { background-color: #ffe08a; animation: hud-rage-full 0.5s steps(3, end) infinite alternate; }
.hud-rage.full .hud-rage-special, .hud-rage.full kbd { color: #fff6d6; }
.hud-rage.on .hud-rage-special, .hud-rage.on kbd { color: var(--on, #8fe8ff); }
.hud-rage.on kbd:not(.held) { animation: none; }
.hud-rage.on .hud-rage-notch { background: var(--on, #8fe8ff); }
.hud-rage.denied .hud-rage-special, .hud-rage.denied kbd { color: #ff6a58; }
.hud-rage.running .hud-rage-special, .hud-rage.running kbd { color: var(--effect); }
.hud-rage.running .hud-rage-track { box-shadow: 0 0 0 var(--px) #000, 0 0 0 calc(var(--px) * 2) var(--effect), 0 0 0.8rem var(--effect); }
.hud-rage.running .hud-rage-notch { visibility: hidden; }
.hud-rage.running kbd:not(.held) { animation: none; }
.hud-rage.ending .hud-rage-left { animation: hud-rage-ending 0.17s steps(2, end) infinite; }
@keyframes hud-rage-ending { 50% { opacity: 0.35; } }
@keyframes hud-rage-key { 50% { transform: translateY(calc(var(--px) * -2)); } }
@keyframes hud-rage-full { to { filter: brightness(1.25); } }
@media (prefers-reduced-motion: reduce) { .hud-rage kbd, .hud-rage-fill, .hud-rage-left { animation: none !important; } }
/* On a touch screen it stands over the menu buttons, and there is no key. */
@media (pointer: coarse) { .hud-rage { bottom: calc(max(0.8rem, env(safe-area-inset-bottom)) + 3rem); } .hud-form { bottom: calc(max(0.8rem, env(safe-area-inset-bottom)) + 8.2rem); } .hud-rage-special kbd { display: none; } }
.hud-centre { text-align: center; text-shadow: var(--px) var(--px) 0 #000; min-width: 7rem; }
.hud-hint { margin-top: 0.2rem; font-size: 1.1rem; color: var(--gold-2, #ffd56a); }
.hud-hint[hidden] { display: none; }
.hud-score { font-family: var(--font-display); font-size: clamp(0.9rem, 3.4vw, 1.4rem); white-space: nowrap; font-weight: 700; font-variant-numeric: tabular-nums; }
.hud-stairs { font-size: clamp(0.75rem, 2.6vw, 0.95rem); white-space: nowrap; margin-top: 0.2rem; color: #ffd27a; }
/* The Player's Weapon is lost (docs/plans/disarm.md): over the banner, clear of the touch controls. */
.hud-disarmed { position: absolute; top: 23%; left: 0; right: 0; padding: 0 0.6rem; text-align: center; font-size: clamp(1rem, 4.2vw, 1.3rem); color: #ffd76a; text-shadow: var(--px) var(--px) 0 #000; }
.hud-disarmed[hidden] { display: none; }
/* A phone: the Floor line (with its XP) wraps under itself rather than running off the screen. */
@media (max-width: 640px) { .hud-centre { flex: 1 1 0; min-width: 0; } .hud-score { white-space: normal; } }
.hud-banner { position: absolute; top: 30%; left: 0; right: 0; text-align: center; font-family: var(--font-display); font-size: 1.8rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
  text-shadow: calc(var(--px) * 2) calc(var(--px) * 2) 0 #000; opacity: 0; transition: opacity 250ms steps(3, end); }
.hud-banner.visible { opacity: 1; }
/* A line under the banner (a Floor's prisoner): flashes 3 times, then stays as long as the banner. */
.hud-banner-flash { margin-top: 0.4em; font-size: 1.1rem; color: #ffd76a; animation: hud-banner-flash 0.5s linear 3; }
@keyframes hud-banner-flash { 0%, 49.9% { opacity: 0; } 50%, 100% { opacity: 1; } }
.hud-bar.refill { box-shadow: 0 0 0 var(--px) #fff; border-color: #fff; }
.hud-bar.refill .hud-fill { transition: none steps(4, end); }
.hud-results { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); min-width: 16rem; padding: 1.2rem 1.6rem;
  background: var(--panel); border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2), calc(var(--px) * 3) calc(var(--px) * 3) 0 #000; text-align: center; }
.hud-results { max-height: 90vh; max-width: 92vw; overflow-y: auto; box-sizing: border-box; }
.hud-results[hidden] { display: none; }
.hud-results-title { font-family: var(--font-display); font-size: 1.5rem; font-weight: 700; text-transform: uppercase; margin-bottom: 0.6rem; }
.hud-results-title.victory { color: #ffd56a; }
.hud-results-title.defeat { color: #ff7a6a; }
.hud-results-row { display: flex; justify-content: space-between; gap: 2rem; font-size: 1.4rem; padding: 0.1rem 0; }
.hud-results-row b { font-variant-numeric: tabular-nums; }
.hud-descent { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); min-width: 20rem; max-width: 92vw; box-sizing: border-box; padding: 1.2rem 1.6rem; color: #f3e6c8; text-align: center; }
.hud-descent[hidden] { display: none; }
.hud-descent-next { margin-top: 0.9rem; font-size: 1.04rem; opacity: 0.7; }
.hud-descent-track { margin: 0.4rem auto 0; width: min(360px, 70vw); height: 14px; background: #000; border: 2px solid #f3e6c8; overflow: hidden; }
.hud-descent-fill { width: 0%; height: 100%; background: repeating-linear-gradient(90deg, #f2b632 0 6px, #0d0a14 6px 8px); }
.hud-results-table { margin-top: 0.7rem; padding-top: 0.5rem; border-top: var(--px) solid #fff3; width: 100%; border-collapse: collapse; font-size: 1.04rem; }
.hud-results-table th { font-weight: 400; opacity: 0.7; padding: 0 0.4rem; text-align: right; vertical-align: bottom; }
.hud-results-table td { padding: 0.1rem 0.4rem; text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; }
.hud-results-table th:first-child, .hud-results-table td:first-child { text-align: left; font-weight: 400; }
.hud-build { margin-top: 0.7rem; padding-top: 0.5rem; border-top: var(--px) solid #fff3; }
.hud-build-who { font-size: 1.04rem; opacity: 0.7; }
.hud-build-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.2rem 0.8rem; margin-top: 0.2rem; }
.hud-build-item { display: inline-flex; align-items: center; gap: 0.3rem; font-size: 1.3rem; }
.hud-build-item i { display: inline-block; width: 1.6rem; height: 1.6rem; }
.hud-build-item.carried { font-size: 0.98rem; opacity: 0.75; }
.hud-build-item.upgrade { font-size: 1.04rem; color: var(--gold-2, #ffd56a); }
.hud-build-item.upgrade i { width: 1.3rem; height: 1.3rem; }
.hud-build-xp { margin-top: 0.2rem; font-size: 1.04rem; opacity: 0.8; }
.hud-build-item.carried i { width: 1.1rem; height: 1.1rem; }
.hud-results-note { margin: 0.8rem 0 0; font-size: 1.17rem; opacity: 0.85; max-width: 18rem; }
.hud-menu { pointer-events: auto; position: absolute; left: 50%; bottom: max(0.8rem, env(safe-area-inset-bottom)); transform: translateX(-50%);
  width: 2.4rem; height: 2.4rem; font-size: 1.4rem; color: #fff; background: var(--panel-2); border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} opacity: 0.85; }
.hud-menu:hover { opacity: 1; }
@media (pointer: fine) { .hud-menu { top: 0.6rem; bottom: auto; left: auto; right: 0.6rem; transform: none; width: 2rem; height: 2rem; font-size: 1.23rem; } .hud-stats, .hud-dev { right: 3rem; } /* The enemies' bars keep clear of the button and the counter. */ .hud-side-1 { margin-top: 1rem; padding-right: 2.4rem; box-sizing: border-box; } }
.hud-crosshair { position: absolute; top: 50%; left: 50%; width: var(--px); height: var(--px); margin: calc(var(--px) * -0.5) 0 0 calc(var(--px) * -0.5); background: #fff; box-shadow: 0 0 0 var(--px) #000; }
.hud-crosshair i { display: none; position: absolute; background: #fff; box-shadow: 0 0 0 var(--px) #000; --gap: calc(var(--px) * 3); --arm: calc(var(--px) * 5); }
.hud-crosshair.aiming { background: transparent; box-shadow: none; }
.hud-crosshair.aiming i { display: block; }
.hud-crosshair .l, .hud-crosshair .r { top: 0; height: 100%; width: var(--arm); }
.hud-crosshair .u, .hud-crosshair .d { left: 0; width: 100%; height: var(--arm); }
.hud-crosshair .l { right: calc(100% + var(--gap)); }
.hud-crosshair .r { left: calc(100% + var(--gap)); }
.hud-crosshair .u { bottom: calc(100% + var(--gap)); }
.hud-crosshair .d { top: calc(100% + var(--gap)); }
.hud-letterbox { position: absolute; left: 0; right: 0; height: 11vh; background: #000; transform: scaleY(0); transition: transform 350ms steps(4, end); }
.hud-letterbox-0 { top: 0; transform-origin: top; }
.hud-letterbox-1 { bottom: 0; transform-origin: bottom; }
.hud-cinematic .hud-letterbox { transform: scaleY(1); }
.hud-top, .hud-crosshair, .hud-disarmed { transition: opacity 250ms steps(4, end); }
.hud-cinematic .hud-top, .hud-cinematic .hud-crosshair, .hud-cinematic .hud-disarmed { opacity: 0; }
.hud-fade { position: absolute; inset: 0; background: #000; opacity: 0; }
.hud-doors { position: absolute; inset: 0; overflow: hidden; transition: opacity 250ms steps(4, end); }
.hud-cinematic .hud-doors { opacity: 0; }
.hud-door { position: absolute; left: 0; top: 0; padding: 0.05rem 0.5rem; white-space: nowrap; font-size: 1.25rem; background: #0d0a14; border: var(--px) solid #fff4; text-shadow: var(--px) var(--px) 0 #000; opacity: 0.6; }
.hud-door.open { opacity: 1; border-color: #ffd56acc; }
.hud-door[hidden] { display: none; }
.hud-pickup { opacity: 1; border-color: #9fd0ffcc; }
.hud-pickup.relic { border-color: #ffb0f0cc; }
.hud-pickup { text-align: center; }
.hud-pickup .special-line { margin: 0.15rem 0; text-align: left; }
.hud-pickup-info { margin-top: 0.1rem; font-size: 0.85rem; line-height: 1.2; color: #e8e0cc; white-space: normal; width: max-content; max-width: 16rem; }
.touch { position: fixed; inset: 0; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  color: #fff; --pad: clamp(84px, 24vmin, 132px); --edge: max(18px, env(safe-area-inset-right));
  --base: max(18px, env(safe-area-inset-bottom)); }
.touch[hidden] { display: none; }
.touch-stick { position: absolute; width: 112px; height: 112px; margin: -56px 0 0 -56px;
  left: calc(max(18px, env(safe-area-inset-left)) + 56px); top: calc(100% - var(--base) - 56px);
  background: #0d0a1480; border: calc(var(--px) * 2) solid #ffffff60; opacity: 0.7; pointer-events: none; clip-path: polygon(25% 0, 75% 0, 100% 25%, 100% 75%, 75% 100%, 25% 100%, 0 75%, 0 25%); }
.touch-stick.active { opacity: 1; }
.touch-stick-knob { position: absolute; left: 50%; top: 50%; width: 48px; height: 48px; margin: -24px 0 0 -24px; background: #f3e6c8c0; clip-path: polygon(25% 0, 75% 0, 100% 25%, 100% 75%, 75% 100%, 25% 100%, 0 75%, 0 25%); }
.touch-pad { position: absolute; width: var(--pad); height: var(--pad); display: flex; flex-direction: column;
  align-items: center; justify-content: center; border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 #ffffff60, inset calc(var(--px) * -1) calc(var(--px) * -1) 0 #0006;
  clip-path: polygon(15% 0, 85% 0, 100% 15%, 100% 85%, 85% 100%, 15% 100%, 0 85%, 0 15%); text-shadow: var(--px) var(--px) 0 #000; }
.touch-pad-arrow { font-size: 2rem; line-height: 1; min-height: 2rem; }
.touch-pad-label { font-family: var(--font-display); font-size: 0.6rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
.touch-attack { right: var(--edge); bottom: var(--base); background: #d9a22a; }
.touch-block { right: calc(var(--edge) + var(--pad) * 0.95); bottom: calc(var(--base) + var(--pad) * 0.85);
  width: calc(var(--pad) * 0.78); height: calc(var(--pad) * 0.78); background: #3a72b0; }
.touch-jump { right: calc(var(--edge) + var(--pad) * 1.15); bottom: var(--base);
  width: calc(var(--pad) * 0.62); height: calc(var(--pad) * 0.62); background: #7a7a30; }
.touch-throw { right: calc(var(--edge) + var(--pad) * 1.15); bottom: calc(var(--base) + var(--pad) * 0.62 + 14px);
  width: calc(var(--pad) * 0.62); height: calc(var(--pad) * 0.62); background: #6a4e98; }
.touch-sheathe { right: calc(var(--edge) + var(--pad) * 1.15 + var(--pad) * 0.62 + 14px); bottom: var(--base);
  width: calc(var(--pad) * 0.62); height: calc(var(--pad) * 0.62); background: #2f6a5a; }
.touch-sheathe .touch-pad-label { font-size: 0.86rem; letter-spacing: 0.02em; }
.touch-pad.active { filter: brightness(1.4); }
@media (orientation: portrait) {
  .touch { --pad: clamp(84px, 27vw, 128px); }
  .touch-block { right: var(--edge); bottom: calc(var(--base) + var(--pad) + 16px); }
  .touch-jump { right: calc(var(--edge) + var(--pad) + 16px); bottom: var(--base); }
  .touch-throw { right: calc(var(--edge) + var(--pad) + 16px); bottom: calc(var(--base) + var(--pad) * 0.62 + 14px); }
  .touch-sheathe { right: calc(var(--edge) + var(--pad) + 16px); bottom: calc(var(--base) + var(--pad) * 1.24 + 28px); }
}
`;

let injected = false;

/** Add the HUD and menu styles to the page once. */
export function ensurePlayStyles(): void {
  if (injected) return;
  injected = true;
  const style = document.createElement('style');
  style.textContent = PIXEL_CSS + CURSOR_CSS + CSS + MENU_CSS + FLOOR_MAP_CSS + INVENTORY_CSS + BATTLE_HUD_CSS + CHARGE_RING_CSS + TROOP_CHOICE_CSS + PLAYER_TAGS_CSS + DAMAGE_NUMBERS_CSS + SPOTTED_MARKS_CSS + GRADE_CSS;
  document.head.append(style);
}

/**
 * The inventory screen (docs/plans/delver.md, "The inventory"): a modal over the HUD, opened by `I`. It draws `inventoryView` and nothing else. Each
 * slot shows its item's icon and name; hovering an item shows what it is and does next to the cursor. An item is moved by dragging it with the mouse
 * to another slot (swapping with what is there), to the Drop slot (onto the floor) or to the Destroy slot (gone, for XP): the drag only hands an
 * `InventoryPlace` to `onPlace`, which sets the Local Controller's `place` for one Tick (`LocalController.inventoryPlace`). A right-click on a Consumable
 * in the belt or the bag hands its slot to `onUse` (the Local Controller's `use`). It never changes the Match.
 * While an item is dragged, the slots the Simulation would take it to (`canPlace`) light up and the others dim.
 *
 * DOM (for scripts): `.inv-screen` the modal (`hidden` while closed), `.inv-close`, `.inv-status` the reason nothing equipped can change, `.inv-slot` each
 * slot with `data-kind` (`weapon`, `relic`, `throwable`, `belt` or `bag`) and `data-slot`, `.filled` when it holds an item (`.inv-item`, with
 * `data-name`), `.inv-bin` the Drop and Destroy slots (`data-bin`), `.inv-tip` the hover tooltip and `.inv-ghost` the item under the cursor in a drag.
 * The Upgrades tab (docs/plans/delver-xp.md): `.inv-tab` the two tabs (`data-tab` `items` or `upgrades`, the shown one `aria-selected`), `.inv-xp` the XP
 * balance, `.inv-upgrade` each row with `data-upgrade` (its index), and in it `.inv-buy`, which hands the index to `onBuy` (the Local Controller's `buy`).
 * The Combine slot: `.inv-combine`, its two `.inv-cslot` (`data-combine` 0 and 1, `.filled` when an item is put there), `.inv-combine-go` the button, which
 * starts the forge, and `.inv-combine-why` why it is greyed. An item dragged to a Combine slot stays in its
 * own slot (marked `.staged`); a click on a filled Combine slot empties it. With both filled and the Simulation willing, the box is `.armed`.
 * Pressing the button pours one potion into another at once (`Pour`), or starts the forge over the panel (`ForgeShow`, `.inv-forge-box`): three hammer strikes to time with a click or Space, after which
 * the slots go to `onCombine` with whether one was missed. Two Weapons of different Specials first ask which to keep (`.inv-choice` over the screen: an
 * `.inv-choice-pick` each, `data-special` `a` or `b`, and `.inv-choice-cancel`), and `onCombine` gets that too. The inventory is not drawn again until the forge has revealed the result; the made item's slot is then `.fresh` for a moment.
 *
 * The AI allies (docs/plans/ally-inventory.md): `.inv-who`, a row of tabs (`.inv-who-tab`, `data-who` `me` or the ally's Fighter index, the shown one
 * `aria-selected`), only while there are any. An ally's Items tab shows its slots (each with `data-of`, its Fighter index) beside the player's own belt and
 * bag, and an item is dragged between them; a right-click on its Weapon slot has it take that Weapon in hand (`onAllyWield`). Its Upgrades tab buys its ranks.
 *
 * Whose slots are whose: every slot stands in an `.inv-zone`, a titled box, `.mine` (leather brown, gold edge) or `.theirs` (teal), the same colours as the
 * `.inv-who` tabs; `.target` while the item dragged may go across to it. Relics: an empty equipped slot shows a faint picture of what it takes; while a Relic lies in the
 * bag and a Relic slot is empty (`relicWaits`), the empty ones pulse (`.wanted`) and the status line says so (`.hint`). A carried item with an empty slot to
 * go to has an `.inv-equip` button under it, which moves it there as a drag would.
 */
import type { Activity } from '../net';
import type { FighterState, InventoryCombine, InventoryPlace, InventoryRef, InventoryTarget, ItemCombinedEvent } from '../sim';
import { destroyXp, type Grade, type TuningData } from '../tuning';
import { gradeBadgeEl, setGrade } from './gradeLook';
import { iconSpan } from './dom';
import { relicIcon, specialIcon, throwableIcon, weaponIcon } from './icons';
import { canPlaceFor, placeForRefusal, waitsToPlace, type AllyView } from './allyView';
import { TRAIT_LINE, canStageCombine, combineLock, combineNote, inventoryLock, stageRefusal, combineOutcome, type CombineOutcome, specialOptions, freeSlotFor, relicWaits, inventoryView, inventoryViewKey, upgradesView, upgradesViewKey, type ActionView, type SpecialOption, type DelverContext, type InventoryView, type ItemView, type SlotView, type UpgradesView, type UpgradeView } from './inventoryView';
import { characterSheet, characterSheetKey, type StatView } from './characterSheet';
import { cursor } from './cursors';
import { namedItemSound, type ItemSound, type UiSound } from '../audio/ui';
import { FORGE_CSS, ForgeShow, type ForgeEffects, type ForgeEnd } from './forgeShow';

/** How long (ms) a change to an ally waits for a move to end before it is given up. */
const WAIT_MS = 6000;
/** How far (px) the mouse moves with its button down before a press becomes a drag. */
const DRAG_PX = 4;
/** Where the tooltip sits from the cursor (px). */
const TIP_OFFSET = 16;

/** The screen's tabs: the items held, and the Upgrades bought with XP. */
export type InventoryTab = 'items' | 'upgrades';

/** The screen's styles (added with the HUD's, `ensurePlayStyles`). */
export const INVENTORY_CSS = `
.inv-toggle { display: none; pointer-events: auto; position: absolute; right: calc(50% + 1.6rem); bottom: max(0.8rem, env(safe-area-inset-bottom));
  height: 2.4rem; padding: 0 0.8rem; font: 1.3rem var(--font-body); color: #fff; background: var(--panel-2); border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} opacity: 0.85; }
@media (pointer: coarse) { .inv-toggle { display: block; } }
.inv-screen { position: absolute; inset: 0; pointer-events: auto; display: flex; align-items: center; justify-content: center; background: #0d0a14e0; }
.inv-screen[hidden] { display: none; }
.inv-panel { box-sizing: border-box; width: min(74rem, 100%); max-height: 100%; overflow-y: auto; padding: 0.8rem 1rem; background: var(--panel); color: #fff;
  --slot: 5.8rem; --mine: #33231a; --mine-2: #4a3322; --mine-line: #d09a3c; --theirs: #10333a; --theirs-2: #1a4a52; --theirs-line: #43c6bd;
  border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2), calc(var(--px) * 3) calc(var(--px) * 3) 0 #000; font: 1.3rem/1.15 var(--font-body); }
.inv-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.inv-title { margin: 0; font-family: var(--font-display); font-size: 0.9rem; text-transform: uppercase; color: var(--gold-2); }
.inv-close { min-width: 2.4rem; height: 2.4rem; font-size: 1.3rem; color: #fff; background: var(--panel-2); border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} }
.inv-status { min-height: 1.3rem; margin: 0.3rem 0; color: #ffb060; font-weight: 700; }
.inv-section { margin: 0.5rem 0 0.25rem; font-family: var(--font-display); font-size: 0.55rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.inv-status.hint { color: var(--gold-2); }
.inv-body { display: flex; flex-wrap: wrap; gap: 0.8rem; align-items: stretch; }
/* A box of slots that are one Fighter's: brown and gold the player's, teal an AI ally's. */
.inv-zone { box-sizing: border-box; padding: 0 0.7rem 0.7rem; border: calc(var(--px) * 2) solid var(--zone-line); background: var(--zone); --muted: #cdbf9f; }
.inv-zone.mine { --zone: var(--mine); --zone-2: var(--mine-2); --zone-line: var(--mine-line); }
.inv-zone.mine.inv-carried { --zone: #261c17; --zone-2: #382820; --zone-line: #7d6034; }
.inv-zone.theirs { --zone: var(--theirs); --zone-2: var(--theirs-2); --zone-line: var(--theirs-line); --muted: #a5d3cf; }
.inv-zone-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 0.8rem; margin: 0 -0.7rem 0.4rem; padding: 0.3rem 0.7rem; background: var(--zone-2); border-bottom: var(--px) solid var(--zone-line); }
.inv-zone-title { margin: 0; font-family: var(--font-display); font-size: 0.8rem; text-transform: uppercase; color: #fff; }
.inv-zone-note { font-size: 1.05rem; color: var(--muted); }
.inv-screen.dragging .inv-zone.target { border-color: #8fe07a; }
.inv-screen.dragging .inv-zone.target .inv-zone-note { color: #b6f5a4; }
.inv-zone .inv-slot.filled { background: var(--zone-2); }
.inv-equipped { flex: none; }
.inv-carried { flex: 1; min-width: 0; }
.inv-row { display: grid; grid-template-columns: repeat(3, var(--slot)); gap: 0.4rem; }
.inv-bag { display: grid; grid-template-columns: repeat(4, var(--slot)); gap: 0.4rem; }
.inv-cell { display: flex; flex-direction: column; align-items: center; gap: 0.15rem; }
.inv-caption { max-width: var(--slot); font-size: 0.95rem; line-height: 1.1; text-align: center; opacity: 0.6; }
.inv-caption .inv-hand { color: #ffd56a; }
.inv-slot { box-sizing: border-box; position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.15rem;
  width: var(--slot); height: var(--slot); padding: 0.25rem; border: calc(var(--px) * 2) solid #000; background: #0d0a14; box-shadow: inset var(--px) var(--px) 0 var(--line-2); user-select: none; }
.inv-slot.filled { background: var(--panel-2); ${cursor('grab')} }
.inv-slot.marked { border-color: #ffd56a; }
.inv-caption.on { color: #8fe07a; opacity: 1; }
/* An empty equipped slot: a faint picture of what it takes. */
.inv-ghosted .inv-icon { opacity: 0.22; filter: grayscale(1); }
.inv-ghosted .inv-take { font-size: 0.9rem; line-height: 1; text-align: center; opacity: 0.6; pointer-events: none; }
.inv-slot.wanted { border-color: var(--gold-2); animation: inv-wanted 0.8s steps(4, end) infinite alternate; }
.inv-slot.wanted .inv-icon { opacity: 0.5; }
.inv-slot.wanted .inv-take { color: var(--gold-2); opacity: 1; }
.inv-screen.dragging .inv-slot.wanted { animation: none; }
@keyframes inv-wanted { from { background: #0d0a14; } to { background: #5c451b; } }
.inv-equip { width: var(--slot); padding: 0.05rem 0; font: 1.1rem var(--font-body); color: #1b1208; background: var(--gold-2); border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 #fff8; ${cursor('click')} }
.inv-equip:hover, .inv-equip:focus-visible { background: #fff0b8; outline: none; }
.inv-slot .inv-icon { width: 2.4rem; height: 2.4rem; pointer-events: none; }
.inv-slot .inv-name { max-width: 100%; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; text-align: center; overflow-wrap: anywhere; font-size: 0.95rem; line-height: 1.05; pointer-events: none; }
.inv-slot .inv-enchants { position: absolute; top: 0.1rem; right: 0.2rem; white-space: nowrap; font-size: 0.8rem; letter-spacing: 0.05rem; color: #c79bff; text-shadow: 0 0 0.3rem #9a5cff; pointer-events: none; }
.inv-bins { display: flex; gap: 0.6rem; margin-top: 0.8rem; }
.inv-bin { box-sizing: border-box; flex: 1; height: 3.4rem; display: flex; flex-direction: column; align-items: center; justify-content: center; border: calc(var(--px) * 2) dashed var(--line); font-size: 1.15rem; opacity: 0.75; user-select: none; }
.inv-bin small { font-size: 0.95rem; opacity: 0.8; }
.inv-bin[data-bin="destroy"] { color: #ff9a8a; }
.inv-combine { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.6rem; padding: 0.4rem; border: calc(var(--px) * 2) dashed var(--line); }
.inv-combine .inv-plus { font-size: 1.6rem; opacity: 0.7; }
.inv-cslot { box-sizing: border-box; position: relative; flex: none; width: 3.8rem; height: 3.8rem; display: flex; align-items: center; justify-content: center; border: calc(var(--px) * 2) solid #000; background: #0d0a14; user-select: none; }
.inv-cslot.filled { background: var(--panel-2); ${cursor('click')} }
.inv-cslot .inv-icon { pointer-events: none; }
.inv-combine-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.2rem; }
.inv-combine-go { min-height: 2.4rem; padding: 0.2rem 0.5rem; font: 1.15rem var(--font-body); color: #fff; background: #5a4a1a; border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 #fff3; ${cursor('click')} }
.inv-combine-go:disabled { ${cursor('no')} background: #0d0a14; opacity: 0.55; }
.inv-combine-why { font-size: 0.95rem; color: #ffb060; min-height: 1rem; }
.inv-combine-why.risk { color: var(--muted); }
.inv-combine-why.risk.danger { color: #ff7a5a; }
.inv-slot.staged { border-color: #ffd56a; border-style: dashed; }
.inv-screen.dragging .inv-slot, .inv-screen.dragging .inv-bin { transition: opacity 80ms; }
/* The Combine slot's juice: an item put in pops, one refused shakes, a ready pair sparks and the button shimmers in the made item's colour. */
.inv-cslot.pop .inv-icon { animation: inv-pop 260ms cubic-bezier(0.2, 1.8, 0.4, 1); }
.inv-cslot.reject { animation: inv-reject 300ms ease-out; border-color: #ff5a3d; }
.inv-combine.armed { border-style: solid; border-color: #8a6a2a; }
.inv-combine.armed .inv-plus { color: #ffd56a; opacity: 1; text-shadow: 0 0 0.4rem #ffb347; animation: inv-spark 0.9s ease-in-out infinite alternate; }
.inv-combine.armed .inv-combine-go { position: relative; overflow: hidden; background: #7a5a1a; }
.inv-combine.armed .inv-combine-go.graded { color: #fff; box-shadow: inset var(--px) var(--px) 0 #fff3, 0 0 0.45rem var(--grade-colour); }
.inv-combine.armed .inv-combine-go.enchant { box-shadow: inset var(--px) var(--px) 0 #fff3, 0 0 0.4rem #c79bff; }
.inv-combine.armed .inv-combine-go::after { content: ''; position: absolute; top: 0; bottom: 0; left: -40%; width: 30%; pointer-events: none;
  background: linear-gradient(100deg, transparent, #fff5, transparent); animation: inv-shimmer 2.2s ease-in-out infinite; }
.inv-combine.armed:has(.inv-combine-go:hover) .inv-cslot .inv-icon { animation: inv-tremble 110ms linear infinite; }
.inv-slot.fresh { animation: inv-fresh 1.4s ease-out; }
.inv-slot.fresh .inv-icon { animation: inv-pop 420ms cubic-bezier(0.2, 1.8, 0.4, 1); }
@keyframes inv-pop { from { transform: scale(0.4); } to { transform: scale(1); } }
@keyframes inv-reject { 0%, 100% { transform: translateX(0); } 20% { transform: translateX(-0.3rem); } 40% { transform: translateX(0.3rem); } 60% { transform: translateX(-0.2rem); } 80% { transform: translateX(0.1rem); } }
@keyframes inv-spark { from { transform: scale(1) rotate(0deg); } to { transform: scale(1.25) rotate(90deg); } }
@keyframes inv-shimmer { 0% { left: -40%; } 60%, 100% { left: 130%; } }
@keyframes inv-tremble { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(0.05rem, -0.05rem); } 50% { transform: translate(-0.05rem, 0.05rem); } 75% { transform: translate(0.05rem, 0.05rem); } }
@keyframes inv-fresh { 0% { box-shadow: 0 0 0 0 var(--forge-colour, #ffd56a), inset 0 0 1.2rem var(--forge-colour, #ffd56a); }
  100% { box-shadow: 0 0 0 0.9rem transparent, inset 0 0 0 transparent; } }
@media (prefers-reduced-motion: reduce) {
  .inv-slot.wanted, .inv-cslot.pop .inv-icon, .inv-cslot.reject, .inv-combine.armed .inv-plus, .inv-combine.armed .inv-combine-go::after, .inv-combine.armed:has(.inv-combine-go:hover) .inv-cslot .inv-icon, .inv-slot.fresh .inv-icon { animation: none; }
}
${FORGE_CSS}
.inv-choice { position: absolute; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center; padding: 0.6rem; background: #0d0a14b0; }
.inv-choice-box { box-sizing: border-box; width: min(40rem, 100%); max-height: 100%; overflow-y: auto; padding: 0.9rem 1rem; background: var(--panel); color: #fff; font: 1.2rem/1.2 var(--font-body);
  border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2), calc(var(--px) * 3) calc(var(--px) * 3) 0 #000; }
.inv-choice-title { margin: 0 0 0.3rem; font-family: var(--font-display); font-size: 0.8rem; text-transform: uppercase; color: var(--gold-2); }
.inv-choice-picks { display: flex; flex-wrap: wrap; gap: 0.6rem; margin: 0.7rem 0; }
.inv-choice-pick { flex: 1 1 14rem; display: flex; flex-direction: column; gap: 0.3rem; padding: 0.7rem; text-align: left; font: 1.15rem/1.2 var(--font-body); color: #fff; background: var(--panel-2); border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} }
.inv-choice-pick:hover, .inv-choice-pick:focus-visible { border-color: #ffd56a; outline: none; }
.inv-choice-name { display: flex; align-items: center; gap: 0.5rem; font-size: 1.4rem; color: var(--gold-2); }
.inv-choice-name .special-icon { width: 3rem; height: 3rem; }
.inv-choice-from { font-size: 1rem; color: var(--muted); }
.inv-choice-cancel { min-height: 2.4rem; padding: 0.2rem 0.9rem; font: 1.15rem var(--font-body); color: #fff; background: #0d0a14; border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} }
.inv-screen.dragging .no-drop { opacity: 0.3; }
.inv-screen.dragging .can-drop { border-color: #8fe07a; border-style: solid; opacity: 1; }
.inv-screen.dragging .can-drop.hover { background: #2f5a2a; }
/* Carrying an item: the fist everywhere, the red sign where it can't go, the fist and cross over the Destroy bin it may go to. */
.inv-screen.dragging, .inv-screen.dragging * { ${cursor('drag', true)} }
.inv-screen.dragging .no-drop, .inv-screen.dragging .no-drop * { ${cursor('no', true)} }
.inv-screen.dragging .inv-bin[data-bin='destroy'].can-drop, .inv-screen.dragging .inv-bin[data-bin='destroy'].can-drop * { ${cursor('destroy', true)} }
.inv-slot.source { opacity: 0.35; }
.inv-ghost { position: fixed; z-index: 30; width: 3rem; height: 3rem; pointer-events: none; transform: translate(-50%, -50%); filter: drop-shadow(0 0.2rem 0.2rem #000); }
.inv-tip { position: fixed; z-index: 31; max-width: 22rem; padding: 0.45rem 0.6rem; pointer-events: none; background: var(--panel); color: #fff; font: 1.15rem/1.2 var(--font-body);
  border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2), calc(var(--px) * 2) calc(var(--px) * 2) 0 #000; }
.inv-tip[hidden] { display: none; }
.inv-tip-name { font-size: 1.3rem; }
.inv-tip-line { opacity: 0.85; }
.inv-tip-line + .inv-tip-line { margin-top: 0.15rem; }
.inv-icon { flex: none; width: 2.4rem; height: 2.4rem; }
.inv-text { display: flex; flex-direction: column; min-width: 0; }
.inv-name { font-size: 1.35rem; }
.inv-words, .inv-note { font-size: 1.1rem; opacity: 0.8; }
.inv-note { color: #ffb060; opacity: 1; }
.inv-layout { display: flex; flex-wrap: wrap; gap: 1rem 1.2rem; align-items: flex-start; }
.inv-main { flex: 1 1 44rem; min-width: 0; }
.inv-sheet { flex: 0 0 15rem; box-sizing: border-box; align-self: stretch; padding: 0 1.1rem 0 0; border-right: var(--px) solid #fff3; }
.inv-sheet .inv-section { margin-top: 0.2rem; }
.inv-stat { display: flex; align-items: baseline; justify-content: space-between; gap: 0.6rem; padding: 0.22rem 0.3rem; border-bottom: var(--px) dotted #fff2; }
.inv-stat:hover { background: var(--panel-2); }
.inv-stat-name { font-size: 1.15rem; color: var(--muted); }
.inv-stat-value { flex: none; font-size: 1.4rem; color: var(--gold-2); font-variant-numeric: tabular-nums; text-align: right; }
.inv-stat:hover .inv-stat-name { color: var(--text); }
/* Too narrow for the sheet beside the slots (the panel's full width): it goes on top, its rows in as many columns as fit. */
@media (max-width: 70rem) {
  .inv-sheet { flex-basis: 100%; align-self: auto; padding: 0 0 0.4rem; border-right: 0; border-bottom: var(--px) solid #fff3; display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); column-gap: 1rem; }
  .inv-sheet .inv-section { grid-column: 1 / -1; }
}
.inv-help { margin: 0.6rem 0 0; font-size: 1.05rem; opacity: 0.6; }
.inv-panel { overscroll-behavior: contain; touch-action: pan-y; }
.inv-who { display: flex; flex-wrap: wrap; gap: 0.3rem; margin-top: 0.4rem; }
.inv-who-tab { min-height: 2.2rem; padding: 0.1rem 0.8rem; font: 1.15rem var(--font-body); color: #fff; background: #0d0a14; border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} opacity: 0.7; }
.inv-who-tab { border-bottom: calc(var(--px) * 2) solid var(--theirs-line); }
.inv-who-tab[data-who="me"] { border-bottom-color: var(--mine-line); }
.inv-who-tab[aria-selected="true"] { background: var(--theirs-2); opacity: 1; }
.inv-who-tab[data-who="me"][aria-selected="true"] { background: var(--mine-2); }
.inv-who-tab.fallen { text-decoration: line-through; }
.inv-ally-why { min-height: 1.2rem; margin-top: 0.1rem; font-size: 1.1rem; }
.inv-ally-why + .inv-help { margin-top: 0; }
.inv-trade + .inv-bins { margin-top: 0.5rem; }
.inv-zone .inv-bin, .inv-zone .inv-combine:not(.armed) { border-color: var(--zone-line); }
/* An ally's Items tab: the player's box and the ally's side by side, with smaller slots so both fit; one over the other on a narrow screen. */
.inv-trade { --slot: 5.2rem; }
.inv-trade .inv-slot .inv-name { font-size: 0.88rem; }
.inv-trade .inv-theirs { flex: 1; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 0 1rem; }
.inv-trade .inv-theirs .inv-zone-head { flex: 1 0 100%; }
.inv-trade .inv-side { flex: 1; }
.inv-trade .inv-stats { display: grid; grid-template-columns: repeat(2, 1fr); column-gap: 0.8rem; }
.inv-trade .inv-stat { padding: 0.1rem 0.2rem; }
.inv-trade .inv-stat-name { font-size: 1rem; line-height: 1; }
.inv-trade .inv-stat-value { font-size: 1.15rem; }
.inv-tabs { display: flex; gap: 0.3rem; margin-top: 0.4rem; }
.inv-tab { flex: 1; height: 2.4rem; font: 1.2rem var(--font-body); color: #fff; background: #0d0a14; border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} opacity: 0.7; }
.inv-tab[aria-selected="true"] { background: var(--panel-2); color: var(--gold-2); opacity: 1; }
.inv-zone .inv-upgrade { background: var(--zone-2); }
.inv-xp { margin: 0.4rem 0 0.2rem; font-size: 1.5rem; color: var(--gold-2); font-variant-numeric: tabular-nums; }
.inv-upgrades { display: flex; flex-direction: column; gap: 0.4rem; }
.inv-upgrade { display: flex; align-items: center; gap: 0.5rem; padding: 0.35rem 0.5rem; border: var(--px) solid #000; background: var(--panel-2); }
.inv-upgrade.maxed { border-color: #ffd56a; }
.inv-upgrade .inv-text { flex: 1; }
.inv-rank { margin-left: 0.5rem; color: #ffd56a; font-size: 1.1rem; font-variant-numeric: tabular-nums; }
.inv-next { font-size: 1.1rem; }
.inv-buy { flex: none; min-width: 5.6rem; min-height: 2.6rem; padding: 0.2rem 0.5rem; font: 1.15rem var(--font-body); color: #fff; background: #2f5a2a; border: var(--px) solid #000; box-shadow: inset var(--px) var(--px) 0 #fff3; ${cursor('click')} }
.inv-buy:disabled { ${cursor('no')} background: #0d0a14; opacity: 0.55; }
.inv-buy small { display: block; font-size: 0.95rem; opacity: 0.85; }
/* A landscape phone is about 390 px high: a denser panel that fits (three columns, no help line), and it still scrolls if it must. */
@media (max-height: 480px) {
  .inv-panel { max-height: 100dvh; padding: 0.4rem 0.7rem; font-size: 1.04rem; line-height: 1.2; }
  .inv-title { font-size: 1.3rem; }
  .inv-close { min-width: 2rem; height: 2rem; }
  .inv-status { min-height: 0; margin: 0.1rem 0; }
  .inv-status:empty { display: none; }
  .inv-stat { padding: 0.08rem 0.2rem; }
  .inv-stat-name { font-size: 0.92rem; }
  .inv-stat-value { font-size: 1.05rem; }
  .inv-help { display: none; }
  .inv-tab { height: 2rem; font-size: 1rem; }
  .inv-xp { margin: 0.2rem 0; font-size: 1.15rem; }
  .inv-upgrades { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0.3rem; }
  .inv-upgrade { gap: 0.35rem; padding: 0.2rem 0.35rem; }
  .inv-next, .inv-rank { font-size: 0.88rem; }
  .inv-buy { min-width: 4.2rem; min-height: 2rem; font-size: 0.95rem; }
  .inv-buy small { font-size: 0.8rem; }
}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export class InventoryScreen {
  /** Holds the screen and its touch button; append it to the HUD's root. */
  readonly root = el('div', 'inv');
  private readonly toggle = el('button', 'inv-toggle', 'Items');
  private readonly screen = el('div', 'inv-screen');
  private readonly panel = el('div', 'inv-panel');
  private readonly tip = el('div', 'inv-tip');
  /** Holds the forge, over the panel, while there is one. */
  private readonly forgeBox = el('div', 'inv-forge-box');
  private shown = '';
  private isOpen = false;
  private tabShown: InventoryTab = 'items';
  /** The AI ally whose inventory is shown (its Fighter index), or null: the player's own. */
  private who: number | null = null;
  /** A drop on an AI ally, or a Weapon for its hand, that waits for a move to end (`waitsToPlace`): sent once it may, given up at `until` (ms). */
  private waiting: { readonly item: ItemView; readonly until: number; readonly ready: () => boolean; readonly send: () => void } | null = null;
  /** What the last `update` drew from: `canPlaceFor` asks it while dragging. */
  private last: { readonly fighter: FighterState | undefined; readonly tuning: Parameters<typeof canPlaceFor>[1]; readonly delver: DelverContext | undefined; readonly allies: readonly AllyView[] } | null = null;
  /** The items drawn, by slot (`refKey`), for the tooltip and the drag. */
  private items = new Map<string, ItemView>();
  /** The character sheet's numbers drawn, by `stat:<key>`, for their tooltips (how each was reached). */
  private stats = new Map<string, StatView>();
  /** The item (or number) under the cursor, whose tooltip is shown. */
  private hovered: string | null = null;
  /** A press on an item that may become a drag, then the drag: its slot, its item, where the press was, and the item drawn under the cursor. */
  private press: { readonly ref: InventoryRef; readonly item: ItemView; readonly x: number; readonly y: number; ghost: HTMLElement | null } | null = null;
  /** The slots put in the two Combine slots (null: empty). Screen state only: the items stay where they are until the combine is sent. */
  private staged: [InventoryRef | null, InventoryRef | null] = [null, null];
  /** The Combine slot an item was just put in, popped on the next draw. */
  private popped: number | null = null;
  /** The pop-up asking which Special the Weapon made keeps, and the slots it asks about (as `combineKey` had them). */
  private choice: { readonly root: HTMLElement; readonly key: string } | null = null;
  /** The forge showing a combine (`ForgeShow`): while it runs, the inventory is not drawn again. */
  private forge: ForgeShow | null = null;
  /** What that forge is making, from which slots: should it change while the Player strikes, the forge goes cold (`forgeHolds`). */
  private forging: { readonly combine: InventoryCombine; readonly outcome: CombineOutcome } | null = null;
  /** The slot an item was just made in (`refKey`) and its colour, marked `.fresh` on the next draw. */
  private fresh: { readonly key: string; readonly colour: string } | null = null;

  /**
   * `onPlace`: an item was dragged somewhere the Simulation would take it. `onToggle`: the touch button or the close control was clicked (the game opens or
   * closes the screen). `onBuy`: an Upgrade's Buy was (its index, and the AI ally it is for, if one). `onAllyWield`: a Weapon in an ally's Weapon slot was right-clicked. `onUse`: a Consumable in the belt or the bag was right-clicked (its slot).
   * `onCombine`: the forge's hammer strikes on two items were all landed, or one `missed` (the Local Controller's `combine`). `forgeEffects`: the forge's sounds, and the
   * result's own sound and float once the forge has shown it (`holdsForge`).
   */
  constructor(
    private readonly onPlace: (place: InventoryPlace) => void,
    onToggle: () => void,
    private readonly onBuy: (upgrade: number, ally?: number) => void = () => undefined,
    private readonly onUse: (ref: InventoryRef) => void = () => undefined,
    private readonly onCombine: (combine: InventoryCombine) => void = () => undefined,
    private readonly forgeEffects: ForgeEffects = { cue: () => undefined, forged: () => undefined },
    private readonly sound: (ui: UiSound, item?: ItemSound) => void = () => undefined,
    private readonly onAllyWield: (slot: number, ally: number) => void = () => undefined,
  ) {
    this.toggle.type = 'button';
    this.toggle.title = 'Inventory (I)';
    this.toggle.setAttribute('aria-label', 'Inventory');
    this.toggle.addEventListener('click', onToggle);
    this.screen.hidden = true;
    this.screen.setAttribute('role', 'dialog');
    this.screen.setAttribute('aria-label', 'Inventory');
    this.tip.hidden = true;
    this.screen.append(this.panel, this.tip);
    // A click outside the panel closes it, as on the menu.
    this.screen.addEventListener('click', (e) => {
      if (e.target === this.screen && !this.forge) onToggle();
    });
    // A hammer strike: a press anywhere on the screen but its close control, or Space (which then is no Jump), timed by the press itself.
    this.screen.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !(e.target as Element).closest('.inv-close')) this.forge?.press(e.timeStamp);
    });
    addEventListener(
      'keydown',
      (e) => {
        if (e.code !== 'Space' || !this.forge) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) this.forge.press(e.timeStamp);
      },
      { capture: true },
    );
    this.panel.addEventListener('click', (e) => {
      const target = e.target as Element;
      if (target.closest('.inv-close')) onToggle();
      // While the forge runs, nothing else answers.
      if (this.forge) return;
      const who = target.closest<HTMLElement>('.inv-who-tab')?.dataset.who;
      if (who !== undefined) this.show(who === 'me' ? null : Number(who));
      const tab = target.closest<HTMLElement>('.inv-tab')?.dataset.tab;
      if ((tab === 'items' || tab === 'upgrades') && tab !== this.tab) {
        this.sound('tab');
        this.tab = tab;
      }
      const cslot = target.closest<HTMLElement>('.inv-cslot.filled');
      if (cslot) {
        this.sound('click');
        this.unstage(Number(cslot.dataset.combine));
      }
      if (target.closest('.inv-combine-go')) this.combine();
      const equip = target.closest<HTMLElement>('.inv-equip');
      if (equip) this.equip(equip);
    });
    this.panel.addEventListener('mousedown', (e) => this.mouseDown(e));
    this.panel.addEventListener('mouseover', (e) => this.hover(e));
    this.panel.addEventListener('contextmenu', (e) => this.rightClick(e));
    this.panel.addEventListener('mouseleave', () => this.hideTip());
    addEventListener('mousemove', (e) => this.mouseMove(e));
    addEventListener('mouseup', (e) => this.mouseUp(e));
    this.root.append(this.toggle, this.screen);
  }

  get open(): boolean {
    return this.isOpen;
  }

  set open(on: boolean) {
    if (on !== this.isOpen) this.sound(on ? 'open' : 'close');
    this.isOpen = on;
    this.screen.hidden = !on;
    this.shown = '';
    if (!on) {
      this.endChoice();
      this.stopForge();
      this.staged = [null, null];
      this.waiting = null;
      this.endDrag();
      this.hideTip();
    }
  }

  /** What the player is doing here, as the other Players' name tags tell it (`PlayerTags`); null while the screen is closed. */
  get activity(): Activity | null {
    if (!this.isOpen) return null;
    if (this.forge || this.choice) return 'Combining';
    if (this.tabShown === 'upgrades') return 'Upgrades';
    if (this.press?.ghost) return 'Moving';
    return this.staged.some((ref) => ref !== null) ? 'Combining' : 'Items';
  }

  /** The tab shown (the items, or the Upgrades); kept while the screen closes and opens again. */
  get tab(): InventoryTab {
    return this.tabShown;
  }

  set tab(tab: InventoryTab) {
    if (tab === this.tabShown) return;
    this.tabShown = tab;
    this.shown = '';
    this.endDrag();
    this.hideTip();
  }

  /** Show AI ally `who`'s inventory beside the player's, or (null) the player's own. */
  private show(who: number | null): void {
    if (who === this.who) return;
    this.sound('tab');
    this.who = who;
    this.waiting = null;
    this.endChoice();
    this.staged = [null, null];
    this.shown = '';
    this.endDrag();
    this.hideTip();
  }

  /** Draw the local Player's inventory, or that of the ally shown (every frame; the DOM is rebuilt only when the view changes, and a drag carries over a rebuild). */
  update(fighter: FighterState | undefined, tuning: Pick<TuningData, 'relics' | 'consumables' | 'forms' | 'dungeon' | 'dagger' | 'throwables' | 'giant' | 'weapons' | 'upgrades' | 'fighter' | 'kick' | 'punch'>, delver?: DelverContext, allies: readonly AllyView[] = []): void {
    if (!this.isOpen) return;
    this.last = { fighter, tuning, delver, allies };
    this.sendWaiting();
    // The forge holds the inventory as it was until it has shown the result.
    if (this.forge) {
      if (this.forge.striking && !this.forgeHolds()) this.forge.interrupt();
      return;
    }
    this.keepStaged();
    // An item moved, or the Fighter was hit: what the pop-up asks no longer stands.
    if (this.choice && this.choice.key !== this.choiceKey()) this.endChoice();
    // An ally gone (a Companion that fell, a Run over): back to the player's own.
    const ally = allies.find((a) => a.fighter === this.who);
    if (this.who !== null && !ally) {
      this.who = null;
      this.endDrag();
    }
    const upgrades = ally ? upgradesView(ally.state, tuning, ally.delver, fighter) : upgradesView(fighter, tuning, delver);
    // No Upgrades tab (outside a Run): the Items, whichever was open in the last Run.
    if (!upgrades) this.tab = 'items';
    const view = this.tabShown === 'items' ? inventoryView(fighter, tuning, delver) : null;
    const theirs = ally && this.tabShown === 'items' ? inventoryView(ally.state, tuning, ally.delver, ally.fighter) : null;
    const sheet = characterSheet(ally ? ally.state : fighter, tuning);
    const key = `${this.who ?? ''}|${allies.map((a) => `${a.fighter}${a.name}${a.state.death ? 'x' : ''}`).join()}|${inventoryViewKey(theirs)}\n${this.tabShown}\n${upgrades?.balance ?? ''}\n${characterSheetKey(sheet)}\n${this.tabShown === 'items' ? `${inventoryViewKey(view)}\n${this.combineKey()}` : upgradesViewKey(upgrades)}`;
    if (key === this.shown) return;
    this.shown = key;
    this.stats = new Map();
    const trade = theirs && view ? this.buildAlly(ally!, theirs, view, sheet) : null;
    this.panel.replaceChildren(...this.head(upgrades, ally?.name), ...(trade ?? this.withSheet(sheet, this.tabShown === 'upgrades' ? this.buildUpgrades(upgrades, ally?.name) : this.build(view), ally?.name)));
    // The item dragged is gone (used, or taken by the Simulation's own move): the drag ends; else its targets are marked afresh.
    if (this.press?.ghost) {
      const now = this.items.get(refKey(this.press.ref));
      if (!now || now.name !== this.press.item.name || now.grade !== this.press.item.grade) this.endDrag();
      else this.markTargets();
    }
    if (this.hovered && !this.showTip(this.hovered)) this.hideTip();
  }

  /**
   * `content` (a tab) with the character sheet on its left, on either tab: one number a row, its name and its value apart, each showing how it was
   * reached on hover. `content` alone when there is no sheet (no inventory).
   */
  private withSheet(sheet: readonly StatView[], content: HTMLElement[], name = 'Character'): HTMLElement[] {
    if (sheet.length === 0) return content;
    const aside = el('aside', 'inv-sheet');
    aside.append(el('h3', 'inv-section', name), ...this.statRows(sheet));
    const main = el('div', 'inv-main');
    main.append(...content);
    const layout = el('div', 'inv-layout');
    layout.append(aside, main);
    return [layout];
  }

  /** A row per number of a character sheet, its tooltip how it was reached. */
  private statRows(sheet: readonly StatView[]): HTMLElement[] {
    return sheet.map((n) => {
      const row = el('div', 'inv-stat');
      row.append(el('span', 'inv-stat-name', n.label), el('span', 'inv-stat-value', n.value));
      const key = `stat:${n.key}`;
      this.stats.set(key, n);
      row.dataset.tip = key;
      return row;
    });
  }

  /** A titled box of one Fighter's slots (`who`: the player's own, or an AI ally's), with a note beside its title. */
  private zone(who: 'mine' | 'theirs', className: string, title: string, note: string, ...content: HTMLElement[]): HTMLElement {
    const zone = el('section', `inv-zone ${who} ${className}`);
    const head = el('div', 'inv-zone-head');
    head.append(el('h3', 'inv-zone-title', title), el('span', 'inv-zone-note', note));
    zone.append(head, ...content);
    return zone;
  }

  /** The title, the close control and, in a Run, the two tabs (the Upgrades one with the XP balance). */
  private head(upgrades: UpgradesView | null, ally?: string): HTMLElement[] {
    const head = el('div', 'inv-head');
    const close = el('button', 'inv-close', '×');
    close.type = 'button';
    close.title = 'Close (I)';
    close.setAttribute('aria-label', 'Close');
    head.append(el('h2', 'inv-title', this.tabShown === 'upgrades' ? (ally ? `${ally}: upgrades` : 'Upgrades') : ally ? `Share items with ${ally}` : 'Inventory'), close);
    if (!upgrades) return [head];
    const who = this.whoTabs();
    const tabs = el('div', 'inv-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const [tab, text] of [['items', 'Items'], ['upgrades', `Upgrades · ${upgrades.balance} XP`]] as const) {
      const button = el('button', 'inv-tab', text);
      button.type = 'button';
      button.dataset.tab = tab;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(tab === this.tabShown));
      tabs.append(button);
    }
    return [head, ...who, tabs];
  }

  /** The tabs of whose inventory is shown: the player's own, then each AI ally's; nothing with no ally. */
  private whoTabs(): HTMLElement[] {
    const allies = this.last?.allies ?? [];
    if (allies.length === 0) return [];
    const row = el('div', 'inv-who');
    row.setAttribute('role', 'tablist');
    row.setAttribute('aria-label', 'Whose inventory');
    for (const [who, name, fallen] of [[null, 'You', false], ...allies.map((a) => [a.fighter, a.name, a.state.death !== undefined] as const)] as const) {
      const button = el('button', `inv-who-tab${fallen ? ' fallen' : ''}`, name);
      button.type = 'button';
      button.dataset.who = who === null ? 'me' : String(who);
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(who === this.who));
      row.append(button);
    }
    return [row];
  }

  /** An AI ally's Items tab: the player's own bag and belt in one box, the ally's slots and numbers in the other, to drag items between. */
  private buildAlly(ally: AllyView, theirs: InventoryView, mine: InventoryView, sheet: readonly StatView[]): HTMLElement[] {
    this.items = new Map();
    const you = this.zone('mine', 'inv-mine', 'Your items', 'drag here to take', el('h3', 'inv-section', `Your bag · ${this.bagCount(mine)}`), this.bagSlots(mine), ...this.section('Your belt', mine.belt));
    const equipped = el('div', 'inv-equipped');
    equipped.append(...this.section('Weapons', [...theirs.weapons, theirs.throwable]), this.relicTitle(theirs), this.row(theirs.relics, relicWaits(theirs)), ...this.section('Belt', theirs.belt));
    const side = el('div', 'inv-side');
    const stats = el('div', 'inv-stats');
    stats.append(...this.statRows(sheet));
    side.append(el('h3', 'inv-section', `${ally.name}'s bag · ${this.bagCount(theirs)}`), this.bagSlots(theirs, true), el('h3', 'inv-section', `${ally.name}'s numbers`), stats);
    const them = this.zone('theirs', 'inv-theirs', `${ally.name}'s items`, `drag here to give to ${ally.name}`, equipped, side);
    const body = el('div', 'inv-body inv-trade');
    body.append(you, them);
    const bins = el('div', 'inv-bins');
    bins.append(this.bin('drop', 'Drop', 'onto the floor'), this.bin('destroy', 'Destroy', `for ${mine.destroyXp[0]}+ XP`));
    this.fresh = null;
    const help = el('p', 'inv-help', 'They drink their own potions when hurt, use a Resurrection Stone once a player has been down 5 seconds, and change nothing else · right-click a Weapon of theirs to put it in their hand · I close');
    return [this.status(theirs), body, bins, el('div', 'inv-combine-why inv-ally-why'), help];
  }

  /** The line over the slots: why nothing equipped can change, else that a carried Relic is waiting to be equipped. */
  private status(view: InventoryView): HTMLElement {
    if (view.lock !== null || !relicWaits(view)) return el('p', 'inv-status', view.lock ?? '');
    return el('p', 'inv-status hint', 'Relics only work once equipped: press Equip, or drag one to a glowing slot');
  }

  private relicTitle({ relics }: InventoryView): HTMLElement {
    return el('h3', 'inv-section', `Relics · ${relics.filter((s) => s.item).length} / ${relics.length} equipped`);
  }

  /** A bag's slots. `equips`: an item with an empty slot to go to has its Equip button. */
  private bagSlots(view: InventoryView, equips = false): HTMLElement {
    const bag = el('div', 'inv-bag');
    bag.append(...view.bag.map((s, k) => {
      const to = equips ? freeSlotFor(view, k) : null;
      return to ? this.equippable(s, to) : this.slot(s);
    }));
    return bag;
  }

  /** How full a bag is, "4 / 8". */
  private bagCount({ bag }: InventoryView): string {
    return `${bag.filter((s) => s.item).length} / ${bag.length}`;
  }

  /** A carried item's slot over its Equip button, which moves it to the empty slot `to`. */
  private equippable(s: SlotView, to: InventoryRef): HTMLElement {
    const cell = el('div', 'inv-cell');
    const button = el('button', 'inv-equip', 'Equip');
    button.type = 'button';
    button.setAttribute('aria-label', `Equip ${s.item!.label}`);
    button.dataset.from = String(s.ref.slot);
    button.dataset.kind = to.kind;
    button.dataset.slot = String(to.slot);
    if (to.of !== undefined) button.dataset.of = String(to.of);
    cell.append(this.slot(s), button);
    return cell;
  }

  /** An Equip button was pressed: the move a drag to that slot would make, held until a move ends for an ally's, or why not. */
  private equip(button: HTMLElement): void {
    const to = refOf(button);
    const place: InventoryPlace = { from: { ...to, kind: 'bag', slot: Number(button.dataset.from) }, to };
    const item = this.items.get(refKey(place.from));
    if (item) this.place(place, item);
  }

  /** The Upgrades tab: the balance, why every Buy is greyed (when one reason greys them all), and a row per Upgrade. */
  private buildUpgrades(view: UpgradesView | null, ally?: string): HTMLElement[] {
    if (!view) return [];
    const list = el('div', 'inv-upgrades');
    list.append(...view.rows.map((r) => this.upgradeRow(r, view.lock)));
    const help = el('p', 'inv-help', this.who === null ? 'XP is earned by every kill, shared by the party; each Player spends their own at a Rest fire. I close' : 'Their Upgrades cost your own XP, and are lost with a freed prisoner who falls. You or they must be at a Rest fire. I close');
    const zone = ally === undefined ? this.zone('mine', '', 'Your upgrades', '', list) : this.zone('theirs', '', `${ally}'s upgrades`, 'paid with your XP', list);
    return [el('p', 'inv-xp', `${view.balance} XP`), el('p', 'inv-status', view.lock ?? ''), zone, help];
  }

  private upgradeRow(r: UpgradeView, lock: string | null): HTMLElement {
    const row = el('div', `inv-upgrade${r.maxed ? ' maxed' : ''}`);
    row.dataset.upgrade = String(r.index);
    const icon = el('span', 'inv-icon');
    icon.innerHTML = r.icon;
    const text = el('span', 'inv-text');
    const name = el('span', 'inv-name', r.name);
    name.append(el('span', 'inv-rank', r.rank));
    text.append(name, el('span', 'inv-words', `${r.words} per rank`), el('span', 'inv-next', r.next));
    // A maxed row's button says so; a reason every row shares is on the status line.
    if (r.buy.reason && r.buy.reason !== lock && !r.maxed) text.append(el('span', 'inv-note', r.buy.reason));
    const buy = this.control('inv-buy', r.buy, () => (this.who === null ? this.onBuy(r.index) : this.onBuy(r.index, this.who)));
    buy.textContent = r.maxed ? 'Maxed' : 'Buy';
    if (r.cost !== null) buy.append(el('small', '', `${r.cost} XP`));
    buy.title = r.buy.available ? `Buy the next rank for ${r.cost} XP` : (r.buy.reason ?? '');
    row.append(icon, text, buy);
    return row;
  }

  private build(view: InventoryView | null): HTMLElement[] {
    this.items = new Map();
    if (!view) return [el('p', 'inv-status', 'No inventory')];
    const equipped = this.zone('mine', 'inv-equipped', 'Equipped', 'in use',
      ...this.section('Weapons', [...view.weapons, view.throwable]),
      this.relicTitle(view),
      this.row(view.relics, relicWaits(view)),
      ...this.section('Belt', view.belt),
    );
    const carried = this.zone('mine', 'inv-carried', `Bag · ${this.bagCount(view)}`, 'carried, not in use', this.bagSlots(view, true));
    // Outside a Run (a plain inventory) nothing is dropped, destroyed or combined.
    if (!view.plain) {
      const bins = el('div', 'inv-bins');
      bins.append(this.bin('drop', 'Drop', 'onto the floor'), this.bin('destroy', 'Destroy', `for ${view.destroyXp[0]}+ XP`));
      carried.append(bins, this.combineBox());
    }
    const body = el('div', 'inv-body');
    body.append(equipped, carried);
    // An item put in a Combine slot stays in its own slot, marked.
    for (const ref of this.staged) if (ref) body.querySelector(`.inv-slot[data-kind="${ref.kind}"][data-slot="${ref.slot}"]`)?.classList.add('staged');
    this.fresh = null;
    const help = el('p', 'inv-help', view.plain ? 'Drag items between slots · drag your Weapon to the bag to fight with your fists · 1 / 2 wield main / secondary · I close' : 'Drag items between slots · drag two identical items, or a Weapon and a Relic, equipped or not, to Combine (two potions: one refills the other) · right-click a potion, map or stone to use it · 1 / 2 wield main / secondary · 3 / 4 / 5 use the belt · I close');
    return [this.status(view), body, help];
  }

  private section(title: string, slots: readonly SlotView[]): HTMLElement[] {
    return [el('h3', 'inv-section', title), this.row(slots)];
  }

  /** A row of equipped slots; `wanted`: its empty ones pulse, as something carried belongs there. */
  private row(slots: readonly SlotView[], wanted = false): HTMLElement {
    const row = el('div', 'inv-row');
    row.append(...slots.map((s) => this.slot(s, wanted)));
    return row;
  }

  /** A slot: its item's icon and name, and its caption underneath. */
  private slot({ ref, item, caption }: SlotView, wanted = false): HTMLElement {
    const slot = el('div', `inv-slot${item ? ' filled inv-item' : ''}${item?.marked ? ' marked' : ''}`);
    slot.dataset.kind = ref.kind;
    slot.dataset.slot = String(ref.slot);
    if (ref.of !== undefined) slot.dataset.of = String(ref.of);
    if (item) {
      const key = refKey(ref);
      this.items.set(key, item);
      slot.dataset.tip = key;
      slot.dataset.name = item.name;
      setGrade(slot, item.grade);
      // Just made in the forge: it flares in its colour.
      if (this.fresh?.key === key) {
        slot.classList.add('fresh');
        slot.style.setProperty('--forge-colour', this.fresh.colour);
      }
      const icon = el('span', 'inv-icon');
      icon.innerHTML = item.icon;
      slot.append(icon, setGrade(el('span', 'inv-name', item.shownName), item.grade));
      // Its Grade as a "+N" badge in the icon's corner (none at Grade 1), and an enchanted Weapon's sockets used of its cap, "✦3/7".
      const badge = gradeBadgeEl(item.grade);
      if (badge) slot.append(badge);
      if (item.enchants > 0) slot.append(el('span', 'inv-enchants', `✦${item.enchants}/${item.sockets}`));
    }
    if (!item && ref.kind !== 'bag') {
      const icon = el('span', 'inv-icon');
      icon.innerHTML = EMPTY_ICONS[ref.kind]();
      slot.append(icon);
      slot.classList.add('inv-ghosted');
      slot.classList.toggle('wanted', wanted);
      if (ref.kind === 'relic') slot.append(el('span', 'inv-take', 'Drag a Relic here'));
    }
    if (!caption) return slot;
    const cell = el('div', 'inv-cell');
    const under = el('span', `inv-caption${item && ref.kind === 'relic' ? ' on' : ''}`, caption);
    // The wielded Weapon's slot says so under it (its border is gold too).
    if (item?.marked) under.append(el('span', 'inv-hand', ' · In hand'));
    cell.append(slot, under);
    return cell;
  }

  private bin(bin: 'drop' | 'destroy', title: string, note: string): HTMLElement {
    const box = el('div', 'inv-bin', title);
    box.dataset.bin = bin;
    box.append(el('small', '', note));
    return box;
  }

  /** The target under the cursor at (`x`, `y`): a slot, a bin, or null. */
  private targetAt(x: number, y: number): { readonly target: InventoryTarget; readonly node: HTMLElement } | null {
    const node = document.elementFromPoint(x, y)?.closest<HTMLElement>('.inv-slot, .inv-bin');
    if (!node || !this.panel.contains(node)) return null;
    // (A Combine slot is not a place target: `combineSlotAt` finds it.)
    const bin = node.dataset.bin;
    if (bin === 'drop' || bin === 'destroy') return { target: bin, node };
    return { target: refOf(node), node };
  }

  private mouseDown(e: MouseEvent): void {
    if (e.button !== 0 || this.forge) return;
    const node = (e.target as Element).closest<HTMLElement>('.inv-slot.filled');
    const key = node?.dataset.tip;
    const item = key ? this.items.get(key) : undefined;
    if (!node || !item) return;
    e.preventDefault();
    this.press = { ref: refOf(node), item, x: e.clientX, y: e.clientY, ghost: null };
  }

  /** A right-click: no browser menu over the panel; on a Consumable in the belt or the bag, its use; on a Weapon in an ally's Weapon slot, it takes that in hand. */
  private rightClick(e: MouseEvent): void {
    e.preventDefault();
    if (this.press?.ghost || this.forge) return;
    const node = (e.target as Element).closest<HTMLElement>('.inv-slot.filled');
    if (!node) return;
    const ref = refOf(node);
    const item = node.dataset.tip ? this.items.get(node.dataset.tip) : undefined;
    const { of } = ref;
    if (of !== undefined && ref.kind === 'weapon' && item && !item.marked) {
      this.wait(item, () => {
        const ally = this.last?.allies.find((a) => a.fighter === of);
        return ally !== undefined && inventoryLock(ally.state, ally.delver, [ref], true) === null;
      }, () => this.onAllyWield(ref.slot, of));
    }
    if ((ref.kind === 'belt' || ref.kind === 'bag') && item?.kind === 'consumable') this.onUse(ref);
  }

  private mouseMove(e: MouseEvent): void {
    if (this.hovered && !this.press?.ghost) this.placeTip(e.clientX, e.clientY);
    const press = this.press;
    if (!press) return;
    if (!press.ghost) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_PX) return;
      this.hideTip();
      this.sound('grab', this.itemSound(press.item));
      press.ghost = el('div', 'inv-ghost');
      press.ghost.innerHTML = press.item.icon;
      this.screen.append(press.ghost);
      this.screen.classList.add('dragging');
      this.markTargets();
    }
    press.ghost.style.left = `${e.clientX}px`;
    press.ghost.style.top = `${e.clientY}px`;
    const c = this.combineSlotAt(e.clientX, e.clientY);
    const over = c !== null ? this.panel.querySelector<HTMLElement>(`.inv-cslot[data-combine="${c}"]`) : this.targetAt(e.clientX, e.clientY)?.node;
    for (const n of this.panel.querySelectorAll('.hover')) if (n !== over) n.classList.remove('hover');
    over?.classList.add('hover');
  }

  private mouseUp(e: MouseEvent): void {
    const press = this.press;
    if (!press || e.button !== 0) return;
    const cslot = press.ghost ? this.combineSlotAt(e.clientX, e.clientY) : null;
    if (cslot !== null) {
      if (this.stageable(press.ref, cslot)) {
        this.sound('place', this.itemSound(press.item));
        this.stage(cslot, press.ref);
      } else {
        this.sound('error');
        this.reject(cslot);
        const why = this.last && stageRefusal(this.last.fighter, this.last.tuning, press.ref, this.staged[1 - cslot] ?? null);
        if (why) this.say(why);
      }
    } else if (press.ghost) {
      const at = this.targetAt(e.clientX, e.clientY);
      const place: InventoryPlace | null = at ? { from: press.ref, to: at.target } : null;
      const back = place && typeof place.to !== 'string' && refKey(place.to) === refKey(place.from);
      if (place && !back) this.place(place, press.item);
      // Let go over nothing, or its own slot: it goes back, set down where it was.
      else this.sound('place', this.itemSound(press.item));
    }
    this.endDrag();
  }

  /** Move `item` as `place` says, now or once a move ends; else say why not. */
  private place(place: InventoryPlace, item: ItemView): void {
    if (this.allowed(place)) {
      this.sound(place.to === 'drop' ? 'drop' : place.to === 'destroy' ? 'destroy' : 'place', this.itemSound(item));
      this.onPlace(place);
    } else if (this.waits(place)) {
      this.wait(item, () => this.allowed(place), () => this.onPlace(place));
    } else {
      this.sound('error');
      const why = this.last && placeForRefusal(this.last, this.last.tuning, place);
      if (why) this.say(why);
    }
  }

  /** Whether the Simulation would act on `place` now (`canPlaceFor`). */
  private allowed(place: InventoryPlace): boolean {
    return this.last !== null && canPlaceFor(this.last, this.last.tuning, place);
  }

  /** Whether `place` is refused only until a move ends (`waitsToPlace`). */
  private waits(place: InventoryPlace): boolean {
    return this.last !== null && waitsToPlace(this.last, this.last.tuning, place);
  }

  /** Ask for a change to an ally (`send`) as soon as it is `ready`, now if it is; one at a time, the last asked. */
  private wait(item: ItemView, ready: () => boolean, send: () => void): void {
    this.waiting = { item, until: performance.now() + WAIT_MS, ready, send };
    this.sendWaiting();
    if (this.waiting) this.say('Waiting for the move to end…');
  }

  /** Send what waits once it may be, or give it up when it has waited too long. */
  private sendWaiting(): void {
    const w = this.waiting;
    if (!w) return;
    if (w.ready()) {
      this.waiting = null;
      this.sound('place', this.itemSound(w.item));
      w.send();
    } else if (performance.now() > w.until) {
      this.waiting = null;
      this.sound('error');
      this.say('It never stood still: try again after the fight');
    }
  }

  /** Light the slots and bins the dragged item may go to, dim the rest, and say what destroying it gives. */
  private markTargets(): void {
    const press = this.press;
    if (!press) return;
    for (const node of this.panel.querySelectorAll<HTMLElement>('.inv-slot, .inv-bin')) {
      const bin = node.dataset.bin;
      const to: InventoryTarget = bin === 'drop' || bin === 'destroy' ? bin : refOf(node);
      const source = typeof to !== 'string' && refKey(to) === refKey(press.ref);
      node.classList.toggle('source', source);
      const ok = !source && (this.allowed({ from: press.ref, to }) || this.waits({ from: press.ref, to }));
      node.classList.toggle('can-drop', ok);
      node.classList.toggle('no-drop', !ok && !source);
      if (bin === 'destroy' && this.last) {
        const xp = destroyXp(this.last.tuning.upgrades.xp, press.item.grade);
        node.querySelector('small')!.textContent = `+${xp} XP`;
      }
    }
    // The other Fighter's box lights up when the item may go across to it.
    for (const zone of this.panel.querySelectorAll<HTMLElement>('.inv-trade .inv-zone')) {
      zone.classList.toggle('target', zone.classList.contains('theirs') === (press.ref.of === undefined) && zone.querySelector('.can-drop') !== null);
    }
    for (const node of this.panel.querySelectorAll<HTMLElement>('.inv-cslot')) {
      const ok = this.stageable(press.ref, Number(node.dataset.combine));
      node.classList.toggle('can-drop', ok);
      node.classList.toggle('no-drop', !ok);
    }
  }

  /** The Combine slot (0 or 1) under the cursor at (`x`, `y`), or null. */
  private combineSlotAt(x: number, y: number): number | null {
    const node = document.elementFromPoint(x, y)?.closest<HTMLElement>('.inv-cslot');
    return node && this.panel.contains(node) ? Number(node.dataset.combine) : null;
  }

  /** Whether the item in `ref` may go to Combine slot `k`, beside what the other one holds (`canStageCombine`). */
  private stageable(ref: InventoryRef, k: number): boolean {
    const other = this.staged[1 - k] ?? null;
    return this.last !== null && canStageCombine(this.last.fighter, this.last.tuning, ref, other);
  }

  private stage(k: number, ref: InventoryRef): void {
    this.staged[k] = ref;
    this.popped = k;
    this.shown = '';
  }

  /** An item refused by Combine slot `k`: the slot shakes. */
  private reject(k: number): void {
    const node = this.panel.querySelector<HTMLElement>(`.inv-cslot[data-combine="${k}"]`);
    if (!node) return;
    node.classList.remove('reject');
    void node.offsetWidth;
    node.classList.add('reject');
    node.addEventListener('animationend', () => node.classList.remove('reject'), { once: true });
  }

  /** A short message in the Combine box's note line, until the box next redraws or a few seconds pass. */
  private say(text: string): void {
    const note = this.panel.querySelector<HTMLElement>('.inv-combine-why');
    if (!note) return;
    const before = note.textContent;
    note.textContent = text;
    note.classList.add('inv-note');
    window.setTimeout(() => {
      if (note.isConnected && note.textContent === text) {
        note.textContent = before;
        note.classList.remove('inv-note');
      }
    }, 3000);
  }

  private unstage(k: number): void {
    if (k !== 0 && k !== 1) return;
    this.staged[k] = null;
    this.shown = '';
  }

  /** Empty a Combine slot whose item has left its slot or changed (moved, used, combined, dropped): the Combine slot follows the slot, not the item. */
  private keepStaged(): void {
    const last = this.last;
    // The first on its own, the second beside the first (as it stands after this check).
    if (this.staged[0] && !(last && canStageCombine(last.fighter, last.tuning, this.staged[0], null))) this.unstage(0);
    if (this.staged[1] && !(last && canStageCombine(last.fighter, last.tuning, this.staged[1], this.staged[0]))) this.unstage(1);
  }

  /** What the Combine slot draws from, for the view key. */
  private combineKey(): string {
    const [a, b] = this.staged;
    const lock = a && b && this.last ? (combineLock(this.last.fighter, this.last.tuning, this.last.delver, { a, b }) ?? '') : '';
    return `${a ? refKey(a) : ''}+${b ? refKey(b) : ''}|${lock}`;
  }

  /** The Combine slot: two slots, the button (with the Item it makes) and why it is greyed, or how tight its strikes are. */
  private combineBox(): HTMLElement {
    const box = el('div', 'inv-combine');
    const slots = this.staged.map((ref, k) => {
      const cslot = el('div', 'inv-cslot');
      cslot.dataset.combine = String(k);
      const item = ref ? this.items.get(refKey(ref)) : undefined;
      if (ref && item) {
        cslot.classList.add('filled');
        if (this.popped === k) cslot.classList.add('pop');
        setGrade(cslot, item.grade);
        cslot.title = `${item.label} (click to take it out)`;
        const icon = el('span', 'inv-icon');
        icon.innerHTML = item.icon;
        cslot.append(icon);
        const badge = gradeBadgeEl(item.grade);
        if (badge) cslot.append(badge);
      } else cslot.title = 'Drag an item here';
      return cslot;
    });
    this.popped = null;
    const [a, b] = this.staged;
    const side = el('div', 'inv-combine-side');
    const outcome = a && b && this.last ? combineOutcome(this.last.fighter, this.last.tuning, { a, b }) : null;
    const go = el('button', 'inv-combine-go', outcome?.verb ?? 'Combine');
    go.type = 'button';
    const lock = a && b && this.last ? combineLock(this.last.fighter, this.last.tuning, this.last.delver, { a, b }) : 'Put two identical items, or a Weapon and a Relic, here';
    go.disabled = lock !== null;
    if (outcome && lock === null) {
      go.textContent = `${outcome.verb} → ${outcome.label}`;
      box.classList.add('armed');
      if (outcome.verb === 'Enchant' || outcome.verb === 'Raise') go.classList.add('enchant');
      else setGrade(go, outcome.grade);
    }
    // The strikes' window and what a miss loses (a socket raise: the whole Weapon), the Weapon in hand's fallback, and any Relics overflowing.
    const risk = combineNote(outcome);
    const why = el('span', `inv-combine-why${lock === null ? ' risk' : ''}${lock === null && outcome?.verb === 'Raise' ? ' danger' : ''}`, lock ?? risk);
    side.append(go, why);
    box.append(slots[0]!, el('span', 'inv-plus', '+'), slots[1]!, side);
    return box;
  }

  /**
   * The Combine button, when the Simulation would act on the two Combine slots now: both are emptied, and the forge started over the panel, which holds the
   * inventory as it is until it has shown the result. Once its strikes are over it hands the two slots to `onCombine`. Two Weapons of different Specials
   * first ask which of the two to keep (`askSpecial`), which presses it again with `special`.
   */
  private combine(special?: 'a' | 'b'): void {
    const [a, b] = this.staged;
    if (this.forge || !a || !b || !this.last || combineLock(this.last.fighter, this.last.tuning, this.last.delver, { a, b }) !== null) return;
    const options = special === undefined ? specialOptions(this.last.fighter, this.last.tuning, { a, b }) : null;
    if (options) return this.askSpecial(options);
    const outcome = combineOutcome(this.last.fighter, this.last.tuning, { a, b });
    const items = [this.items.get(refKey(a)), this.items.get(refKey(b))] as const;
    const box = this.panel.querySelector<HTMLElement>('.inv-combine');
    this.staged = [null, null];
    // A potion refilled from another needs no forge: it is done at once, and cannot fail.
    if (outcome?.verb === 'Pour') {
      this.shown = '';
      this.onCombine({ a, b });
      return;
    }
    if (!outcome || !items[0] || !items[1] || !box) {
      this.shown = '';
      return;
    }
    this.hideTip();
    const from = [0, 1].map((k) => box.querySelector(`.inv-cslot[data-combine="${k}"]`)?.getBoundingClientRect() ?? null) as [DOMRect | null, DOMRect | null];
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const forge = new ForgeShow({ items: [items[0], items[1]], from, outcome, reducedMotion }, this.forgeEffects, (missed) => this.onCombine({ a, b, ...(missed && { missed }), ...(special && { special }) }), (end) => this.forgeEnded(forge, end));
    this.forge = forge;
    this.forging = { combine: { a, b }, outcome };
    box.classList.remove('armed');
    this.panel.classList.add('forging');
    // Over the middle 80% of the panel, as shares of the screen so it follows a resize.
    const [on, over] = [this.screen.getBoundingClientRect(), this.panel.getBoundingClientRect()];
    const share = (px: number, of: number): string => `${(100 * px) / of}%`;
    this.forgeBox.style.left = share(over.left - on.left + over.width * 0.1, on.width);
    this.forgeBox.style.top = share(over.top - on.top + over.height * 0.1, on.height);
    this.forgeBox.style.width = share(over.width * 0.8, on.width);
    this.forgeBox.style.height = share(over.height * 0.8, on.height);
    this.forgeBox.classList.remove('forge-jolt');
    this.forgeBox.replaceChildren(forge.root);
    this.screen.append(this.forgeBox);
    forge.start();
  }

  /** The pop-up over the screen: a button for each Special the Weapon made may keep, and one to leave the two as they are. */
  private askSpecial(options: readonly [SpecialOption, SpecialOption]): void {
    this.endChoice();
    this.hideTip();
    this.sound('open');
    const root = el('div', 'inv-choice');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Choose a special move');
    const box = el('div', 'inv-choice-box');
    const picks = el('div', 'inv-choice-picks');
    picks.append(
      ...options.map((o) => {
        const pick = el('button', 'inv-choice-pick');
        pick.type = 'button';
        pick.dataset.special = o.slot;
        const name = el('span', 'inv-choice-name');
        name.append(...(o.icon ? [iconSpan('special-icon', o.icon)] : []), o.name);
        pick.append(name, el('span', 'inv-choice-words', o.words), el('span', 'inv-choice-from', `From your ${o.from}`));
        pick.addEventListener('click', () => {
          this.sound('click');
          this.endChoice();
          this.combine(o.slot);
        });
        return pick;
      }),
    );
    const cancel = el('button', 'inv-choice-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => {
      this.sound('close');
      this.endChoice();
    });
    box.append(el('h3', 'inv-choice-title', 'Which special move to keep?'), el('div', '', 'The new Weapon has only one. The other is lost.'), picks, cancel);
    root.append(box);
    this.choice = { root, key: this.choiceKey() };
    this.screen.append(root);
  }

  /** What the pop-up asks about, as it stands: the two slots, whether they may be combined, and their Specials. */
  private choiceKey(): string {
    const [a, b] = this.staged;
    return `${this.combineKey()}|${JSON.stringify(a && b && this.last ? specialOptions(this.last.fighter, this.last.tuning, { a, b }) : null)}`;
  }

  private endChoice(): void {
    this.choice?.root.remove();
    this.choice = null;
  }

  /**
   * Whether the inventory screen shows `e` itself, so the game holds back its sound and float (`ForgeEffects.forged` plays them at the reveal): a
   * combine of the local Player's (`me`) while its forge waits for the result.
   */
  holdsForge(e: ItemCombinedEvent, me: number): boolean {
    if (!this.forge?.waiting || e.fighter !== me) return false;
    this.forge.take(e);
    return true;
  }

  /** Whether the Simulation would still make of the forge's two slots what it is making: the Fighter was not hit, nor an item moved, since. */
  private forgeHolds(): boolean {
    if (!this.last || !this.forging) return false;
    const { combine, outcome } = this.forging;
    const now = combineLock(this.last.fighter, this.last.tuning, this.last.delver, combine) === null ? combineOutcome(this.last.fighter, this.last.tuning, combine) : null;
    return now?.label === outcome.label && now.verb === outcome.verb && now.windowMs === outcome.windowMs;
  }

  /** The forge is over: the inventory is drawn again, with the made item's slot flaring. */
  private forgeEnded(forge: ForgeShow, end: ForgeEnd): void {
    if (this.forge !== forge) return;
    this.forge = this.forging = null;
    this.panel.classList.remove('forging');
    this.forgeBox.remove();
    if (end.kind === 'made') this.fresh = { key: refKey(end.outcome.to), colour: end.colour };
    this.shown = '';
  }

  /** The screen closed (or the forge was cut short): the forge stops, playing the result's sound and float if it had not yet; past the first strike it is a miss. */
  private stopForge(): void {
    this.forge?.stop();
    this.forge = this.forging = null;
    this.panel.classList.remove('forging');
    this.forgeBox.remove();
  }

  /** End a press or drag: the ghost gone, the slots as they were. */
  private endDrag(): void {
    this.press?.ghost?.remove();
    this.press = null;
    this.screen.classList.remove('dragging');
    for (const n of this.panel.querySelectorAll('.can-drop, .no-drop, .source, .hover, .target')) n.classList.remove('can-drop', 'no-drop', 'source', 'hover', 'target');
    const destroy = this.panel.querySelector('.inv-bin[data-bin="destroy"] small');
    if (destroy && this.last) destroy.textContent = `for ${this.last.tuning.upgrades.xp.destroy[0]}+ XP`;
  }

  private hover(e: MouseEvent): void {
    if (this.press?.ghost) return;
    const key = (e.target as Element).closest<HTMLElement>('[data-tip]')?.dataset.tip ?? null;
    if (!key || !this.showTip(key)) return this.hideTip();
    this.hovered = key;
    this.placeTip(e.clientX, e.clientY);
  }

  /** Fill the tooltip for `key` (an item's slot or a number of the sheet); false when nothing drawn has that key. */
  private showTip(key: string): boolean {
    const item = this.items.get(key);
    if (item) {
      this.fillTip('inv-tip-name', item.label, item.lines, item.grade, item.special);
      return true;
    }
    const stat = this.stats.get(key);
    if (!stat) return false;
    this.fillTip('inv-tip-name', `${stat.label}: ${stat.value}`, stat.lines);
    return true;
  }

  /** What `item` sounds like handled. */
  private itemSound(item: ItemView): ItemSound {
    return namedItemSound(this.last?.tuning ?? { consumables: [] }, item.kind, item.name);
  }

  /** The tooltip's text: its title (an item's name in its Grade's colour, or a number and its value), then its lines, the icon of a Weapon's Special (`special`) by its own. */
  private fillTip(titleClass: string, title: string, lines: readonly string[], grade: Grade = 1, special?: string): void {
    this.tip.replaceChildren(setGrade(el('div', titleClass, title), grade), ...lines.map((line, i) => {
      if (special === undefined || i !== TRAIT_LINE) return el('div', 'inv-tip-line', line);
      const row = el('div', 'inv-tip-line special-line');
      row.append(iconSpan('special-icon', specialIcon(special)), el('span', '', line));
      return row;
    }));
    this.tip.hidden = false;
  }

  /** The tooltip next to the cursor, kept inside the window. */
  private placeTip(x: number, y: number): void {
    if (this.tip.hidden) return;
    const { width, height } = this.tip.getBoundingClientRect();
    const left = x + TIP_OFFSET + width > innerWidth ? x - TIP_OFFSET - width : x + TIP_OFFSET;
    const top = Math.min(y + TIP_OFFSET, innerHeight - height - 4);
    this.tip.style.left = `${Math.max(4, left)}px`;
    this.tip.style.top = `${Math.max(4, top)}px`;
  }

  private hideTip(): void {
    this.hovered = null;
    this.tip.hidden = true;
  }

  /** A button for `view` (null: nothing to do, so a plain disabled one); a click acts only when available. */
  private control(className: string, view: ActionView | null, act: () => void): HTMLButtonElement {
    const button = el('button', className, className === 'inv-drop' ? (view?.label ?? '') : '');
    button.type = 'button';
    const available = view?.available ?? false;
    button.disabled = !available;
    if (className === 'inv-drop' && view) button.title = available ? view.label : `${view.label}: ${view.reason}`;
    button.addEventListener('click', () => {
      if (available) act();
    });
    return button;
  }}

/** What an empty equipped slot shows, faintly: a thing of the kind it takes. */
const EMPTY_ICONS: Readonly<Record<Exclude<InventoryRef['kind'], 'bag'>, () => string>> = {
  weapon: () => weaponIcon('Longsword'),
  relic: () => relicIcon('charm'),
  throwable: () => throwableIcon('dagger'),
  belt: () => relicIcon('potion'),
};

/** A slot's key in `InventoryScreen.items`. */
const refKey = (ref: InventoryRef): string => `${ref.of === undefined ? '' : `${ref.of}:`}${ref.kind}:${ref.slot}`;

/** The slot a `.inv-slot` node draws. */
const refOf = ({ dataset }: HTMLElement): InventoryRef => ({ kind: dataset.kind as InventoryRef['kind'], slot: Number(dataset.slot), ...(dataset.of !== undefined && { of: Number(dataset.of) }) });

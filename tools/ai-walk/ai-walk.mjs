/**
 * The AI check of generated Delver Floors: `npm run ai-walk -- [--seeds 1-20] [--floors 1,5,9] [--drawn] [--walk-only] [--difficulty Hard] [--quirks Hopper] [--piece spiral] [--room rotunda] [--prisoner] [--notes] [--json]`.
 * `--prisoner` deals each Floor that may hold a Prisoner Hall with one rolled (docs/plans/prisoner.md), as the Map Editor's Prisoner choice does.
 * `--piece cross|uphill|spiral|room` deals each Floor with every Hall rolled for that set piece (docs/plans/delver.md, Stage 7f; `room`, Stage 7g: every bundled drawn room), as the Map Editor's Set piece choice does.
 * `--room <name>` (with `--piece room`) keeps that drawn room only, as the Map Editor's Drawn room choice does (free Brushes, Stage 5).
 * `--pillars octagon|diamond|cover|square` gives every Hall that may take pillars that shape, or cover (free Brushes, Stage 6; the Map Editor link deals the Floor as a Run does).
 * `--dais rect|octagon|round|roundStep` gives every Boss and Treasure Hall that may take a dais one of that shape, and `--gallery straight|spiral|ring` every Hall with room a gallery, its Ramp a half
 * turn round a core where it fits, or wrapped and its corners filled round where that fits; `--pit rect|round` every Hall that may take a split or pit a 2 m pit, round where
 * it is wide enough (free Brushes, Stage 8; the Map Editor link deals the Floor as a Run does).
 * `--hall rect|octagon|round|cavern` gives every Hall that may take a shape that one where it fits (free Brushes, Stages 11a to 11c; `rect`: none shaped), as the Map Editor's Hall shape choice does.
 * `--passage angled` turns every L Passage angled where it fits and more Passages turn (free Brushes, Stage 12; `rect`: none angled), as the Map Editor's Passages choice does.
 * `--lava rect|octagon|round|bend|diagonal|curved` gives every Hall that may hold lava lava of that kind and shape (free Brushes, Stage 7; `rect`: the plain kinds, none free; the Map Editor link deals the Floor as a Run does).
 * For each (seed, Floor) it probes the Fighters' navmesh and walks one AI Fighter through the real Simulation to every Hall centre and marker,
 * printing what got stuck, fell, was slow or had no route, with a Map Editor link (on `npm run dev`) that opens the Floor and walks it again.
 * Exits 1 if any Floor has a problem (an error or a warning). The game's code is TypeScript read through Vite, so this starts Vite's module
 * loader, not a dev server (as tools/quick-check does).
 */
import { createServer } from 'vite';

const args = process.argv.slice(2);
const value = (flag) => {
  const k = args.indexOf(flag);
  return k >= 0 ? args[k + 1] : undefined;
};
/** "1-5,9" → [1, 2, 3, 4, 5, 9]. */
const list = (text) =>
  text.split(',').flatMap((part) => {
    const [a, b] = part.split('-').map(Number);
    return b === undefined ? [a] : Array.from({ length: b - a + 1 }, (_, k) => a + k);
  });
const seeds = list(value('--seeds') ?? '1-10');
const floors = list(value('--floors') ?? '1-9');
const piece = value('--piece');
const room = value('--room');
const pillars = value('--pillars');
const lava = value('--lava');
const dais = value('--dais');
const gallery = value('--gallery');
const pit = value('--pit');
const hall = value('--hall');
const passage = value('--passage');
if ([...seeds, ...floors].some((n) => !Number.isInteger(n) || n < 0) || (piece !== undefined && !['cross', 'uphill', 'spiral', 'room'].includes(piece)) || (room !== undefined && piece !== 'room') || (pillars !== undefined && !['square', 'octagon', 'diamond', 'cover'].includes(pillars)) || (lava !== undefined && !['rect', 'octagon', 'round', 'bend', 'diagonal', 'curved'].includes(lava)) || (dais !== undefined && !['rect', 'octagon', 'round', 'roundStep'].includes(dais)) || (gallery !== undefined && !['straight', 'spiral', 'ring'].includes(gallery)) || (pit !== undefined && !['rect', 'round'].includes(pit)) || (hall !== undefined && !['rect', 'octagon', 'round', 'cavern'].includes(hall)) || (passage !== undefined && !['rect', 'angled'].includes(passage))) {
  console.error('usage: npm run ai-walk -- [--seeds 1-20] [--floors 1,5,9] [--drawn] [--walk-only] [--difficulty Hard] [--quirks Hopper] [--piece cross|uphill|spiral|room] [--room <name>] [--pillars square|octagon|diamond|cover] [--lava rect|octagon|round|bend|diagonal|curved] [--dais rect|octagon|round|roundStep] [--gallery straight|spiral|ring] [--pit rect|round] [--hall rect|octagon|round|cavern] [--passage rect|angled] [--prisoner] [--notes] [--json]');
  process.exit(2);
}

const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null } });
let code = 0;
try {
  const { aiWalkFloors } = await server.ssrLoadModule('/src/mapEditor/aiWalkCli.ts');
  const { reports, text, problems } = aiWalkFloors({
    seeds,
    floors,
    sheathed: !args.includes('--drawn'),
    walkOnly: args.includes('--walk-only'),
    difficulty: value('--difficulty'),
    ...(value('--quirks') ? { quirks: value('--quirks').split(',') } : {}),
    notes: args.includes('--notes'),
    ...(piece ? { piece } : {}),
    ...(room ? { room } : {}), ...(pillars ? { pillars } : {}), ...(lava ? { lava } : {}), ...(dais ? { dais } : {}), ...(gallery ? { gallery } : {}), ...(pit ? { pit } : {}), ...(hall ? { hall } : {}), ...(passage ? { passage } : {}),
    ...(args.includes('--prisoner') ? { prisoner: true } : {}),
  });
  console.log(args.includes('--json') ? JSON.stringify(reports, null, 2) : text);
  if (problems) code = 1;
} catch (e) {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  code = 2;
} finally {
  await server.close();
}
process.exit(code);

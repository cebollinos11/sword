/**
 * The camera check of generated Delver Floors (docs/plans/free-brushes.md, Stage 1b): `npm run camera-check -- [--seeds 1-20] [--floors 1,5,9] [--all] [--piece cross|uphill|spiral|room] [--room <name>] [--pillars square|octagon|diamond|cover] [--lava rect|octagon|round|bend|diagonal|curved] [--dais rect|octagon|round|roundStep] [--gallery straight|spiral|ring] [--pit rect|round] [--hall rect|octagon|round|cavern] [--passage rect|angled]`.
 * For each (seed, Floor) the third-person camera is placed along the AI's routes at 16 yaws and 3 pitches and tested against the drawn
 * model (`src/render/cameraCheck.ts`), printing where it clips, with a Map Editor link (on `npm run dev`) that opens the Floor. Exits 1 if
 * any Floor has a clip deeper than 0.1 m. The game's code is TypeScript read through Vite, so this starts Vite's module loader, not a dev
 * server (as tools/ai-walk does).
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
const seeds = list(value('--seeds') ?? '1-20');
const floors = list(value('--floors') ?? '1,5,9');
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
  console.error('usage: npm run camera-check -- [--seeds 1-20] [--floors 1,5,9] [--all] [--piece cross|uphill|spiral|room] [--room <name>] [--pillars square|octagon|diamond|cover] [--lava rect|octagon|round|bend|diagonal|curved] [--dais rect|octagon|round|roundStep] [--gallery straight|spiral|ring] [--pit rect|round] [--hall rect|octagon|round|cavern] [--passage rect|angled]');
  process.exit(2);
}

const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null } });
let code = 0;
try {
  const { cameraCheckFloors } = await server.ssrLoadModule('/src/render/cameraCheckCli.ts');
  const { text, warnings } = cameraCheckFloors({ seeds, floors, all: args.includes('--all'), ...(piece ? { piece } : {}), ...(room ? { room } : {}), ...(pillars ? { pillars } : {}), ...(lava ? { lava } : {}), ...(dais ? { dais } : {}), ...(gallery ? { gallery } : {}), ...(pit ? { pit } : {}), ...(hall ? { hall } : {}), ...(passage ? { passage } : {}) });
  console.log(text);
  if (warnings) code = 1;
} catch (e) {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  code = 2;
} finally {
  await server.close();
}
process.exit(code);

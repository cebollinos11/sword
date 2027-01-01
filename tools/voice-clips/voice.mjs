// Makes voice clips for the Voice Packs (docs/plans/voices.md) with ElevenLabs text to speech, in two steps so a person can listen in between:
//
//   npm run voice -- make <pack> <line> "<text>" [--takes 2] [--stability 0|0.5|1]
//   npm run voice -- keep <take> [<take> ...]
//
// `make` writes takes to tools/voice-clips/takes/ (not in git), already processed like the game's other clips (mono, trimmed, faded at the
// ends, peak-normalised, mp3). `keep` gives takes their next free number in public/sfx/, lists them in data/audio.json and credits them.
// The text may hold sounds and moods in square brackets, e.g. "[grunts in pain] Argh!".
//
// Needs curl and ffmpeg. In a Claude Code cloud session the key is a network secret that the proxy adds to the request; anywhere else, set
// ELEVENLABS_API_KEY. The key needs only the Text to Speech permission.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const TAKES = join(HERE, 'takes');
const SFX = join(ROOT, 'public/sfx');
const AUDIO = join(ROOT, 'data/audio.json');
const CREDITS = join(SFX, 'CREDITS.md');
const MODEL = 'eleven_v3';
/**
 * The voice each pack speaks with, chosen by the game's author: use no other. Roger is one of ElevenLabs' default voices; the other two are
 * Voice Library voices, which the API only speaks with on a paid plan.
 */
const VOICES = {
  male: { name: 'Roger - Laid-Back', id: 'CwhRBWXzGAHq8TQ4Fs17' },
  female: { name: 'Aria - Sultry Villain', id: 'TC0Zp7WVFzhA8zpTlRqV' },
  monster: { name: 'Crazy Eddie', id: 'OTMqA7lryJHXgAnPIQYt' },
};

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const readAudio = () => JSON.parse(readFileSync(AUDIO, 'utf8'));
const packsOf = (audio) => audio.voices.packs;

/** One generated clip, as ElevenLabs sends it, saved to `file`. */
function speak(voiceId, body, file) {
  const key = process.env.ELEVENLABS_API_KEY;
  // The header and body go in on stdin, so the key never shows in the process list.
  const quote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const config = [
    `url = ${quote(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`)}`,
    `header = "Content-Type: application/json"`,
    ...(key ? [`header = ${quote(`xi-api-key: ${key}`)}`] : []),
    `data-raw = ${quote(JSON.stringify(body))}`,
  ].join('\n');
  const run = spawnSync('curl', ['-sS', '-o', file, '-w', '%{http_code} %header{character-cost}', '-K', '-'], { input: config, encoding: 'utf8' });
  if (run.error || run.status !== 0) fail(`curl failed: ${run.error?.message ?? run.stderr}`);
  const [status, cost] = run.stdout.split(' ');
  if (status !== '200') fail(`ElevenLabs refused (HTTP ${status}): ${existsSync(file) ? readFileSync(file, 'utf8').slice(0, 500) : ''}`);
  return Number(cost) || 0;
}

/** Processes `from` into a game clip at `to`; its length in seconds, or 0 if there is nothing to hear. */
function master(from, to, dir) {
  const wav = join(dir, 'trimmed.wav');
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB';
  const fades = 'afade=t=in:d=0.005,areverse,afade=t=in:d=0.03,areverse';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-af', `${trim},areverse,${trim},areverse,${fades}`, '-ac', '1', '-ar', '44100', wav]);
  const seconds = (readFileSync(wav).length - 44) / 2 / 44100;
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', wav, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(stderr)?.[1] ?? NaN);
  if (!(seconds > 0.05) || !(peak > -40)) return 0;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-af', `volume=${-0.5 - peak}dB`, '-c:a', 'libmp3lame', '-q:a', '4', '-map_metadata', '-1', to]);
  return seconds;
}

/** The first number from 0 that `taken` says is free. */
const nextFree = (taken) => {
  let n = 0;
  while (taken(n)) n++;
  return n;
};

function make([pack, line, text, ...rest], options) {
  const packs = packsOf(readAudio());
  if (!text || rest.length) fail('Usage: npm run voice -- make <pack> <line> "<text>" [--takes 2] [--stability 0|0.5|1]');
  if (!Object.hasOwn(packs, pack)) fail(`No Voice Pack "${pack}" (${Object.keys(packs).join(', ')})`);
  if (!Object.hasOwn(packs[pack], line)) fail(`No voice line "${line}" (${Object.keys(packs[pack]).join(', ')}). A new line goes in src/tuning/voices.ts first.`);
  const takes = Number(options.takes ?? 2);
  if (!Number.isInteger(takes) || takes < 1 || takes > 10) fail('--takes must be 1 to 10');
  const stability = Number(options.stability ?? 0);
  if (![0, 0.5, 1].includes(stability)) fail('--stability must be 0 (most expressive), 0.5 or 1');
  const voice = VOICES[pack];
  if (!voice) fail(`No ElevenLabs voice chosen for the "${pack}" pack: add it to VOICES in tools/voice-clips/voice.mjs`);
  mkdirSync(TAKES, { recursive: true });
  const dir = mkdtempSync(join(tmpdir(), 'voice-'));
  let spent = 0;
  try {
    for (let i = 0; i < takes; i++) {
      const raw = join(dir, 'raw.mp3');
      spent += speak(voice.id, { text, model_id: MODEL, voice_settings: { stability } }, raw);
      const name = `${pack}-${line}-take-${nextFree((n) => existsSync(join(TAKES, `${pack}-${line}-take-${n}.json`)))}`;
      const seconds = master(raw, join(TAKES, `${name}.mp3`), dir);
      if (!seconds) {
        console.log('(a take came out silent: dropped)');
        continue;
      }
      writeFileSync(join(TAKES, `${name}.json`), JSON.stringify({ pack, line, text, voice: voice.name, model: MODEL }, null, 2) + '\n');
      console.log(`tools/voice-clips/takes/${name}.mp3  ${seconds.toFixed(2)} s`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`${spent} credits used`);
}

function keep(names) {
  if (!names.length) fail('Usage: npm run voice -- keep <take> [<take> ...]');
  const takes = [...new Set(names.map((n) => basename(n).replace(/\.(mp3|json)$/, '')))].map((name) => {
    const info = join(TAKES, `${name}.json`);
    if (!existsSync(info) || !existsSync(join(TAKES, `${name}.mp3`))) fail(`No take "${name}" in tools/voice-clips/takes/`);
    return { name, ...JSON.parse(readFileSync(info, 'utf8')) };
  });
  for (const { name, pack, line, text, voice, model } of takes) {
    const clip = `voice-${pack}-${line}-${nextFree((n) => existsSync(join(SFX, `voice-${pack}-${line}-${n}.mp3`)))}`;
    // data/audio.json is laid out by hand: only the one list is rewritten.
    const json = readFileSync(AUDIO, 'utf8');
    const clips = [...packsOf(JSON.parse(json))[pack][line], clip];
    const start = json.indexOf(`"${pack}": {`, json.indexOf('"packs": {', json.indexOf('"voices": {')));
    const at = json.indexOf(`"${line}": [`, start);
    const next = json.slice(0, at) + `"${line}": [${clips.map((c) => `"${c}"`).join(', ')}]` + json.slice(json.indexOf(']', at) + 1);
    if (start < 0 || at < 0 || packsOf(JSON.parse(next))[pack][line].join() !== clips.join()) fail(`Could not find voices.packs.${pack}.${line} in data/audio.json`);
    // The row goes at the end of the ElevenLabs section's table.
    const credits = readFileSync(CREDITS, 'utf8');
    const section = credits.indexOf('\n## ElevenLabs\n');
    if (section < 0) fail('No "## ElevenLabs" section in public/sfx/CREDITS.md');
    const after = credits.indexOf('\n## ', section + 1);
    const body = credits.slice(0, after < 0 ? undefined : after).trimEnd();
    const row = `| \`${clip}\` | "${text.replace(/\|/g, '/')}" (voice ${voice}, ${model}, tools/voice-clips) |`;
    copyFileSync(join(TAKES, `${name}.mp3`), join(SFX, `${clip}.mp3`));
    writeFileSync(AUDIO, next);
    writeFileSync(CREDITS, `${body}\n${row}\n${after < 0 ? '' : credits.slice(after)}`);
    rmSync(join(TAKES, `${name}.mp3`));
    rmSync(join(TAKES, `${name}.json`));
    console.log(`${name} -> public/sfx/${clip}.mp3`);
  }
  console.log('Now run: npm test');
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { takes: { type: 'string' }, stability: { type: 'string' } },
});
const [command, ...args] = positionals;
if (command === 'make') make(args, values);
else if (command === 'keep') keep(args);
else fail('Usage: npm run voice -- make <pack> <line> "<text>" | keep <take> [<take> ...]   (see the top of tools/voice-clips/voice.mjs)');

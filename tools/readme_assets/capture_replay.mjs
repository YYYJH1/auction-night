#!/usr/bin/env node
// Capture the replay page: an animated GIF of one lot, or a still of a lot or of a page.
//
//   CHROME_BIN=<headless chromium> node tools/readme_assets/capture_replay.mjs \
//       --replay <replay.json> --lot <k> --lang zh --out <file.gif|file.png> [options]
//
// What it does
//   1. Starts a file server on 127.0.0.1, on a port the system picks, that serves the folder
//      viewer/ and, under /replay.json, the replay file. Nothing else is served.
//   2. Starts the headless Chromium (CHROME_BIN) and drives the replay page through the Chrome
//      DevTools Protocol, with Node's own WebSocket. The page is paused and moved by its own
//      progress bar, so the pictures do not depend on how fast the machine is. Only the stop at
//      the hammer is played: the page always stops at the same moment.
//   3. For a GIF, takes one screenshot per frame along a storyboard, then lets ffmpeg make the
//      GIF with a palette made from the frames (palettegen and paletteuse). The camera stays on
//      the lot card and on what is under it: the panel that says what is going on, and the bids.
//      The storyboard is the first lines of the talk, the asking before the bids when the lot
//      has it, the bids, the stop at the hammer, the box that opens and the host.
//
// Required
//   --replay <file>      a replay.json (schema auction-night/replay@1)
//   --out <file>         the picture to write; .gif makes an animation, .png a still
//   --lot <k>            the lot to show (not needed for a page of the night, see --view)
//   --lang zh|en         the locale of the browser, see the note below
//
// Options
//   --theme light|dark   the colour scheme of the page (default: dark)
//   --view <name>        lot (default), highlights, awards or review. A GIF is always a lot.
//   --lens on|off        the hole-card lens (default: on)
//   --scene <name>       for a still of a lot: card, chat, bids, seats or host (default: bids), the
//                        part of the lot that the picture starts at (seats: the hole cards of the seats)
//   --at <t>             for a still of a lot: seconds into the lot, or end (default: end)
//   --lines <n>          GIF: how many lines of the talk to show (default: 3)
//   --fps <n>            GIF: frames per second (default: 10)
//   --width <px>         width of the picture (default: 960)
//   --height <px>        height of the picture (default: 600)
//   --max-mb <n>         GIF: the size it must stay under (default: 4)
//   --chrome <file>      the browser (default: the environment variable CHROME_BIN)
//   --tmp <dir>          directory for the temporary files (default: the system's)
//   --keep               keep the temporary files
//
// Note on --lang. The replay page has a Chinese interface only, so --lang only sets the locale
// of the browser. Both values give the same picture, and the script says so for en.

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Browser, chromeBin, makeWorkDir } from './lib/chrome.mjs';
import { serve } from './lib/serve.mjs';
import { animationFor } from '../../viewer/anim/index.js';
import { parseReplay } from '../../viewer/lib/load.js';
import { readingScriptOf } from '../../viewer/lib/pace.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIEWER = path.resolve(HERE, '..', '..', 'viewer');
const VIEWS = ['lot', 'highlights', 'awards', 'review'];
const SCENES = ['card', 'chat', 'bids', 'seats', 'host'];

function fail(message) {
  console.error(`capture_replay: ${message}`);
  process.exit(2);
}

const { values: opt } = parseArgs({
  options: {
    replay: { type: 'string' },
    out: { type: 'string' },
    lot: { type: 'string' },
    lang: { type: 'string' },
    theme: { type: 'string', default: 'dark' },
    view: { type: 'string', default: 'lot' },
    lens: { type: 'string', default: 'on' },
    scene: { type: 'string', default: 'bids' },
    at: { type: 'string', default: 'end' },
    lines: { type: 'string', default: '3' },
    fps: { type: 'string', default: '10' },
    width: { type: 'string', default: '960' },
    height: { type: 'string', default: '600' },
    'max-mb': { type: 'string', default: '4' },
    chrome: { type: 'string' },
    tmp: { type: 'string' },
    keep: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (opt.help) {
  console.log(
    'usage: CHROME_BIN=<headless chromium> node tools/readme_assets/capture_replay.mjs --replay FILE --lot K ' +
      '--lang zh|en --out FILE.gif|FILE.png [--theme light|dark] [--view lot|highlights|awards|review] ' +
      '[--lens on|off] [--scene card|chat|bids|seats|host] [--at SECONDS|end] [--lines N] [--fps N] [--width PX] ' +
      '[--height PX] [--max-mb N] [--chrome FILE] [--tmp DIR] [--keep]\n(see the comment at the top of the file)',
  );
  process.exit(0);
}

for (const name of ['replay', 'out', 'lang']) if (!opt[name]) fail(`--${name} is required`);
if (!['zh', 'en'].includes(opt.lang)) fail('--lang must be zh or en');
if (!['light', 'dark'].includes(opt.theme)) fail('--theme must be light or dark');
if (!VIEWS.includes(opt.view)) fail(`--view must be one of ${VIEWS.join(', ')}`);
if (!['on', 'off'].includes(opt.lens)) fail('--lens must be on or off');
if (!SCENES.includes(opt.scene)) fail(`--scene must be one of ${SCENES.join(', ')}`);
const extension = path.extname(opt.out).toLowerCase();
if (extension !== '.gif' && extension !== '.png') fail('--out must end in .gif or .png');
const isGif = extension === '.gif';
if (isGif && opt.view !== 'lot') fail('a GIF shows a lot: leave --view out');
if (opt.view === 'lot' && !opt.lot) fail('--lot is required for a lot');
const num = (name, min, max) => {
  const value = Number(opt[name]);
  if (!Number.isFinite(value) || value < min || value > max) fail(`--${name} must be a number from ${min} to ${max}`);
  return value;
};
const LINES = Math.round(num('lines', 0, 8));
const FPS = Math.round(num('fps', 4, 25));
const WIDTH = Math.round(num('width', 240, 2400));
const HEIGHT = Math.round(num('height', 135, 1600));
const MAX_BYTES = num('max-mb', 0.1, 64) * 1024 * 1024;
const GIF_SECONDS_MAX = 15;
// A picture of the page gets a one-pixel outline, so that it stands out on a page of nearly its own colour.
const OUTLINE = { light: 'cfc5ab', dark: '363e5e' };
const AT = opt.at === 'end' ? null : Number(opt.at);
if (AT !== null && (!Number.isFinite(AT) || AT < 0)) fail('--at must be a number of seconds, or end');

if (opt.lang === 'en') {
  console.log('capture_replay: the replay page has a Chinese interface only, so --lang only sets the locale of the browser');
}

try {
  chromeBin(opt.chrome);
} catch (error) {
  fail(error.message);
}

const replayFile = path.resolve(opt.replay);
const replayText = await readFile(replayFile, 'utf8').catch(() => fail(`cannot read ${opt.replay}`));
let model;
try {
  model = parseReplay(replayText);
} catch (error) {
  fail(`${opt.replay} is not a replay the viewer accepts: ${error.messages?.join(' ') ?? error.message}`);
}
const nightId = model.night.id;
const lotNo = opt.view === 'lot' ? Number(opt.lot) : null;
if (opt.view === 'lot' && !model.lotNos.includes(lotNo)) {
  fail(`lot ${opt.lot} was not played (played: ${model.lotNos.join(', ')})`);
}

// ------------------------------------------------------------------- the script of a lot

/** The beats of a lot, as the page lays them out for a reader (viewer/lib/pace.js). */
function scriptOf(number) {
  const lot = model.lot(number);
  return readingScriptOf(model, lot, animationFor(lot.format), { lens: opt.lens === 'on' });
}

/**
 * The storyboard of a GIF: shots, each with the stretch of the lot it plays (seconds on the clock
 * of the lot) and how long it lasts in the GIF. It starts with the first line of the talk, so that
 * a reader who has animations turned off sees that. A line is shown much shorter than in the page,
 * one shot each, and so is the asking before the bids; the envelopes, the clock or the price bar
 * run faster than in the page; the stop at the hammer (`stop`), the box that opens and the host
 * are held for a moment.
 */
function storyboard(number, lines) {
  const script = scriptOf(number);
  const bidEnd = script.bidStart + script.bidSeconds;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const shots = [];
  for (const beat of script.beats.filter((b) => b.kind === 'talk').slice(0, lines)) {
    shots.push({ from: beat.start, to: beat.end, secs: clamp((beat.end - beat.start) * 0.2, 1.2, 1.4) });
  }
  // The end of the asking is the start of the bids: the last picture stays just short of it.
  if (script.askAt !== null) shots.push({ from: script.askAt, to: script.bidStart - 0.05, secs: 1.2 });
  const hammer = script.stopAt ?? bidEnd;
  shots.push({ from: script.bidStart, to: hammer, secs: clamp((hammer - script.bidStart) / 3, 2.4, 3.6) });
  if (script.stopAt !== null) shots.push({ from: script.stopAt, to: script.stopAt, secs: 2.6, stop: true });
  if (bidEnd > script.resumeAt) shots.push({ from: script.resumeAt, to: bidEnd, secs: clamp((bidEnd - script.resumeAt) * 0.5, 1.4, 1.6) });
  if (script.hasHost) shots.push({ from: script.hostStart, to: script.hostStart + 1, secs: 1.6 });
  return { shots, script };
}

const total = (shots) => shots.reduce((sum, shot) => sum + shot.secs, 0);

// -------------------------------------------------------------------------- the camera

/**
 * The code that runs in the page and says where the camera is for a scene: the left edge and the
 * top of the picture, in the coordinates of the whole page. It looks at the page as it is at that
 * moment, because the page grows as the lines and the bids appear.
 */
const CAMERA = `((scene, height, compact) => {
  const stage = document.getElementById('lot-stage');
  const box = stage.getBoundingClientRect();
  const top = (el) => el.getBoundingClientRect().top + window.scrollY;
  const bottom = (el) => el.getBoundingClientRect().bottom + window.scrollY;
  const shown = (el) => el !== null && el.getClientRects().length > 0;
  const card = stage.querySelector('.lot-card');
  const bids = stage.querySelector('.bids');
  const chat = stage.querySelector('.chat-box');
  const seats = stage.querySelector('.seats');
  const host = stage.querySelector('.host');
  const verdict = bids.querySelector('.verdict-main');
  const verdictBox = bids.querySelector('.verdict');
  const start = top(card) - 10;
  let y = start;
  if (scene === 'chat') {
    const lines = chat.querySelectorAll('.bubble:not(.is-pending)');
    const floor = top(chat) - 12;
    y = lines.length === 0 ? floor : Math.max(floor, bottom(lines[lines.length - 1]) + 14 - height);
  } else if (scene === 'bids' && !compact) {
    // the bids from their top, and the hammer at the foot of the picture once it has fallen
    y = shown(verdict) ? Math.max(top(bids) - 12, bottom(verdictBox) + 16 - height) : top(bids) - 12;
  } else if (scene === 'seats') {
    y = top(seats) - 10;
  } else if (scene === 'host') {
    y = shown(host) ? bottom(host) + 14 - height : start;
  }
  return { x: box.left + window.scrollX - 10, y: Math.max(0, y), width: box.width + 20 };
})`;

/**
 * Whether the lot above the fold fits in the picture: its card, the lens note, the bids and the
 * hammer. It is measured once, at the end of the lot, so that the camera does not jump while the
 * bids grow.
 */
const FITS = `((height) => {
  const stage = document.getElementById('lot-stage');
  const card = stage.querySelector('.lot-card');
  const verdict = stage.querySelector('.bids .verdict');
  if (verdict === null || verdict.getClientRects().length === 0) return false;
  const top = card.getBoundingClientRect().top + window.scrollY - 10;
  return verdict.getBoundingClientRect().bottom + window.scrollY + 16 - top <= height;
})`;

/** The camera for a page of the night (awards, highlights, review): the top of the page. */
const PAGE_CAMERA = `(() => {
  const page = document.getElementById('page');
  const box = page.getBoundingClientRect();
  return { x: box.left + window.scrollX - 10, y: box.top + window.scrollY - 10, width: box.width + 20,
           full: box.height + 20 };
})()`;

// ------------------------------------------------------------------------ the browser

const work = await makeWorkDir(opt.tmp);
const server = await serve({ root: VIEWER, mounts: { '/replay.json': replayFile } });
const browser = await Browser.launch({ bin: opt.chrome, workDir: work });
let exitCode = 0;
try {
  const page = await browser.newPage({ width: 1280, height: 900, scale: 1, colorScheme: opt.theme });
  await page.send('Emulation.setLocaleOverride', { locale: opt.lang === 'zh' ? 'zh-CN' : 'en-US' }).catch(() => {});
  const startHash =
    opt.view === 'lot' ? `#/n/${encodeURIComponent(nightId)}/lot/${lotNo}` : `#/n/${encodeURIComponent(nightId)}/lot/${model.lotNos[0]}`;
  /** Pause the page. From then on it only moves when this script moves it. */
  const pause = () =>
    page.evaluate(`(() => {
      const play = document.getElementById('btn-play');
      if (play.getAttribute('aria-pressed') === 'true') play.click();
    })()`);

  /** Load the page, set the lens and pause: nothing of the night has been shown to it yet. */
  const open = async () => {
    await page.setMedia([{ name: 'prefers-color-scheme', value: opt.theme }]);
    await page.goto('about:blank');
    await page.goto(`${server.origin}/index.html?replay=replay.json${startHash}`);
    await page.waitFor(
      "document.querySelector('#lot-stage .lot-card') !== null || document.querySelector('#panel [role=alert]') !== null",
      { what: 'the replay page to show a lot' },
    );
    const refused = await page.evaluate("document.querySelector('#panel [role=alert]')?.textContent ?? null");
    if (refused !== null) throw new Error(`the replay page did not accept the replay: ${refused}`);

    // Open the lens first, whatever is wanted. On the lot that asks the viewer to guess this also
    // closes the question, which the progress bar cannot pass.
    await page.evaluate(`(() => {
      const lens = document.getElementById('lens');
      if (lens.getAttribute('aria-checked') !== 'true') lens.click();
      if (${opt.lens === 'off'}) lens.click();
    })()`);
    await pause();
    // The page reads "reduced motion" once, when it starts, and the picture of every moment should
    // not depend on a transition that is half done. Asking for reduced motion now freezes the style
    // sheet's animations and leaves the page's own animation alone.
    await page.setMedia([
      { name: 'prefers-color-scheme', value: opt.theme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ]);
  };
  await open();

  /** Move the page to second t of the lot on show, by its own progress bar. */
  const seek = (t, length) =>
    page.evaluate(`(() => {
      const scrub = document.getElementById('scrub');
      scrub.step = 'any'; // the bar then takes any value, not only whole thousandths
      scrub.value = String(Math.min(1, Math.max(0, ${t} / ${length})) * 1000);
      scrub.dispatchEvent(new Event('input'));
    })()`);

  /** Play the last moments before the hammer: the page stops there and shows its button. */
  const stopAtHammer = async (script) => {
    await seek(script.stopAt - 0.1, script.duration);
    await page.evaluate("document.getElementById('btn-play').click()");
    await page.waitFor("document.querySelector('.now')?.dataset.hold === 'hammer'", { what: 'the stop at the hammer' });
  };

  /** Go on from there under the control of this script again. Moving the bar ends the stop. */
  const leaveHammer = async (script) => {
    await seek(script.stopAt, script.duration);
    await pause();
  };

  /** Whether the lot fits above the fold (see FITS): measured with the lot played to its end. */
  const fitsAbove = async (length) => {
    await seek(length, length);
    return page.evaluate(`${FITS}(${HEIGHT})`);
  };

  /** Take the picture at the camera: a Buffer of PNG, WIDTH x HEIGHT before scaling. */
  const shoot = async (camera, height = HEIGHT) => {
    const clip = { x: camera.x, y: camera.y, width: camera.width, height };
    return page.screenshot({ clip });
  };

  if (opt.view !== 'lot') {
    await page.evaluate(`(() => { location.hash = ${JSON.stringify(`#/n/${encodeURIComponent(nightId)}/${opt.view}`)}; })()`);
    await page.waitFor("document.getElementById('page').hidden === false", { what: `the ${opt.view} page` });
    // The highlights and the review stay behind a gate until the night has been watched to its end.
    await page.evaluate("document.querySelector('#page .gate-open')?.click()");
    await new Promise((resolve) => setTimeout(resolve, 150));
    const camera = await page.evaluate(PAGE_CAMERA);
    await writePicture(await shoot(camera, Math.min(HEIGHT, Math.ceil(camera.full))));
  } else if (!isGif) {
    const script = scriptOf(lotNo);
    const at = AT === null ? script.duration : AT;
    const compact = await fitsAbove(script.duration);
    // Measuring has shown the lot to its end, and then it is no longer asked about: a picture of
    // the asking needs the page as it was.
    if (script.askAt !== null && at >= script.askAt && at < script.bidStart) await open();
    await seek(at, script.duration);
    const camera = await page.evaluate(`${CAMERA}(${JSON.stringify(opt.scene)}, ${HEIGHT}, ${compact})`);
    await writePicture(await shoot(camera));
  } else {
    await captureGif();
  }

  async function writePicture(png) {
    await mkdir(path.dirname(path.resolve(opt.out)), { recursive: true });
    const tmp = path.join(work, 'still.png');
    await writeFile(tmp, png);
    await ffmpeg(['-y', '-v', 'error', '-i', tmp, '-vf', `scale=${WIDTH}:-1:flags=lanczos,${outline()}`, '-frames:v', '1', path.resolve(opt.out)]);
    const { size } = await stat(opt.out);
    console.log(`${opt.out}  ${(size / 1024).toFixed(0)} KiB`);
  }

  async function captureGif() {
    let lines = LINES;
    let board = storyboard(lotNo, lines);
    while (total(board.shots) > GIF_SECONDS_MAX && lines > 1) board = storyboard(lotNo, --lines);
    const seconds = total(board.shots);
    if (seconds > GIF_SECONDS_MAX) throw new Error(`the storyboard lasts ${seconds.toFixed(1)} s, more than ${GIF_SECONDS_MAX} s`);
    const frames = Math.round(seconds * FPS);
    const dir = path.join(work, 'frames');
    await mkdir(dir, { recursive: true });
    const length = board.script.duration;
    const camera = await page.evaluate(`${CAMERA}('card', ${HEIGHT}, false)`);
    console.log(`lot ${lotNo}: ${board.shots.length} shots, ${seconds.toFixed(1)} s, ${frames} frames, ${lines} lines of the talk`);
    const starts = [];
    let clock = 0;
    for (const shot of board.shots) {
      starts.push(clock);
      clock += shot.secs;
    }
    let stopped = null; // the picture of the stop at the hammer
    for (let i = 0; i < frames; i += 1) {
      const g = (i + 0.5) / FPS; // the time of this frame in the GIF
      let k = starts.findLastIndex((s) => s <= g);
      if (k < 0) k = 0;
      const shot = board.shots[k];
      let png;
      if (shot.stop) {
        if (stopped === null) {
          await stopAtHammer(board.script);
          stopped = await shoot(camera);
          await leaveHammer(board.script);
        }
        png = stopped;
      } else {
        const share = Math.min(1, Math.max(0, (g - starts[k]) / shot.secs));
        await seek(shot.from + (shot.to - shot.from) * share, length);
        png = await shoot(camera);
      }
      await writeFile(path.join(dir, `${String(i + 1).padStart(4, '0')}.png`), png);
    }
    await mkdir(path.dirname(path.resolve(opt.out)), { recursive: true });
    const palette = path.join(dir, 'palette.png');
    const out = path.resolve(opt.out);
    let size = Infinity;
    for (const colors of [256, 128, 96, 64, 48, 32]) {
      await ffmpeg([
        '-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'),
        '-vf', `scale=${WIDTH}:-1:flags=lanczos,${outline()},palettegen=max_colors=${colors}:stats_mode=full`, palette,
      ]);
      await ffmpeg([
        '-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(dir, '%04d.png'), '-i', palette,
        '-lavfi', `scale=${WIDTH}:-1:flags=lanczos,${outline()} [x]; [x][1:v] paletteuse=dither=none:diff_mode=rectangle`,
        '-loop', '0', out,
      ]);
      size = (await stat(out)).size;
      console.log(`${opt.out}  ${colors} colours  ${(size / 1024).toFixed(0)} KiB`);
      if (size <= MAX_BYTES) break;
    }
    if (size <= MAX_BYTES) console.log(`${opt.out}: ${WIDTH}x${Math.round((HEIGHT * WIDTH) / camera.width)}, ${seconds.toFixed(1)} s at ${FPS} frames per second`);
    if (size > MAX_BYTES) {
      console.error(`capture_replay: the GIF is larger than ${(MAX_BYTES / 1048576).toFixed(1)} MB even with 32 colours; show fewer lines or lower --fps`);
      exitCode = 1;
    }
  }
} catch (error) {
  console.error(`capture_replay: ${error.message ?? error}`);
  exitCode = 1;
} finally {
  await browser.close();
  await server.close();
  if (!opt.keep) await rm(work, { recursive: true, force: true });
}
process.exit(exitCode);

/** The ffmpeg filter that draws the outline of a picture. */
function outline() {
  return `drawbox=x=0:y=0:w=iw:h=ih:color=0x${OUTLINE[opt.theme]}:t=1`;
}

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FFMPEG ?? 'ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
    child.once('error', (error) => reject(new Error(`cannot run ffmpeg: ${error.message}`)));
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`))));
  });
}

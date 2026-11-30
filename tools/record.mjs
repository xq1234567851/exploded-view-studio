/**
 * Screencast recorder for the exploded-view reveal.
 *
 * The page animates explode with an exponential damp (lambda 4.6 in
 * src/viewer.js), so the signature move is captured by letting the browser run
 * that animation and streaming real compositor frames off it via
 * Page.startScreencast — no per-frame seeking, no reimplementation of the
 * easing here.
 *
 * CDP's screencast is best-effort about rate: it emits on the compositor's
 * cadence, which is rarely the requested fps. Every frame carries a capture
 * timestamp, so the stream is resampled onto an exact fps grid (nearest frame,
 * carry-forward on gaps) before ffmpeg sees it — that is what makes the MP4
 * duration predictable instead of "roughly however fast Chrome drew".
 */

import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const FFMPEG = process.env.CAPTURE_FFMPEG || '/usr/bin/ffmpeg';
const FFPROBE = process.env.CAPTURE_FFPROBE || '/usr/bin/ffprobe';

// H.264 yuv420p needs even dimensions; round DOWN so the encode never exceeds
// the requested viewport (the name reflects the actual direction).
export const evenDown = (n) => (n % 2 === 0 ? n : n - 1);

// execFileSync's thrown message omits the child's stderr; surface it so a
// ffmpeg/ffprobe failure is diagnosable instead of a bare exit code.
export function runMedia(bin, args, options) {
  try {
    return execFileSync(bin, args, options);
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    if (stderr) console.error(`${path.basename(bin)} stderr:\n${stderr}`);
    throw err;
  }
}

export async function waitFor(predicate, timeoutMs, sleep) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await sleep(50);
  }
  return false;
}

/**
 * Map the irregular screencast stream onto `slots` frames at exactly `fps`.
 * Falls back to even spacing when Chrome hands back degenerate timestamps.
 *
 * `slowmo` stretches the source timeline: the damped reveal lands in ~0.7s of
 * wall time, so a real-time clip buries the one move worth showing. Chrome
 * streams ~60fps here, which leaves headroom to slow down without inventing
 * frames — a slot that has no source frame yet repeats the previous one.
 */
export function resample(frames, fps, slots, seconds, slowmo) {
  const t0 = frames[0].ts;
  const spread = frames[frames.length - 1].ts - t0;
  const uniform = frames.length < 2 || spread < seconds * 0.2;
  const at = uniform
    ? (i) => (frames.length < 2 ? 0 : (i / (frames.length - 1)) * seconds)
    : (i) => frames[i].ts - t0;

  const out = new Array(slots);
  let cursor = 0;
  for (let i = 0; i < slots; i++) {
    const t = i / fps / slowmo;
    while (cursor + 1 < frames.length && at(cursor + 1) <= t + 0.5 / fps) cursor++;
    out[i] = frames[cursor].data;
  }
  return { frames: out, uniform, captured: spread };
}

export function probeVideo(file) {
  const raw = runMedia(
    FFPROBE,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,nb_frames,r_frame_rate,avg_frame_rate',
      '-show_entries',
      'format=duration',
      '-of',
      'json',
      file,
    ],
    { encoding: 'utf8' }
  );
  const json = JSON.parse(raw || '{}');
  const stream = json.streams?.[0] || {};
  const [num, den] = String(stream.r_frame_rate || '0/1').split('/').map(Number);
  return {
    width: stream.width,
    height: stream.height,
    frames: Number(stream.nb_frames),
    fps: den ? num / den : 0,
    duration: Number(json.format?.duration ?? stream.duration ?? 0),
  };
}

export function mux({ framesDir, mp4Path, fps, slots }) {
  runMedia(
    FFMPEG,
    [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(fps),
      '-start_number',
      '0',
      '-i',
      path.join(framesDir, '%05d.jpg'),
      '-frames:v',
      String(slots),
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '17',
      '-profile:v',
      'high',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      mp4Path,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
}

/**
 * @param {{send:function, on:function, spec:object, outDir:string,
 *          evaluate:function, sleep:function, outFile?:string}} ctx
 * @returns {{report:object, file:string, video:object}}
 */
export async function recordReveal({ send, on, spec, outDir, evaluate, sleep, outFile }) {
  const fps = spec.fps || 30;
  const seconds = spec.seconds || 5;
  const slowmo = spec.slowmo || 1;
  const width = evenDown(spec.width || 1280);
  const height = evenDown(spec.height || 720);
  const to = spec.to ?? 1000;
  const slots = Math.round(seconds * fps * slowmo);
  const clipSeconds = seconds * slowmo;

  const framesDir = path.join(outDir, `${spec.name}-frames`);
  // Stale frames are not deleted: slot 0..N-1 is fully rewritten and ffmpeg is
  // capped with -frames:v, so leftovers can never leak into this clip.
  mkdirSync(framesDir, { recursive: true });
  const mp4Path = path.join(outDir, `${spec.name}.mp4`);

  const frames = [];
  const off = on('Page.screencastFrame', (p) => {
    frames.push({
      ts: p.metadata?.timestamp ?? frames.length / fps,
      data: Buffer.from(p.data, 'base64'),
    });
    // Un-acked frames stall the stream after a handful of images.
    send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  });

  try {
    // Headless Chrome only drives rAF (and therefore only produces screencast
    // frames) for the foreground tab: recording from a backgrounded target
    // yields ~1 frame in total and a clip that is a still image wearing a
    // duration. Own the foreground before streaming.
    await send('Page.bringToFront').catch(() => {});

    // Optional slow orbit for the clip. parkAtOrigin only ever turns auto
    // orbit OFF, so the spec asks for it back on here - before the screencast
    // starts, so the clip opens already moving instead of snapping.
    if (spec.orbit) {
      const orbitOn = await evaluate(
        send,
        `(() => {
          const btn = document.querySelector('#btn-auto');
          if (!btn) return null;
          if (btn.getAttribute('aria-pressed') !== 'true') btn.click();
          return btn.getAttribute('aria-pressed');
        })()`
      );
      if (orbitOn !== 'true') {
        throw new Error(`${spec.name}: spec.orbit requested but #btn-auto did not engage`);
      }
      await sleep(spec.orbitSettleMs ?? 1200);
    }

    // The screencast starts *before* the slider moves: startScreencast's own
    // round trip plus the first frame cost a few hundred ms, and that is
    // precisely the fastest stretch of the damped reveal. Starting late either
    // clips the pop-off or forces an artificial pause before recording.
    await send('Page.startScreencast', {
      format: 'jpeg',
      quality: spec.quality || 90,
      maxWidth: width,
      maxHeight: height,
      everyNthFrame: 1,
    });
    const streaming = await waitFor(() => frames.length > 0, 4000, sleep);
    if (!streaming) throw new Error(`${spec.name}: Page.startScreencast produced no frames`);

    const slider = spec.slider === undefined ? '#explode' : spec.slider;
    if (slider) {
      const armed = await evaluate(
        send,
        `(() => {
          const input = document.querySelector(${JSON.stringify(slider)});
          if (!input) return null;
          // #explode is a 0..1000 range input, not 0..100.
          input.value = String(${to});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return input.value;
        })()`
      );
      if (armed === null) throw new Error(`${spec.name}: no ${slider} on ${spec.url} — nothing to reveal`);
    }

    await sleep(seconds * 1000);
    const report = await evaluate(
      send,
      `(() => {
        const err = document.querySelector('#error');
        const c = document.querySelector('#scene-canvas');
        return {
          title: document.title,
          explode: (document.querySelector('#explode') || {}).value,
          error: err && !err.hidden ? (document.querySelector('#error-message') || {}).textContent : null,
          canvas: c ? c.width + 'x' + c.height : 'missing',
        };
      })()`
    );

    // If the slider never took the value (disabled control, wrong page state)
    // the clip would still mux fine and show a static assembly.
    if (slider && Number(report.explode) !== Number(to)) {
      throw new Error(`${spec.name}: ${slider} reads ${report.explode} after arming to ${to} — nothing was revealed`);
    }

    // Screencast cadence tracks the page's rAF loop 1:1 when it renders, so a
    // thin stream means the page stopped painting — and a carry-forward clip
    // would then be a still image wearing a 5s duration. Fail loudly instead.
    const minFrames = seconds * fps * 0.5;
    if (frames.length < minFrames && !spec.allowLowFramerate) {
      throw new Error(
        `${spec.name}: only ${frames.length} screencast frames in ${seconds}s ` +
          `(~${(frames.length / seconds).toFixed(1)}fps, expected >= ${Math.round(minFrames)}) — the page is not animating`
      );
    }
    if (frames.length < minFrames) {
      console.log(`  record: ${frames.length} frames only, excused by allowLowFramerate — gaps carried forward`);
    }

    const { frames: laid, uniform, captured } = resample(frames, fps, slots, seconds, slowmo);
    for (let i = 0; i < slots; i++) writeFileSync(path.join(framesDir, `${String(i).padStart(5, '0')}.jpg`), laid[i]);
    mux({ framesDir, mp4Path, fps, slots });

    const video = probeVideo(mp4Path);
    const drift = Math.abs(video.duration - clipSeconds);
    console.log(
      `  record: ${frames.length} raw frames (ts spread ${uniform ? 'n/a, resampled evenly' : `${captured.toFixed(2)}s`}, ` +
        `${slowmo}x slowmo) -> ${slots} slots @${fps}fps; ffprobe ${video.width}x${video.height} ` +
        `${video.duration.toFixed(3)}s ${video.fps.toFixed(2)}fps nb_frames=${video.frames}`
    );
    if (drift > Math.max(0.15, clipSeconds * 0.05)) {
      throw new Error(`${spec.name}: muxed duration ${video.duration.toFixed(3)}s drifts ${drift.toFixed(3)}s from ${clipSeconds}s`);
    }
    if (video.width !== width || video.height !== height) {
      throw new Error(`${spec.name}: muxed ${video.width}x${video.height} != requested ${width}x${height}`);
    }

    if (outFile) {
      mkdirSync(path.dirname(outFile), { recursive: true });
      copyFileSync(mp4Path, outFile);
      report.outFile = outFile;
    }

    return { report, file: outFile || mp4Path, video };
  } finally {
    off();
    await send('Page.stopScreencast').catch(() => {});
  }
}

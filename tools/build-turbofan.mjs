import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// GLTFExporter needs FileReader when running outside a browser.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      if (this.onloadend) this.onloadend();
    });
  }
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../assets/turbofan.glb');
const TAU = Math.PI * 2;

/* --------------------------------------------------------------------------
   Two-spool high-bypass turbofan, teaching model.

   Axis = +X, front (intake) at +X. Every cluster sits at the origin and its
   geometry is authored in absolute engine coordinates, so a spin about the
   cluster origin is a spin about the engine axis. Rotors: N1 = spinner / fan /
   booster / LPT / LP shaft, N2 = HPC / HPT (counter-rotating).

   Blades are true lofted airfoils (NACA-style sections, per-section twist /
   sweep / lean), casings are closed-profile lathes. All geometry is shared
   per blade row, so the GLB stays small.
   -------------------------------------------------------------------------- */

const material = (name, params) => {
  const m = new THREE.MeshStandardMaterial(params);
  m.name = name;
  return m;
};

const M = {
  fan: material('Titanium Fan', { color: 0xcfd6dd, metalness: 1, roughness: 0.26 }),
  spinner: material('Spinner Gloss', { color: 0x14181c, metalness: 0.6, roughness: 0.24 }),
  spiral: material('Spiral White', { color: 0xf2f4f6, metalness: 0.1, roughness: 0.4 }),
  nacelle: material('Nacelle Pearl', { color: 0xd9dee3, metalness: 0.55, roughness: 0.36 }),
  fanCase: material('Case Titanium', { color: 0x8f99a3, metalness: 0.9, roughness: 0.42 }),
  coreCase: material('Core Case Steel', { color: 0x6f757c, metalness: 0.85, roughness: 0.48 }),
  compressor: material('Compressor Steel', { color: 0xb9c0c7, metalness: 1, roughness: 0.3 }),
  vane: material('Guide Vane Steel', { color: 0xa7adb5, metalness: 0.95, roughness: 0.36 }),
  hot: material('Nickel Hot', { color: 0x9a8f7a, metalness: 0.9, roughness: 0.42 }),
  liner: material('Liner Alloy', { color: 0x7a6f5c, metalness: 0.85, roughness: 0.5 }),
  shaft: material('Shaft Steel', { color: 0xd0d5db, metalness: 1, roughness: 0.22 }),
  cast: material('Cast Accessory', { color: 0x4a5058, metalness: 0.7, roughness: 0.58 }),
  fadec: material('FADEC Black', { color: 0x15191c, metalness: 0.5, roughness: 0.55 }),
  accent: material('Accent Orange', { color: 0xe25a20, metalness: 0.3, roughness: 0.42 }),
  rubber: material('Rubber Seal', { color: 0x0a0c0e, metalness: 0.08, roughness: 0.82 }),
};

function part(name) {
  const group = new THREE.Group();
  group.name = name;
  return group;
}

function finish(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function add(group, geo, mat, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const mesh = finish(new THREE.Mesh(geo, mat));
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  group.add(mesh);
  return mesh;
}

function box(w, h, d) {
  return new THREE.BoxGeometry(w, h, d);
}

function cylX(r, len, seg = 48) {
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

function cylY(r, len, seg = 48) {
  return new THREE.CylinderGeometry(r, r, len, seg);
}

function cylZ(r, len, seg = 48) {
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  geo.rotateX(Math.PI / 2);
  return geo;
}

// Ring in the YZ plane, extruded along X (engine axis).
function ringX(outerR, innerR, len, seg = 64) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outerR, 0, TAU, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, innerR, 0, TAU, true);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: len,
    bevelEnabled: false,
    curveSegments: seg,
    steps: 1,
  });
  geo.translate(0, 0, -len / 2);
  geo.rotateY(Math.PI / 2);
  return geo;
}

function torusX(R, tube, seg = 12, radial = 48) {
  const geo = new THREE.TorusGeometry(R, tube, seg, radial);
  geo.rotateY(Math.PI / 2);
  return geo;
}

function sphere(r, w = 24, h = 16) {
  return new THREE.SphereGeometry(r, w, h);
}

// Closed-profile lathe about the X axis. profile = [[radius, x], ...] walked
// around the solid cross-section (outer wall one way, inner wall back).
function latheX(profile, seg = 72) {
  const pts = profile.map(([r, x]) => new THREE.Vector2(Math.max(r, 0.001), x));
  const geo = new THREE.LatheGeometry(pts, seg);
  geo.rotateZ(-Math.PI / 2);
  return fixWinding(geo);
}

// Signed-volume test: flip the winding if the solid came out inside-out.
function fixWinding(geo) {
  const pos = geo.attributes.position;
  const idx = geo.index;
  let volume = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const read = (i, v) => v.fromBufferAttribute(pos, idx ? idx.getX(i) : i);
  const count = idx ? idx.count : pos.count;
  for (let i = 0; i < count; i += 3) {
    read(i, a);
    read(i + 1, b);
    read(i + 2, c);
    volume += a.dot(b.clone().cross(c)) / 6;
  }
  if (volume < 0) {
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const t = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, t);
      }
      idx.needsUpdate = true;
    }
    geo.computeVertexNormals();
  }
  return geo;
}

/* ------------------------------------------------------------- airfoils ---- */

// NACA 4-digit-style closed loop in the (axial, tangential) plane, centred on
// 40% chord. Walks TE -> upper -> LE -> lower, ready to loft.
function airfoilLoop(chord, thick, camber, n = 12, camberPos = 0.4) {
  const m = camber;
  const p = camberPos;
  const yc = (u) =>
    u < p
      ? (m / (p * p)) * (2 * p * u - u * u)
      : (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * u - u * u);
  const dyc = (u) =>
    u < p ? ((2 * m) / (p * p)) * (p - u) : ((2 * m) / ((1 - p) * (1 - p))) * (p - u);
  const yt = (u) =>
    5 *
    thick *
    chord *
    (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  const loop = [];
  for (let i = 0; i < n; i++) {
    const u = 0.5 * (1 + Math.cos((Math.PI * i) / (n - 1))); // TE -> LE
    const theta = Math.atan(dyc(u));
    const y = yt(u);
    loop.push([u * chord - y * Math.sin(theta) - chord * 0.4, yc(u) * chord + y * Math.cos(theta)]);
  }
  for (let i = 1; i < n - 1; i++) {
    const u = 0.5 * (1 - Math.cos((Math.PI * i) / (n - 1))); // LE -> TE
    const theta = Math.atan(dyc(u));
    const y = yt(u);
    loop.push([u * chord + y * Math.sin(theta) - chord * 0.4, yc(u) * chord - y * Math.cos(theta)]);
  }
  return loop;
}

// Loft a blade from root to tip. Section: { r, chord, twist(deg), sweep, lean,
// thick, camber }. Radial = +Y, axial = +X, tangential = +Z.
function loftBlade(sections, n = 12) {
  const rings = sections.map((s) => {
    const tw = (s.twist * Math.PI) / 180;
    const cos = Math.cos(tw);
    const sin = Math.sin(tw);
    return airfoilLoop(s.chord, s.thick, s.camber, n).map(([a, t]) => [
      (s.sweep || 0) + a * cos + t * sin,
      s.r,
      (s.lean || 0) - a * sin + t * cos,
    ]);
  });
  const M = rings[0].length;
  const positions = [];
  for (const ring of rings) for (const p of ring) positions.push(...p);
  const index = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * M + j;
      const b = i * M + ((j + 1) % M);
      const c = (i + 1) * M + j;
      const d = (i + 1) * M + ((j + 1) % M);
      index.push(a, c, b, b, c, d);
    }
  }
  // Root / tip caps as centroid fans.
  for (const [ringIndex, flip] of [[0, false], [rings.length - 1, true]]) {
    const ring = rings[ringIndex];
    const center = [0, 0, 0];
    for (const p of ring) {
      center[0] += p[0] / M;
      center[1] += p[1] / M;
      center[2] += p[2] / M;
    }
    const ci = positions.length / 3;
    positions.push(...center);
    const base = ringIndex * M;
    for (let j = 0; j < M; j++) {
      const a = base + j;
      const b = base + ((j + 1) % M);
      if (flip) index.push(ci, b, a);
      else index.push(ci, a, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return fixWinding(geo);
}

// Evenly spaced blade row about the X axis.
function bladeRing(group, geo, mat, count, x, phase = 0) {
  for (let i = 0; i < count; i++) {
    const mesh = finish(new THREE.Mesh(geo, mat));
    mesh.rotation.x = phase + (i / count) * TAU;
    mesh.position.x = x;
    group.add(mesh);
  }
}

// Compressor / turbine blade sections between hub and tip.
function bladeSections(rootR, tipR, chord, twistRoot, twistTip, thick, camber, sweepTip = 0, steps = 5) {
  const sections = [];
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    sections.push({
      r: rootR + (tipR - rootR) * t,
      chord: chord * (1 - 0.18 * t),
      twist: twistRoot + (twistTip - twistRoot) * t,
      sweep: sweepTip * t * t,
      thick: thick * (1 - 0.35 * t),
      camber,
    });
  }
  return sections;
}

/* --------------------------------------------------------------- front ---- */

function buildSpinner() {
  const g = part('Part_Spinner');
  add(g, latheX([
    [4.35, 24.3], [4.15, 25.2], [3.6, 26.6], [2.8, 28.0], [1.8, 29.2],
    [0.9, 30.1], [0.25, 30.55], [0.02, 30.65],
  ], 64), M.spinner);
  add(g, cylX(4.32, 0.35, 64), M.spinner, [24.35, 0, 0]);
  // The white anti-ice spiral: a helix glued to the cone surface.
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const a = t * TAU * 1.15;
    const r = 4.2 * (1 - t) + 0.28;
    pts.push(new THREE.Vector3(24.5 + t * 5.6, Math.cos(a) * r, Math.sin(a) * r));
  }
  add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.13, 6), M.spiral);
  return g;
}

function buildFan() {
  const g = part('Part_Fan');
  // Wide-chord swept fan: 22 lofted blades, root 55° -> tip 27° twist.
  const sections = [
    { r: 3.9, chord: 5.2, twist: 55, sweep: 0, thick: 0.12, camber: 0.05 },
    { r: 5.4, chord: 5.8, twist: 48, sweep: -0.2, thick: 0.11, camber: 0.05 },
    { r: 7.0, chord: 6.4, twist: 42, sweep: -0.5, thick: 0.1, camber: 0.045 },
    { r: 8.6, chord: 7.0, twist: 37, sweep: -0.9, thick: 0.085, camber: 0.04 },
    { r: 10.1, chord: 7.6, twist: 33, sweep: -1.4, thick: 0.07, camber: 0.035 },
    { r: 11.3, chord: 8.1, twist: 30, sweep: -2.0, thick: 0.055, camber: 0.03 },
    { r: 12.35, chord: 8.4, twist: 27, sweep: -2.6, thick: 0.045, camber: 0.03 },
  ];
  const bladeGeo = loftBlade(sections, 14);
  bladeRing(g, bladeGeo, M.fan, 22, 23.5);
  add(g, ringX(4.35, 1.15, 2.2, 64), M.fan, [23.5, 0, 0]);
  add(g, ringX(3.3, 1.15, 4.6, 48), M.fan, [19.6, 0, 0]); // rear cone to booster
  add(g, torusX(4.3, 0.16, 8, 48), M.shaft, [24.65, 0, 0]);
  return g;
}

function buildIntakeLip() {
  const g = part('Part_IntakeLip');
  add(g, latheX([
    [14.25, 29.6], [14.4, 28.2], [14.35, 26.4], [12.7, 26.4], [12.55, 27.4],
    [12.6, 28.3], [12.95, 29.15], [13.6, 29.75], [14.25, 29.6],
  ], 96), M.nacelle);
  add(g, torusX(13.9, 0.1, 8, 96), M.shaft, [29.55, 0, 0]); // polished lip edge
  return g;
}

function buildFanCase() {
  const g = part('Part_FanCase');
  add(g, latheX([
    [13.0, 26.3], [13.4, 25.0], [13.45, 22.0], [13.3, 20.2], [13.0, 19.6],
    [12.55, 19.6], [12.55, 26.3], [13.0, 26.3],
  ], 96), M.fanCase);
  add(g, ringX(13.75, 13.0, 0.5, 96), M.fanCase, [26.15, 0, 0]); // front flange
  add(g, ringX(13.65, 12.9, 0.5, 96), M.fanCase, [19.85, 0, 0]); // rear flange
  add(g, torusX(13.42, 0.14, 8, 96), M.coreCase, [23.0, 0, 0]); // containment band
  // FADEC mounting pads on the +Z side.
  for (const x of [19.6, 22.4]) {
    add(g, box(1.6, 1.2, 0.5), M.fanCase, [x, 0, 13.35]);
  }
  return g;
}

function buildOGV() {
  const g = part('Part_OGV');
  const geo = loftBlade(bladeSections(6.8, 12.3, 2.6, 20, 12, 0.08, 0.04), 10);
  bladeRing(g, geo, M.vane, 28, 18.3);
  add(g, ringX(7.15, 6.6, 1.2, 64), M.coreCase, [18.3, 0, 0]);
  return g;
}

function buildFrontBearing() {
  const g = part('Part_FrontBearing');
  add(g, torusX(2.45, 0.28, 12, 40), M.shaft, [19.9, 0, 0]);
  add(g, torusX(1.45, 0.22, 10, 32), M.shaft, [19.9, 0, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    add(g, sphere(0.3), M.shaft, [19.9, Math.cos(a) * 1.95, Math.sin(a) * 1.95]);
  }
  add(g, ringX(3.1, 2.7, 1.3, 48), M.coreCase, [19.9, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    add(g, box(0.9, 3.6, 0.4), M.coreCase, [19.9, Math.cos(a) * 4.6, Math.sin(a) * 4.6], [a, 0, 0]);
  }
  return g;
}

/* --------------------------------------------------------- compressor ---- */

function buildBooster() {
  const g = part('Part_Booster');
  add(g, latheX([
    [1.3, 17.5], [3.2, 17.1], [3.35, 15.6], [3.5, 14.1], [3.6, 12.9],
    [2.0, 12.6], [1.3, 12.6], [1.3, 17.5],
  ], 64), M.compressor);
  const stages = [
    { x: 16.8, hub: 3.28, tip: 6.2, blades: 26 },
    { x: 15.3, hub: 3.42, tip: 5.9, blades: 26 },
    { x: 13.8, hub: 3.55, tip: 5.6, blades: 24 },
  ];
  for (const s of stages) {
    const geo = loftBlade(bladeSections(s.hub - 0.15, s.tip, 2.2, 45, 30, 0.1, 0.05), 10);
    bladeRing(g, geo, M.fan, s.blades, s.x);
    add(g, torusX(s.hub + 0.05, 0.12, 8, 48), M.compressor, [s.x, 0, 0]);
  }
  return g;
}

function buildHPC() {
  const g = part('Part_HPC');
  // Six-stage drum on the HP shaft; the LP shaft passes through the bore.
  add(g, latheX([
    [2.05, 13.0], [3.25, 12.4], [3.4, 11.5], [3.5, 10], [3.6, 8.5], [3.68, 7],
    [3.74, 5.5], [3.8, 4], [3.8, 3.4], [2.0, 3.0], [2.05, 3.0], [2.05, 13.0],
  ], 64), M.compressor);
  const stages = [
    { x: 11.5, hub: 3.42, tip: 5.2, blades: 26 },
    { x: 10.0, hub: 3.52, tip: 4.95, blades: 26 },
    { x: 8.5, hub: 3.62, tip: 4.7, blades: 24 },
    { x: 7.0, hub: 3.7, tip: 4.45, blades: 24 },
    { x: 5.5, hub: 3.75, tip: 4.2, blades: 22 },
    { x: 4.0, hub: 3.8, tip: 3.95, blades: 22 },
  ];
  for (const s of stages) {
    const geo = loftBlade(bladeSections(s.hub - 0.15, s.tip, 1.9, 42, 28, 0.09, 0.05), 9);
    bladeRing(g, geo, M.compressor, s.blades, s.x);
    add(g, torusX(s.hub + 0.04, 0.1, 8, 48), M.compressor, [s.x, 0, 0]);
  }
  // HP shaft: hollow, spins with the drum, drives the HPT at the back.
  add(g, ringX(1.98, 1.3, 17.9, 48), M.shaft, [3.05, 0, 0]);
  add(g, torusX(1.98, 0.14, 8, 40), M.shaft, [-5.7, 0, 0]);
  return g;
}

function buildHPCStator() {
  const g = part('Part_HPCStator');
  const rings = [
    { x: 12.3, inner: 3.3, outer: 5.55, count: 24 }, // IGV
    { x: 10.75, inner: 3.45, outer: 5.3, count: 26 },
    { x: 9.25, inner: 3.55, outer: 5.05, count: 24 },
    { x: 7.75, inner: 3.63, outer: 4.8, count: 24 },
    { x: 6.25, inner: 3.7, outer: 4.55, count: 22 },
    { x: 4.75, inner: 3.75, outer: 4.3, count: 22 },
    { x: 3.3, inner: 3.7, outer: 4.15, count: 20 }, // exit guide vane
  ];
  for (const r of rings) {
    const geo = loftBlade(bladeSections(r.inner, r.outer, 1.7, -32, -24, 0.09, 0.06, 0, 4), 9);
    bladeRing(g, geo, M.vane, r.count, r.x, 0.06);
  }
  return g;
}

/* ---------------------------------------------------------- hot section ---- */

function buildCoreCase() {
  const g = part('Part_CoreCase');
  add(g, latheX([
    [7.0, 18.5], [6.6, 14], [6.0, 12], [5.6, 8], [5.3, 4], [5.9, 2], [6.1, 0],
    [6.0, -3], [5.5, -5], [5.8, -7], [6.2, -10], [6.6, -13], [6.8, -14.5],
    [6.35, -14.5], [6.15, -13], [5.75, -10], [5.35, -7], [5.05, -5], [5.55, -3],
    [5.65, 0], [5.45, 2], [4.85, 4], [5.15, 8], [5.55, 12], [6.15, 14], [6.55, 18.5],
    [7.0, 18.5],
  ], 96), M.coreCase);
  add(g, ringX(7.3, 6.55, 0.5, 72), M.coreCase, [18.3, 0, 0]); // front flange
  add(g, ringX(7.1, 6.35, 0.5, 72), M.coreCase, [-14.3, 0, 0]); // rear flange
  // LPT stator rows hang from the turbine case.
  const stators = [
    { x: -8.7, inner: 2.65, outer: 5.1, count: 34 },
    { x: -10.9, inner: 2.55, outer: 5.6, count: 38 },
    { x: -13.1, inner: 2.45, outer: 6.1, count: 42 },
  ];
  for (const s of stators) {
    const geo = loftBlade(bladeSections(s.inner, s.outer, 2.2, -30, -22, 0.12, 0.1, 0, 4), 9);
    bladeRing(g, geo, M.hot, s.count, s.x, 0.05);
  }
  // External bleed-air pipe: HPC exit to the combustor case.
  const pipePts = [
    new THREE.Vector3(4.5, 4.9, 2.6),
    new THREE.Vector3(3.0, 5.6, 3.0),
    new THREE.Vector3(1.0, 6.0, 2.8),
    new THREE.Vector3(-1.0, 6.0, 2.2),
  ];
  add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipePts), 24, 0.16, 8), M.shaft);
  return g;
}

function buildCombustor() {
  const g = part('Part_Combustor');
  // Annular liner: dome at the front, turbine exit at the back.
  add(g, latheX([
    [5.05, 2.2], [5.15, 0.5], [5.0, -1.5], [4.7, -3.2], [3.3, -3.2],
    [3.25, -1.5], [3.35, 0.5], [3.5, 2.2], [3.7, 2.9], [4.25, 3.15],
    [4.8, 2.9], [5.05, 2.2],
  ], 72), M.liner);
  // Dilution-hole rows (dark inserts read as holes at this scale).
  for (const [x, r] of [[-0.4, 5.08], [-1.6, 4.9]]) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      add(g, cylY(0.17, 0.3, 10), M.rubber, [x, Math.cos(a) * r, Math.sin(a) * r], [a, 0, 0]);
    }
  }
  // Two igniter bosses on the top.
  for (const a of [0.35, -0.35]) {
    add(g, cylY(0.3, 1.0, 12), M.shaft, [1.6, Math.cos(a) * 5.35, Math.sin(a) * 5.35], [a, 0, 0]);
  }
  return g;
}

function buildFuelNozzles() {
  const g = part('Part_FuelNozzles');
  add(g, torusX(5.35, 0.18, 8, 64), M.shaft, [3.35, 0, 0]); // manifold
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const y = Math.cos(a);
    const z = Math.sin(a);
    add(g, cylY(0.26, 1.7, 12), M.hot, [2.9, y * 4.6, z * 4.6], [a, 0, 0]);
    add(g, sphere(0.3, 12, 8), M.hot, [2.9, y * 3.8, z * 3.8]);
    add(g, cylY(0.1, 0.9, 8), M.shaft, [3.35, y * 5.0, z * 5.0], [a, 0, 0]);
  }
  return g;
}

function buildHPTNGV() {
  const g = part('Part_HPTNGV');
  const geo = loftBlade(bladeSections(2.85, 4.55, 2.2, -38, -30, 0.14, 0.14, 0, 5), 10);
  bladeRing(g, geo, M.hot, 24, -4.3);
  add(g, ringX(4.75, 4.5, 0.7, 64), M.hot, [-4.3, 0, 0]);
  add(g, ringX(3.0, 2.6, 0.7, 48), M.hot, [-4.3, 0, 0]);
  return g;
}

function buildHPT() {
  const g = part('Part_HPT');
  const geo = loftBlade(bladeSections(2.8, 4.3, 2.0, 36, 26, 0.16, 0.12), 10);
  bladeRing(g, geo, M.hot, 32, -5.6);
  add(g, ringX(3.0, 1.98, 1.1, 64), M.hot, [-5.6, 0, 0]);
  add(g, ringX(2.4, 1.98, 0.5, 48), M.hot, [-6.3, 0, 0]); // rear seal land
  return g;
}

function buildLPT() {
  const g = part('Part_LPT');
  const stages = [
    { x: -7.6, hub: 2.7, tip: 4.8, blades: 34 },
    { x: -9.8, hub: 2.6, tip: 5.3, blades: 38 },
    { x: -12.0, hub: 2.5, tip: 5.8, blades: 42 },
  ];
  for (const s of stages) {
    const geo = loftBlade(bladeSections(s.hub - 0.15, s.tip, 2.4, 34, 24, 0.14, 0.1), 10);
    bladeRing(g, geo, M.hot, s.blades, s.x);
    add(g, ringX(s.hub + 0.15, 1.15, 0.9, 48), M.hot, [s.x, 0, 0]);
  }
  add(g, ringX(2.45, 1.15, 5.6, 48), M.hot, [-9.8, 0, 0]); // drum between disks
  return g;
}

function buildLPShaft() {
  const g = part('Part_LPShaft');
  add(g, cylX(1.05, 38.1, 32), M.shaft, [4.85, 0, 0]); // -14.2 .. 23.9
  add(g, cylX(1.45, 1.6, 32), M.shaft, [19.9, 0, 0]); // front bearing seat
  add(g, torusX(1.3, 0.16, 8, 32), M.shaft, [17.6, 0, 0]);
  add(g, torusX(1.3, 0.16, 8, 32), M.shaft, [-13.6, 0, 0]);
  return g;
}

/* ---------------------------------------------------------------- back ---- */

function buildTurbineFrame() {
  const g = part('Part_TurbineFrame');
  add(g, ringX(6.65, 2.0, 1.4, 72), M.coreCase, [-14.5, 0, 0]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    add(g, box(1.0, 4.6, 0.4), M.coreCase, [-14.5, Math.cos(a) * 4.3, Math.sin(a) * 4.3], [a, 0, 0]);
  }
  add(g, ringX(2.0, 1.3, 2.2, 48), M.coreCase, [-14.5, 0, 0]);
  add(g, torusX(1.6, 0.2, 10, 32), M.shaft, [-14.5, 0, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    add(g, sphere(0.24), M.shaft, [-14.5, Math.cos(a) * 1.6, Math.sin(a) * 1.6]);
  }
  return g;
}

function buildTailCone() {
  const g = part('Part_TailCone');
  add(g, latheX([
    [2.55, -14.9], [2.3, -16.5], [1.8, -18.5], [1.2, -20.5], [0.6, -22.2],
    [0.12, -23.4], [0.02, -23.6],
  ], 48), M.coreCase);
  add(g, ringX(2.55, 1.1, 0.4, 48), M.coreCase, [-14.9, 0, 0]);
  return g;
}

function buildCoreNozzle() {
  const g = part('Part_CoreNozzle');
  add(g, latheX([
    [6.75, -14.6], [6.3, -16.5], [5.8, -18.2], [5.45, -19.8], [5.1, -19.8],
    [5.45, -18.2], [5.9, -16.5], [6.35, -14.6], [6.75, -14.6],
  ], 72), M.hot);
  add(g, torusX(6.5, 0.12, 8, 72), M.coreCase, [-15.6, 0, 0]);
  add(g, torusX(5.9, 0.12, 8, 72), M.coreCase, [-17.8, 0, 0]);
  return g;
}

/* ------------------------------------------------------------- nacelle ---- */

function buildFanCowl() {
  const g = part('Part_FanCowl');
  add(g, latheX([
    [14.35, 26.4], [14.5, 21], [14.35, 14], [14.0, 7], [13.5, 0], [12.9, -7],
    [12.2, -13], [11.5, -17], [11.15, -19.2], [10.7, -19.2], [11.05, -17],
    [11.75, -13], [12.45, -7], [13.05, 0], [13.55, 7], [13.9, 14], [14.05, 21],
    [13.9, 26.4], [14.35, 26.4],
  ], 96), M.nacelle);
  // Acoustic bulkhead ring inside the bypass duct, and a paint band.
  add(g, torusX(13.95, 0.1, 8, 96), M.coreCase, [16.0, 0, 0]);
  add(g, ringX(14.42, 14.3, 0.35, 96), M.accent, [22.6, 0, 0]);
  return g;
}

function buildBypassNozzle() {
  const g = part('Part_BypassNozzle');
  add(g, latheX([
    [11.15, -19.2], [10.7, -21.0], [10.3, -22.5], [9.95, -22.5], [10.35, -21.0],
    [10.7, -19.2], [11.15, -19.2],
  ], 72), M.nacelle);
  add(g, ringX(10.45, 10.1, 0.25, 72), M.accent, [-22.35, 0, 0]);
  return g;
}

/* ---------------------------------------------------------- accessories ---- */

function buildAGB() {
  const g = part('Part_AGB');
  add(g, box(7.5, 3.2, 5.0), M.cast, [4, -9.3, 0]);
  add(g, cylY(1.0, 3.4, 24), M.cast, [4, -6.4, 0]); // bevel-gear tower to the core
  add(g, cylY(1.35, 0.5, 24), M.shaft, [4, -7.6, 0]);
  add(g, cylZ(1.3, 0.9, 24), M.cast, [1.8, -9.3, 2.8]); // fuel pump
  add(g, cylZ(1.0, 0.8, 24), M.cast, [5.6, -9.3, 2.8]); // hyd pump
  add(g, cylY(0.8, 2.0, 20), M.shaft, [6.8, -9.0, -1.6]); // oil filter
  add(g, box(2.2, 1.4, 1.2), M.fadec, [0.6, -8.2, -2.2]);
  // Fuel line up to the nozzle manifold.
  const pts = [
    new THREE.Vector3(1.8, -8.6, 3.2),
    new THREE.Vector3(1.0, -5.0, 4.6),
    new THREE.Vector3(2.0, -1.0, 5.6),
    new THREE.Vector3(3.3, 2.5, 5.4),
    new THREE.Vector3(3.35, 4.4, 3.2),
  ];
  add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.12, 8), M.shaft);
  return g;
}

function buildFADEC() {
  const g = part('Part_FADEC');
  add(g, box(5.5, 3.6, 1.5), M.fadec, [21, 0, 14.35]);
  for (let i = 0; i < 6; i++) {
    add(g, box(0.18, 3.4, 0.5), M.fadec, [18.9 + i * 0.85, 0, 15.2]);
  }
  add(g, box(1.8, 1.2, 0.8), M.accent, [19.2, -0.9, 15.2]);
  add(g, box(1.8, 1.2, 0.8), M.shaft, [22.6, -0.9, 15.2]);
  for (const x of [19.6, 22.4]) {
    add(g, cylZ(0.3, 1.0, 12), M.shaft, [x, 1.2, 13.7]);
  }
  return g;
}

function buildMounts() {
  const g = part('Part_Mounts');
  // Front thrust mount on the fan case top.
  add(g, box(4.5, 1.6, 2.6), M.coreCase, [22, 14.6, 0]);
  add(g, box(1.2, 2.4, 0.8), M.coreCase, [20.6, 13.4, 0], [0, 0, 0.35]);
  add(g, box(1.2, 2.4, 0.8), M.coreCase, [23.4, 13.4, 0], [0, 0, -0.35]);
  add(g, cylZ(0.45, 3.0, 16), M.shaft, [22, 15.2, 0]);
  // Rear mount on the cowl.
  add(g, box(3.5, 1.4, 2.2), M.coreCase, [-12, 12.9, 0]);
  add(g, box(1.0, 2.0, 0.7), M.coreCase, [-12, 11.8, 0]);
  add(g, cylZ(0.4, 2.6, 16), M.shaft, [-12, 13.4, 0]);
  return g;
}

/* ---------------------------------------------------------------- export ---- */

// Collapse each part to one mesh per material. Baking every mesh's transform
// into a merged geometry removes the duplicate meshes that gltf-transform's
// `instance` pass would otherwise hoist to the scene root (detaching blades
// from their Part_ group, so they would not explode or spin). It also cuts
// draw calls from ~900 to ~100. UVs are dropped: the viewer shades in object
// space and the optimizer prunes unused UVs anyway.
function compactPart(group) {
  group.updateMatrixWorld(true);
  // Bake transforms relative to the group (not world): a cluster that carries
  // its own position/rotation must survive compaction exactly once, matching
  // the tricycle builder. For identity groups this is a no-op.
  const toLocal = group.matrixWorld.clone().invert();
  const meshes = [];
  group.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  const byMaterial = new Map();
  for (const mesh of meshes) {
    let geo = mesh.geometry.clone().applyMatrix4(toLocal.clone().multiply(mesh.matrixWorld));
    if (geo.index) geo = geo.toNonIndexed();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    }
    if (!byMaterial.has(mesh.material.uuid)) {
      byMaterial.set(mesh.material.uuid, { material: mesh.material, geos: [] });
    }
    byMaterial.get(mesh.material.uuid).geos.push(geo);
  }
  group.clear();
  for (const { material, geos } of byMaterial.values()) {
    const merged = mergeGeometries(geos, false);
    group.add(finish(new THREE.Mesh(merged, material)));
    for (const geo of geos) geo.dispose();
  }
  return group;
}

const root = new THREE.Group();
root.name = 'TurbofanAssembly';

const parts = [
  buildSpinner(),
  buildFan(),
  buildIntakeLip(),
  buildFanCase(),
  buildOGV(),
  buildFrontBearing(),
  buildBooster(),
  buildHPC(),
  buildHPCStator(),
  buildCoreCase(),
  buildCombustor(),
  buildFuelNozzles(),
  buildHPTNGV(),
  buildHPT(),
  buildLPT(),
  buildLPShaft(),
  buildTurbineFrame(),
  buildTailCone(),
  buildCoreNozzle(),
  buildFanCowl(),
  buildBypassNozzle(),
  buildAGB(),
  buildFADEC(),
  buildMounts(),
];

for (const p of parts) root.add(compactPart(p));
root.updateMatrixWorld(true);

const bounds = new THREE.Box3().setFromObject(root);
const holder = new THREE.Scene();
holder.name = 'ExportScene';
holder.add(root);

let triangles = 0;
root.traverse((o) => {
  if (o.isMesh) {
    const g = o.geometry;
    const count = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    triangles += count;
  }
});

const exporter = new GLTFExporter();
exporter.parse(
  holder,
  (result) => {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, Buffer.from(result));
    const size = fs.statSync(OUT).size;
    console.log(`Wrote ${OUT}`);
    console.log(`Parts (${parts.length}): ${parts.map((p) => p.name).join(', ')}`);
    console.log(`Triangles: ${Math.round(triangles)}  GLB: ${(size / 1024 / 1024).toFixed(2)} MB`);
    console.log(
      'Bounds:',
      bounds.min.toArray().map((n) => n.toFixed(2)).join(', '),
      '→',
      bounds.max.toArray().map((n) => n.toFixed(2)).join(', ')
    );
  },
  (error) => {
    console.error(error);
    process.exitCode = 1;
  },
  { binary: true, onlyVisible: true }
);
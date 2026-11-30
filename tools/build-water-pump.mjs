import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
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
const OUT = path.resolve(__dirname, '../assets/water-pump.glb');
const TAU = Math.PI * 2;

const material = (name, params) => {
  const m = new THREE.MeshStandardMaterial(params);
  m.name = name;
  return m;
};

// Palette chosen from a very ordinary Chinese household pump: deep green
// castings, a black drip-proof motor, brass wet end, and a cream nameplate.
const M = {
  green: material('Pump Green', { color: 0x1d5a49, metalness: 0.45, roughness: 0.44 }),
  greenDark: material('Pump Dark Green', { color: 0x113a30, metalness: 0.4, roughness: 0.52 }),
  black: material('Motor Black', { color: 0x15191c, metalness: 0.55, roughness: 0.56 }),
  steel: material('Machined Steel', { color: 0xb9c0c7, metalness: 1, roughness: 0.3 }),
  cast: material('Cast Iron', { color: 0x3b4248, metalness: 0.7, roughness: 0.58 }),
  brass: material('Brass Impeller', { color: 0xc99445, metalness: 1, roughness: 0.3 }),
  copper: material('Copper Winding', { color: 0xb4682e, metalness: 0.9, roughness: 0.38 }),
  rubber: material('Rubber Seal', { color: 0x0a0c0e, metalness: 0.08, roughness: 0.82 }),
  ceramic: material('Ceramic Seal', { color: 0xd9dde2, metalness: 0.2, roughness: 0.28 }),
  plastic: material('Plastic Black', { color: 0x0f1215, metalness: 0.2, roughness: 0.6 }),
  label: material('Label Cream', { color: 0xd9d3c3, metalness: 0.05, roughness: 0.74 }),
  red: material('Red Accent', { color: 0xc53b2a, metalness: 0.3, roughness: 0.42 }),
  chrome: material('Chrome', { color: 0xe0e7ef, metalness: 1, roughness: 0.12 }),
};

function part(name, position = [0, 0, 0]) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...position);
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

// Ring in the YZ plane, extruded along X (motor axis).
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

// Torus with its normal along X (axis = motor axis).
function torusX(R, tube, seg = 12, radial = 48) {
  const geo = new THREE.TorusGeometry(R, tube, seg, radial);
  geo.rotateY(Math.PI / 2);
  return geo;
}

// Ring in the XZ plane, extruded along Y (vertical pipes and flanges).
function ringY(outerR, innerR, len, seg = 64) {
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
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function torusY(R, tube, seg = 12, radial = 48) {
  const geo = new THREE.TorusGeometry(R, tube, seg, radial);
  geo.rotateX(Math.PI / 2);
  return geo;
}

function sphere(r, w = 24, h = 16) {
  return new THREE.SphereGeometry(r, w, h);
}

/* ---------------------------------------------------------------- base ---- */

function buildBase() {
  const base = part('Part_Base');

  add(base, box(52, 1.2, 22), M.greenDark, [0, 0.6, 0]);

  // Four rubber feet and two cast mounting rails.
  for (const x of [-22, 22]) {
    for (const z of [-9, 9]) {
      add(base, cylY(1.15, 0.55, 20), M.rubber, [x, 0.28, z]);
    }
  }
  add(base, box(20, 1.8, 14), M.greenDark, [-9, 1.5, 0]);
  add(base, box(12, 1.8, 14), M.greenDark, [11, 1.5, 0]);

  // Motor feet and the pump pedestal are part of the base casting.
  add(base, box(4.2, 6.2, 12), M.greenDark, [-14, 4.3, 0]);
  add(base, box(4.2, 6.2, 12), M.greenDark, [-4, 4.3, 0]);
  add(base, box(8, 6.6, 12), M.greenDark, [10.5, 4.5, 0]);

  // A small drain channel on the plate, just enough to read as a casting.
  add(base, box(30, 0.25, 0.7), M.greenDark, [0, 1.23, 7.2]);
  return base;
}

/* ------------------------------------------------------------- motor ------ */

function buildFanCover() {
  const g = part('Part_FanCover', [-22.2, 15.5, 0]);

  add(g, ringX(8.4, 8.0, 3.6, 64), M.greenDark);
  add(g, cylX(8.3, 0.45, 64), M.greenDark, [-1.85, 0, 0]);

  // Five radial guard bars across the open back: the fan stays visible.
  for (let i = 0; i < 5; i++) {
    const bar = add(g, box(0.38, 15.8, 0.55), M.greenDark, [-1.95, 0, 0]);
    bar.rotation.x = (i / 5) * Math.PI;
  }
  add(g, cylX(1.9, 0.5, 32), M.greenDark, [-1.98, 0, 0]);
  add(g, cylX(0.42, 0.8, 20), M.steel, [-2.2, 0, 0]);
  return g;
}

function buildFan() {
  const g = part('Part_Fan', [-21.6, 15.5, 0]);

  add(g, cylX(1.7, 1.4, 32), M.black);
  add(g, cylX(0.5, 1.8, 20), M.steel, [0.2, 0, 0]);

  for (let i = 0; i < 7; i++) {
    const holder = new THREE.Group();
    holder.rotation.x = (i / 7) * TAU;
    const blade = finish(new THREE.Mesh(box(0.38, 6.2, 1.55), M.black));
    blade.position.set(0, 3.55, 0);
    blade.rotation.y = 0.42;
    holder.add(blade);
    g.add(holder);
  }
  return g;
}

function buildRearCap() {
  const g = part('Part_MotorRearCap', [-19.0, 15.5, 0]);

  add(g, cylX(8.2, 2.2, 64), M.green);
  add(g, cylX(2.45, 2.9, 32), M.green, [0.35, 0, 0]);

  // Rear bearing, kept inside the end cap: a small ring of balls.
  add(g, torusX(2.15, 0.22, 10, 32), M.steel, [1.0, 0, 0]);
  add(g, torusX(1.2, 0.18, 8, 24), M.steel, [1.0, 0, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    add(g, sphere(0.28), M.steel, [1.0, Math.cos(a) * 1.65, Math.sin(a) * 1.65]);
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * TAU;
    add(g, cylX(0.25, 3.4, 16), M.steel, [0.2, Math.cos(a) * 6.9, Math.sin(a) * 6.9]);
  }
  return g;
}

function buildMotorHousing() {
  const g = part('Part_MotorHousing', [-9.0, 15.5, 0]);

  add(g, ringX(8.0, 7.2, 18, 64), M.green);

  // Twelve cooling fins running the length of the barrel.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    add(g, box(16.2, 1.35, 0.42), M.greenDark, [0, Math.cos(a) * 8.45, Math.sin(a) * 8.45], [a, 0, 0]);
  }

  // Cream nameplate on the visible +Z side, readable in the exploded view.
  add(g, box(6.6, 3.2, 0.16), M.label, [0.4, 0, 8.12]);
  add(g, box(5.4, 0.28, 0.05), M.greenDark, [0.4, 0.95, 8.22]);
  add(g, box(4.6, 0.24, 0.05), M.greenDark, [0.4, 0.35, 8.22]);
  add(g, box(5.0, 0.24, 0.05), M.greenDark, [0.4, -0.25, 8.22]);
  add(g, box(3.4, 0.24, 0.05), M.greenDark, [0.4, -0.85, 8.22]);
  return g;
}

function buildStator() {
  const g = part('Part_Stator', [-9.0, 15.5, 0]);

  add(g, cylX(6.55, 14, 64), M.cast);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    add(g, box(14.1, 0.72, 0.3), M.cast, [0, Math.cos(a) * 6.45, Math.sin(a) * 6.45], [a, 0, 0]);
  }

  // Copper end windings and the bars that run through the slots.
  for (const x of [-6.9, 6.9]) {
    add(g, torusX(5.55, 0.72, 12, 40), M.copper, [x, 0, 0]);
    add(g, cylX(4.9, 0.32, 48), M.copper, [x, 0, 0]);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    add(g, box(13.2, 0.45, 0.45), M.copper, [0, Math.cos(a) * 6.05, Math.sin(a) * 6.05], [a, 0, 0]);
  }
  return g;
}

function buildRotor() {
  const g = part('Part_Rotor', [-4.0, 15.5, 0]);

  // Shaft local -15..+15 = world -19..+11.
  add(g, cylX(1.1, 30, 32), M.steel);
  add(g, cylX(5.15, 13, 64), M.cast, [-5, 0, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    add(g, box(12.8, 0.42, 0.42), M.copper, [-5, Math.cos(a) * 5.1, Math.sin(a) * 5.1], [a, 0, 0]);
  }

  // Cooling fins on the rotor ends, and the shaft shoulder at the wet end.
  for (const x of [-11.4, 1.4]) {
    add(g, cylX(3.0, 0.35, 40), M.steel, [x, 0, 0]);
  }
  add(g, cylX(1.45, 1.2, 24), M.steel, [13.4, 0, 0]);
  return g;
}

function buildFrontCap() {
  const g = part('Part_MotorFrontCap', [1.3, 15.5, 0]);

  add(g, cylX(8.2, 2.6, 64), M.green);
  add(g, ringX(8.8, 7.3, 0.45, 64), M.green, [1.25, 0, 0]);
  add(g, cylX(2.8, 2.2, 32), M.green, [1.0, 0, 0]);

  // Seal housing reaches from the end cap toward the volute.
  add(g, cylX(3.2, 4.4, 48), M.green, [3.5, 0, 0]);
  add(g, ringX(4.0, 3.2, 0.45, 48), M.green, [5.7, 0, 0]);

  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * TAU;
    add(g, cylX(0.28, 2.8, 16), M.steel, [0.4, Math.cos(a) * 6.9, Math.sin(a) * 6.9]);
  }
  return g;
}

function buildBearing() {
  const g = part('Part_Bearing', [1.8, 15.5, 0]);

  add(g, torusX(2.25, 0.3, 12, 40), M.steel);
  add(g, torusX(1.15, 0.2, 8, 32), M.steel);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    add(g, sphere(0.3), M.steel, [0, Math.cos(a) * 1.72, Math.sin(a) * 1.72]);
  }
  return g;
}

function buildTerminalBox() {
  const g = part('Part_TerminalBox', [-10.0, 25.0, 0]);

  add(g, box(7.0, 4.5, 6.0), M.plastic);
  add(g, box(7.2, 0.45, 6.2), M.plastic, [0, 2.45, 0]);
  add(g, box(4.4, 1.2, 3.0), M.black, [0, 1.3, 0]);
  for (const x of [-1.4, -0.5, 0.4, 1.3]) {
    add(g, cylY(0.22, 1.5, 16), M.brass, [x, 2.0, 0]);
  }
  add(g, cylX(0.65, 1.2, 20), M.plastic, [4.0, 0.2, 0]);
  add(g, cylX(0.35, 0.8, 16), M.rubber, [4.55, 0.2, 0]);
  return g;
}

function buildCapacitor() {
  const g = part('Part_Capacitor', [-13.5, 25.0, 4.0]);

  add(g, cylY(1.45, 4.0, 32), M.chrome);
  add(g, cylY(1.5, 0.4, 32), M.plastic, [0, 2.1, 0]);
  add(g, cylY(0.22, 0.8, 16), M.brass, [0.5, 2.5, 0]);
  add(g, cylY(0.22, 0.8, 16), M.brass, [-0.5, 2.5, 0]);
  add(g, box(0.9, 1.4, 0.08), M.label, [0, 0.6, 1.42]);
  return g;
}

function buildPressureTank() {
  const g = part('Part_PressureTank', [-1.0, 26.5, 0]);

  add(g, cylX(3.0, 8.0, 48), M.green);
  for (const x of [-4.0, 4.0]) {
    const cap = new THREE.Mesh(sphere(3.0, 32, 20), M.green);
    cap.scale.x = 0.45;
    cap.position.set(x, 0, 0);
    finish(cap);
    g.add(cap);
  }
  add(g, torusX(2.85, 0.18, 8, 48), M.greenDark, [0, 0, 0]);
  add(g, cylX(0.5, 1.0, 16), M.brass, [4.7, 0, 0]);
  add(g, cylX(0.22, 0.5, 12), M.black, [5.2, 0, 0]);
  add(g, box(2.0, 1.4, 5.0), M.greenDark, [-2.5, -3.4, 0]);
  add(g, box(2.0, 1.4, 5.0), M.greenDark, [2.5, -3.4, 0]);
  return g;
}

/* ------------------------------------------------------------- wet end ---- */

function buildMechanicalSeal() {
  const g = part('Part_MechanicalSeal', [5.2, 15.5, 0]);

  // Stationary ceramic seat, rotating carbon ring, spring and rubber boot.
  add(g, cylX(2.75, 0.55, 40), M.ceramic, [-0.95, 0, 0]);
  add(g, cylX(2.6, 0.7, 40), M.cast, [0.05, 0, 0]);
  add(g, torusX(1.75, 0.22, 8, 32), M.steel, [0.75, 0, 0]);
  add(g, torusX(1.75, 0.22, 8, 32), M.steel, [1.15, 0, 0]);
  add(g, torusX(1.75, 0.22, 8, 32), M.steel, [1.55, 0, 0]);
  add(g, cylX(1.65, 1.4, 32), M.rubber, [2.3, 0, 0]);
  add(g, cylX(1.85, 0.28, 32), M.rubber, [1.5, 0, 0]);
  return g;
}

function buildImpeller() {
  const g = part('Part_Impeller', [10.5, 15.5, 0]);

  add(g, cylX(6.8, 0.8, 64), M.brass, [-1.15, 0, 0]);
  add(g, cylX(1.85, 3.2, 32), M.brass, [-0.55, 0, 0]);
  add(g, cylX(1.15, 1.3, 24), M.steel, [-2.05, 0, 0]);

  // Backward-curved vanes. The 2D shape is radial (x) / tangential (y),
  // extruded along the shaft and then rotated into the YZ plane.
  const shape = new THREE.Shape();
  shape.moveTo(2.0, -0.62);
  shape.quadraticCurveTo(4.4, -0.9, 6.55, 0.45);
  shape.lineTo(6.55, 1.32);
  shape.quadraticCurveTo(4.4, 0.05, 2.0, 0.26);
  shape.closePath();
  const vaneGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 2.35,
    bevelEnabled: false,
    curveSegments: 14,
    steps: 1,
  });
  vaneGeo.translate(0, 0, -1.175);
  vaneGeo.rotateY(-Math.PI / 2);

  for (let i = 0; i < 6; i++) {
    const vane = finish(new THREE.Mesh(vaneGeo, M.brass));
    vane.rotation.x = (i / 6) * TAU;
    vane.position.x = 0.35;
    g.add(vane);
  }

  // A small balance boss on the front of the hub.
  add(g, cylX(1.3, 0.65, 24), M.brass, [1.1, 0, 0]);
  return g;
}

function buildVolute() {
  const g = part('Part_Volute', [10.5, 15.5, 0]);

  add(g, ringX(9.5, 8.55, 5.2, 72), M.green);
  add(g, ringX(9.5, 3.35, 0.8, 72), M.green, [-2.65, 0, 0]);
  add(g, ringX(3.8, 1.25, 2.6, 48), M.green, [-1.8, 0, 0]);
  add(g, ringX(4.15, 3.5, 0.5, 48), M.green, [-0.55, 0, 0]);

  // Tangential outlet neck at the top of the volute.
  add(g, cylY(3.2, 3.6, 48), M.green, [0, 9.35, 0]);
  add(g, ringY(4.0, 3.1, 0.45, 48), M.green, [0, 10.8, 0]);

  // A cast boss at the bottom for the drain plug.
  add(g, cylY(1.0, 1.5, 24), M.green, [0, -9.1, 0]);
  add(g, cylY(0.55, 1.0, 16), M.brass, [0, -9.8, 0]);
  return g;
}

function buildOring() {
  const g = part('Part_Oring', [13.2, 15.5, 0]);
  add(g, torusX(8.85, 0.3, 12, 72), M.rubber);
  return g;
}

function buildPumpCover() {
  const g = part('Part_PumpCover', [13.9, 15.5, 0]);

  add(g, ringX(9.5, 3.6, 1.4, 72), M.green);
  add(g, ringX(3.6, 2.8, 6.0, 48), M.green, [3.7, 0, 0]);
  add(g, ringX(4.6, 2.8, 0.6, 48), M.green, [6.7, 0, 0]);

  // Six cover bolts around the rim.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    add(g, cylX(0.65, 1.9, 20), M.green, [0.1, Math.cos(a) * 8.4, Math.sin(a) * 8.4]);
  }

  // Priming plug: the one thing every self-priming pump owner must know.
  add(g, cylY(1.0, 1.2, 6), M.brass, [0, 8.9, 0]);
  add(g, cylY(0.55, 0.9, 6), M.brass, [0, 9.6, 0]);
  return g;
}

function buildCheckValve() {
  const g = part('Part_CheckValve', [17.8, 15.5, 0]);

  // Seat ring, rubber-faced flap, hinge arm/pin and the return spring.
  add(g, torusX(2.65, 0.22, 10, 48), M.brass, [-0.3, 0, 0]);
  add(g, cylX(2.55, 0.32, 48), M.brass, [0, 0, 0]);
  add(g, torusX(2.4, 0.18, 8, 40), M.rubber, [0.15, 0, 0]);
  add(g, box(0.55, 1.25, 0.4), M.brass, [0, 1.65, 0]);
  add(g, cylZ(0.18, 4.6, 16), M.steel, [0, 2.15, 0]);
  add(g, box(0.9, 0.3, 0.45), M.steel, [0, 2.15, 0]);
  add(g, cylX(0.12, 1.4, 10), M.steel, [0.8, 1.35, 0]);
  for (const x of [0.5, 0.85, 1.2]) {
    add(g, torusX(0.72, 0.12, 6, 24), M.steel, [x, 1.35, 0]);
  }
  return g;
}

function buildInletUnion() {
  const g = part('Part_InletUnion', [21.9, 15.5, 0]);

  const nut = finish(new THREE.Mesh(cylX(4.75, 1.7, 6), M.brass));
  g.add(nut);
  add(g, torusX(4.45, 0.3, 8, 40), M.chrome, [-0.7, 0, 0]);
  add(g, torusX(4.45, 0.3, 8, 40), M.chrome, [0.7, 0, 0]);
  add(g, cylX(3.55, 0.6, 40), M.rubber, [0.9, 0, 0]);
  return g;
}

function buildOutlet() {
  const g = part('Part_Outlet', [10.5, 29.0, 0]);

  add(g, ringY(3.0, 2.4, 7.0, 48), M.green);
  add(g, ringY(4.0, 2.4, 0.45, 48), M.green, [0, 3.55, 0]);
  add(g, ringY(4.6, 2.4, 0.6, 48), M.green, [0, 3.85, 0]);
  add(g, ringY(4.75, 2.55, 1.7, 6), M.brass, [0, 4.5, 0]);
  add(g, torusY(2.85, 0.18, 8, 48), M.rubber, [0, -3.4, 0]);

  // Small pressure gauge: the needle face is the only bright spot on the
  // outlet, and it makes pressure adjustment legible.
  add(g, cylZ(1.25, 0.6, 32), M.chrome, [0, 1.2, 3.3]);
  add(g, cylZ(1.05, 0.12, 32), M.label, [0, 1.2, 3.65]);
  add(g, box(0.12, 0.75, 0.08), M.red, [0, 1.45, 3.73], [0, 0, -0.5]);
  add(g, cylZ(0.16, 0.25, 12), M.steel, [0, 1.2, 3.75]);
  return g;
}

function buildPressureSwitch() {
  const g = part('Part_PressureSwitch', [14.2, 27.0, 0]);

  // Open-top housing: the lid is a separate service part, so lifting it
  // exposes the diaphragm, spring, contact plate and adjustment seat.
  add(g, box(5.4, 0.35, 4.6), M.plastic, [0, -2.35, 0]);
  add(g, box(5.4, 4.4, 0.3), M.plastic, [0, 0, 2.25]);
  add(g, box(5.4, 4.4, 0.3), M.plastic, [0, 0, -2.25]);
  add(g, box(0.3, 4.4, 4.6), M.plastic, [2.55, 0, 0]);
  add(g, box(0.3, 4.4, 4.6), M.plastic, [-2.55, 0, 0]);

  // Mechanism inside the housing.
  add(g, cylY(2.0, 0.35, 32), M.rubber, [0, -2.0, 0]);
  add(g, cylY(1.7, 0.5, 32), M.steel, [0, -1.6, 0]);
  for (const y of [-1.2, -0.4, 0.4]) {
    add(g, torusY(1.15, 0.16, 6, 24), M.steel, [0, y, 0]);
  }
  add(g, box(2.8, 0.3, 2.0), M.steel, [0, 0.95, 0]);
  add(g, box(0.55, 0.7, 0.55), M.brass, [0, 1.35, 0]);
  add(g, cylY(0.18, 0.8, 12), M.brass, [-0.9, 1.3, 0]);
  add(g, cylY(0.18, 0.8, 12), M.brass, [0.9, 1.3, 0]);

  // Side terminals and the bracket back to the outlet pipe.
  add(g, box(1.0, 1.2, 1.2), M.black, [-2.75, 0.8, 0]);
  add(g, box(1.6, 0.9, 0.8), M.brass, [2.5, 0.5, 0]);
  add(g, cylX(0.5, 1.0, 12), M.rubber, [3.2, 0.5, 0]);
  add(g, box(3.8, 0.55, 1.5), M.greenDark, [-2.4, -1.6, 0]);
  return g;
}

function buildPressureSwitchLid() {
  const g = part('Part_PressureSwitchLid', [14.2, 27.0, 0]);

  add(g, box(5.6, 0.4, 4.8), M.plastic, [0, 2.5, 0]);
  add(g, box(2.6, 0.9, 2.4), M.black, [0, 2.05, 0]);
  add(g, cylY(0.45, 1.0, 6), M.brass, [0, 2.1, 0]);
  add(g, box(0.7, 0.6, 0.7), M.red, [0, 2.7, 0]);
  for (const x of [-2.2, 2.2]) {
    for (const z of [-1.8, 1.8]) {
      add(g, cylY(0.18, 0.7, 12), M.steel, [x, 2.55, z]);
    }
  }
  return g;
}

function buildBolts() {
  const g = part('Part_Bolts', [-8.8, 15.5, 0]);

  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * TAU;
    const y = Math.cos(a) * 7.25;
    const z = Math.sin(a) * 7.25;
    add(g, cylX(0.26, 22.8, 12), M.steel, [0, y, z]);
    add(g, cylX(0.55, 0.55, 6), M.steel, [-11.6, y, z]);
    add(g, cylX(0.5, 0.55, 6), M.steel, [11.6, y, z]);
  }
  return g;
}

/* ---------------------------------------------------------------- export ---- */

const root = new THREE.Group();
root.name = 'WaterPumpAssembly';

const parts = [
  buildBase(),
  buildFanCover(),
  buildFan(),
  buildRearCap(),
  buildMotorHousing(),
  buildStator(),
  buildRotor(),
  buildFrontCap(),
  buildBearing(),
  buildTerminalBox(),
  buildCapacitor(),
  buildPressureTank(),
  buildMechanicalSeal(),
  buildImpeller(),
  buildVolute(),
  buildOring(),
  buildPumpCover(),
  buildCheckValve(),
  buildInletUnion(),
  buildOutlet(),
  buildPressureSwitch(),
  buildPressureSwitchLid(),
  buildBolts(),
];

for (const p of parts) root.add(p);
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
    const gltfJson = JSON.parse(
      Buffer.from(result.slice(20, 20 + new DataView(result).getUint32(12, true))).toString('utf8')
    );
    console.log('Exported nodes:', gltfJson.nodes?.map((n) => n.name).filter(Boolean).join(' | '));
  },
  (error) => {
    console.error(error);
    process.exitCode = 1;
  },
  { binary: true, onlyVisible: true }
);

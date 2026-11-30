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
const OUT = path.resolve(__dirname, '../assets/tricycle.glb');
const TAU = Math.PI * 2;

/* --------------------------------------------------------------------------
   Household cargo electric tricycle, teaching model.

   Front at +X, cargo bed at -X, rear axle along Z, ground at y=0. Units are
   roughly decimetres (a ~3 m machine). The drive line is the teaching spine:
   battery -> controller -> differential motor -> differential rear axle ->
   the two rear wheels. Spinning clusters (wheels / motor / differential) are
   authored in local coordinates and placed with group.position so applySpin
   turns them about their own hub, not about the world origin.
   -------------------------------------------------------------------------- */

const material = (name, params) => {
  const m = new THREE.MeshStandardMaterial(params);
  m.name = name;
  return m;
};

const M = {
  bed: material('Bed Blue', { color: 0x1f4e6b, metalness: 0.55, roughness: 0.42 }),
  frame: material('Frame Graphite', { color: 0x2b3138, metalness: 0.7, roughness: 0.5 }),
  steel: material('Machined Steel', { color: 0xb9c0c7, metalness: 1, roughness: 0.3 }),
  chrome: material('Chrome Rim', { color: 0xd6dbe1, metalness: 1, roughness: 0.18 }),
  tire: material('Rubber Tire', { color: 0x0b0d0f, metalness: 0.05, roughness: 0.88 }),
  spring: material('Spring Steel', { color: 0x596069, metalness: 0.9, roughness: 0.44 }),
  battery: material('Battery Black', { color: 0x14181b, metalness: 0.35, roughness: 0.6 }),
  controller: material('Controller Alloy', { color: 0x8f99a3, metalness: 0.9, roughness: 0.38 }),
  copper: material('Copper Winding', { color: 0xb0703a, metalness: 1, roughness: 0.34 }),
  plastic: material('Plastic Black', { color: 0x1a1e22, metalness: 0.2, roughness: 0.62 }),
  lamp: material('Lamp Glass', { color: 0xe8eef4, metalness: 0.1, roughness: 0.12 }),
  seat: material('Seat Vinyl', { color: 0x20242a, metalness: 0.1, roughness: 0.7 }),
  loom: material('Loom Black', { color: 0x101316, metalness: 0.15, roughness: 0.75 }),
  lens: material('Red Lens', { color: 0xa02020, metalness: 0.2, roughness: 0.25 }),
  accent: material('Accent Orange', { color: 0xe25a20, metalness: 0.3, roughness: 0.42 }),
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

function cylX(r, len, seg = 28) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(Math.PI / 2);
  return g;
}

function cylY(r, len, seg = 28) {
  return new THREE.CylinderGeometry(r, r, len, seg);
}

function cylZ(r, len, seg = 28) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(Math.PI / 2);
  return g;
}

function tubeX(r, len, seg = 28) {
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  g.rotateZ(Math.PI / 2);
  return g;
}

function torusZ(R, tube, seg = 10, radial = 36) {
  const g = new THREE.TorusGeometry(R, tube, seg, radial);
  return g;
}

function sphere(r, w = 20, h = 14) {
  return new THREE.SphereGeometry(r, w, h);
}

// Open partial cylinder shell about Z: fenders and brake shoes.
function shellZ(r, len, thetaStart, thetaLength, seg = 24) {
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true, thetaStart, thetaLength);
  g.rotateX(Math.PI / 2);
  return g;
}

function tube(pts, radius, seg = 32) {
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))),
    seg,
    radius,
    8
  );
}

/* ------------------------------------------------------------ clusters ---- */

function buildCargoBed() {
  const g = part('Part_CargoBed');
  add(g, box(12, 0.5, 11), M.bed, [-8, 7.2, 0]);
  add(g, box(12, 3, 0.4), M.bed, [-8, 8.9, 5.3]);
  add(g, box(12, 3, 0.4), M.bed, [-8, 8.9, -5.3]);
  add(g, box(0.4, 3, 11), M.bed, [-13.8, 8.9, 0]);
  add(g, box(0.4, 2.2, 11), M.bed, [-2.2, 8.5, 0]);
  // Corrugation ribs on the sides and the tailgate hinge line.
  for (let i = 0; i < 5; i++) {
    add(g, box(0.3, 2.6, 0.25), M.bed, [-12.5 + i * 2.4, 8.9, 5.55]);
    add(g, box(0.3, 2.6, 0.25), M.bed, [-12.5 + i * 2.4, 8.9, -5.55]);
  }
  add(g, cylZ(0.25, 10.6, 12), M.steel, [-13.9, 7.5, 0]);
  return g;
}

function buildFrame() {
  const g = part('Part_Frame');
  add(g, box(22, 0.9, 1.1), M.frame, [-3, 3.4, 2.6]);
  add(g, box(22, 0.9, 1.1), M.frame, [-3, 3.4, -2.6]);
  for (const x of [-12, -6, 0, 6]) add(g, box(0.9, 0.8, 6.3), M.frame, [x, 3.4, 0]);
  // Steering head and the down tube to the front floor.
  add(g, cylY(0.8, 3.4, 20), M.frame, [8.4, 7.6, 0], [0, 0, -0.32]);
  add(g, box(6, 0.7, 5.4), M.frame, [4.5, 3.6, 0]);
  add(g, box(5, 0.35, 4.6), M.plastic, [4.5, 4.05, 0]);
  // Seat post and bed mounts.
  add(g, cylY(0.6, 3.6, 16), M.frame, [1.5, 5.6, 0]);
  add(g, box(1.2, 3.2, 8), M.frame, [-8, 5.6, 0]);
  return g;
}

function buildLeafSprings() {
  const g = part('Part_LeafSprings');
  for (const z of [4.2, -4.2]) {
    for (let i = 0; i < 3; i++) {
      const len = 7 - i * 1.4;
      add(g, box(len, 0.28, 1.0), M.spring, [-8, 4.1 + i * 0.3, z], [0, 0, i * 0.02]);
    }
    add(g, box(0.5, 1.2, 1.0), M.spring, [-11.2, 4.4, z], [0, 0, 0.5]);
    add(g, box(0.5, 1.2, 1.0), M.spring, [-4.8, 4.4, z], [0, 0, -0.5]);
    add(g, cylZ(0.3, 1.2, 12), M.steel, [-8, 4.6, z]);
  }
  return g;
}

function buildRearAxle() {
  const g = part('Part_RearAxle');
  // Bridge tubes + centre shell (the differential lives inside it).
  add(g, tubeX(0.75, 8.4, 24), M.frame, [-8, 2.6, 0]);
  add(g, sphere(1.75, 24, 16), M.frame, [-8, 2.6, 0]);
  add(g, cylZ(1.3, 1.2, 24), M.steel, [-8, 2.6, 1.5]);
  add(g, cylZ(1.3, 1.2, 24), M.steel, [-8, 2.6, -1.5]);
  // Half shafts out to the hubs, brake backing plates.
  add(g, cylZ(0.4, 2.2, 16), M.steel, [-8, 2.6, 4.6]);
  add(g, cylZ(0.4, 2.2, 16), M.steel, [-8, 2.6, -4.6]);
  add(g, cylZ(1.5, 0.3, 24), M.frame, [-8, 2.6, 4.2]);
  add(g, cylZ(1.5, 0.3, 24), M.frame, [-8, 2.6, -4.2]);
  return g;
}

function buildDifferential() {
  const g = part('Part_Differential');
  // Ring gear, cross shaft, two planet gears, two side gears: the whole
  // "turning lets the wheels disagree" mechanism in one cluster.
  add(g, cylZ(1.25, 0.5, 32), M.steel, [0, 0, 0.35]);
  add(g, torusZ(1.25, 0.18, 8, 40), M.steel, [0, 0, 0.35]);
  add(g, cylX(0.22, 2.2, 12), M.steel, [0, 0, 0]);
  add(g, cylX(0.55, 0.5, 16), M.copper, [0.75, 0, 0]);
  add(g, cylX(0.55, 0.5, 16), M.copper, [-0.75, 0, 0]);
  add(g, cylZ(0.7, 0.4, 20), M.steel, [0, 0, 0.95]);
  add(g, cylZ(0.7, 0.4, 20), M.steel, [0, 0, -0.95]);
  g.position.set(-8, 2.6, 0);
  return g;
}

function buildMotor() {
  const g = part('Part_Motor');
  add(g, cylZ(1.5, 3.4, 32), M.controller, [0, 0, 0]);
  add(g, cylZ(1.55, 0.5, 32), M.frame, [0, 0, 1.8]);
  add(g, cylZ(1.55, 0.5, 32), M.frame, [0, 0, -1.8]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    add(g, box(0.22, 0.5, 3.2), M.controller, [Math.cos(a) * 1.5, Math.sin(a) * 1.5, 0], [0, 0, a]);
  }
  add(g, cylZ(0.45, 1.2, 16), M.steel, [0, 0, -2.3]);
  add(g, box(1.2, 0.8, 0.6), M.accent, [0, 1.6, 0.8]);
  g.position.set(-6.2, 2.6, 2.6);
  return g;
}

function wheel(radius, width) {
  const g = new THREE.Group();
  add(g, cylZ(radius, width, 36), M.tire, [0, 0, 0]);
  add(g, torusZ(radius - 0.25, 0.28, 8, 36), M.tire, [0, 0, width / 2 - 0.1]);
  add(g, torusZ(radius - 0.25, 0.28, 8, 36), M.tire, [0, 0, -width / 2 + 0.1]);
  add(g, cylZ(radius - 0.9, width + 0.1, 28), M.chrome, [0, 0, 0]);
  add(g, cylZ(0.6, width + 0.5, 20), M.steel, [0, 0, 0]);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    add(g, box(0.5, radius - 1.1, 0.35), M.chrome, [
      Math.cos(a) * (radius - 1.1) * 0.5,
      Math.sin(a) * (radius - 1.1) * 0.5,
      0,
    ], [0, 0, a - Math.PI / 2]);
  }
  return g;
}

function buildRearWheelL() {
  const g = part('Part_RearWheelL');
  g.add(wheel(2.6, 1.6));
  add(g, cylZ(1.25, 0.7, 28), M.steel, [0, 0, 0.9]);
  g.position.set(-8, 2.6, -5.2);
  return g;
}

function buildRearWheelR() {
  const g = part('Part_RearWheelR');
  g.add(wheel(2.6, 1.6));
  add(g, cylZ(1.25, 0.7, 28), M.steel, [0, 0, -0.9]);
  g.position.set(-8, 2.6, 5.2);
  return g;
}

function buildRearBrakes() {
  const g = part('Part_RearBrakes');
  for (const z of [4.35, -4.35]) {
    const s = Math.sign(z);
    add(g, shellZ(1.15, 0.6, 0.3, 2.4, 20), M.steel, [-8, 2.6, z], [0, 0, 0]);
    add(g, shellZ(1.15, 0.6, 3.4, 2.4, 20), M.steel, [-8, 2.6, z]);
    add(g, cylZ(0.25, 0.9, 12), M.steel, [-8, 3.6, z]);
    add(g, box(1.4, 0.3, 0.3), M.steel, [-7.2, 3.8, z], [0, 0, 0.3 * s]);
  }
  return g;
}

function buildBattery() {
  const g = part('Part_Battery');
  add(g, box(5.4, 2.6, 7), M.battery, [-4.5, 5.0, 0]);
  add(g, box(5.6, 0.35, 7.2), M.frame, [-4.5, 6.4, 0]);
  for (let i = 0; i < 4; i++) {
    add(g, box(1.1, 0.5, 6.4), M.plastic, [-6.4 + i * 1.3, 6.6, 0]);
    add(g, cylY(0.16, 0.5, 10), M.copper, [-6.4 + i * 1.3, 6.7, 2.6]);
  }
  add(g, box(0.8, 0.8, 0.5), M.accent, [-1.9, 5.0, 3.6]);
  add(g, cylZ(0.35, 0.6, 12), M.plastic, [-4.5, 4.2, 3.6]);
  return g;
}

function buildController() {
  const g = part('Part_Controller');
  add(g, box(3.4, 2.2, 1.6), M.controller, [-3, 4.6, 4.4]);
  for (let i = 0; i < 7; i++) {
    add(g, box(0.18, 2.0, 1.7), M.controller, [-4.4 + i * 0.47, 4.6, 4.4]);
  }
  add(g, box(1.0, 0.6, 0.4), M.accent, [-3, 3.6, 5.3]);
  add(g, cylZ(0.3, 0.8, 12), M.loom, [-4.2, 4.0, 5.2]);
  return g;
}

function buildHarness() {
  const g = part('Part_Harness');
  add(g, tube([[-4.5, 6.6, 2.6], [-3.4, 6.0, 4.0], [-3, 5.4, 4.4]], 0.14), M.loom);
  add(g, tube([[-3, 3.8, 4.6], [-4.6, 3.0, 4.0], [-6.2, 2.8, 3.4], [-6.2, 3.6, 2.6]], 0.14), M.loom);
  add(g, tube([[-6.2, 2.6, 0.6], [-7.4, 3.4, 0], [-8, 4.2, 0]], 0.12), M.loom);
  add(g, tube([[-3, 5.6, 4.4], [2, 6.4, 3.0], [6.5, 7.6, 1.2], [8.4, 8.6, 0.6]], 0.12), M.loom);
  add(g, tube([[2, 6.4, 3.0], [-6, 6.8, 4.6], [-13.6, 7.4, 4.0]], 0.1), M.loom);
  for (const p of [[-3, 5.4, 4.4], [-6.2, 3.6, 2.6], [8.4, 8.6, 0.6]]) {
    add(g, box(0.5, 0.5, 0.5), M.accent, p);
  }
  return g;
}

function buildSeat() {
  const g = part('Part_Seat');
  add(g, box(3.6, 0.9, 3.2), M.seat, [1.5, 7.8, 0]);
  add(g, cylZ(0.7, 3.4, 20), M.seat, [1.5, 8.35, 0], [0, Math.PI / 2, 0]);
  add(g, box(3.2, 0.4, 2.8), M.plastic, [1.5, 7.2, 0]);
  return g;
}

function buildHandlebar() {
  const g = part('Part_Handlebar');
  add(g, cylZ(0.35, 6.4, 16), M.chrome, [8.2, 9.6, 0]);
  add(g, cylZ(0.5, 1.2, 16), M.plastic, [8.2, 9.6, 2.6]);
  add(g, cylZ(0.5, 1.2, 16), M.plastic, [8.2, 9.6, -2.6]);
  add(g, box(1.6, 1.0, 2.2), M.plastic, [8.6, 9.9, 0]);
  add(g, box(0.2, 0.7, 1.6), M.lamp, [9.45, 9.9, 0]);
  for (const s of [1, -1]) {
    add(g, box(1.6, 0.25, 0.4), M.steel, [8.9, 9.5, s * 2.0], [0, s * 0.35, 0]);
  }
  add(g, cylY(0.3, 1.6, 12), M.chrome, [8.4, 8.8, 0]);
  return g;
}

function buildThrottle() {
  const g = part('Part_Throttle');
  add(g, cylZ(0.62, 1.3, 20), M.plastic, [0, 0, 0]);
  add(g, cylZ(0.66, 0.3, 20), M.accent, [0, 0, 0.55]);
  add(g, tube([[0, -0.5, 0], [0.4, -1.2, -0.4], [0.8, -1.8, -0.8]], 0.08), M.loom);
  g.position.set(8.2, 9.6, 3.4);
  return g;
}

function buildFrontFork() {
  const g = part('Part_FrontFork');
  for (const s of [1, -1]) {
    add(g, cylY(0.42, 6.4, 16), M.chrome, [9.7, 5.4, s * 1.1], [0, 0, -0.36]);
    add(g, cylY(0.55, 2.6, 16), M.frame, [10.5, 3.4, s * 1.1], [0, 0, -0.36]);
    for (let i = 0; i < 4; i++) {
      add(g, torusZ(0.6, 0.1, 6, 20), M.spring, [10.2, 4.4 + i * 0.35, s * 1.1], [Math.PI / 2, 0, -0.36]);
    }
  }
  add(g, box(1.4, 0.8, 3.0), M.frame, [8.9, 8.2, 0], [0, 0, -0.36]);
  add(g, cylZ(0.35, 2.6, 12), M.steel, [11, 2.4, 0]);
  return g;
}

function buildFrontWheel() {
  const g = part('Part_FrontWheel');
  g.add(wheel(2.4, 1.3));
  g.position.set(11, 2.4, 0);
  return g;
}

function buildFrontBrake() {
  const g = part('Part_FrontBrake');
  add(g, cylZ(1.1, 0.6, 24), M.steel, [11, 2.4, 0.8]);
  add(g, shellZ(1.0, 0.5, 0.3, 2.4, 20), M.steel, [11, 2.4, 0.8]);
  add(g, shellZ(1.0, 0.5, 3.4, 2.4, 20), M.steel, [11, 2.4, 0.8]);
  add(g, box(1.2, 0.25, 0.3), M.steel, [11.7, 3.2, 0.8], [0, 0, 0.4]);
  add(g, tube([[11.7, 3.3, 0.8], [10.6, 5.6, 0.9], [9.0, 8.6, 1.6]], 0.07), M.loom);
  return g;
}

function buildHeadlamp() {
  const g = part('Part_Headlamp');
  add(g, cylX(1.1, 1.0, 24), M.chrome, [9.8, 8.6, 0]);
  add(g, sphere(1.0, 20, 14), M.lamp, [10.3, 8.6, 0]);
  add(g, box(0.6, 0.5, 0.4), M.plastic, [9.2, 8.6, 0]);
  return g;
}

function buildFenders() {
  const g = part('Part_Fenders');
  add(g, shellZ(2.85, 1.7, Math.PI - 1.05, 2.1, 24), M.bed, [11, 2.4, 0]);
  add(g, shellZ(3.0, 1.8, Math.PI - 1.05, 2.1, 24), M.bed, [-8, 2.6, 5.2]);
  add(g, shellZ(3.0, 1.8, Math.PI - 1.05, 2.1, 24), M.bed, [-8, 2.6, -5.2]);
  return g;
}

function buildTailLamp() {
  const g = part('Part_TailLamp');
  for (const s of [1, -1]) {
    add(g, box(0.5, 0.9, 1.4), M.plastic, [-14.1, 8.0, s * 4.4]);
    add(g, box(0.2, 0.7, 1.2), M.lens, [-14.4, 8.0, s * 4.4]);
  }
  return g;
}

function buildParkingBrake() {
  const g = part('Part_ParkingBrake');
  add(g, box(0.4, 2.6, 0.5), M.steel, [3.6, 5.6, 2.6], [0, 0, 0.35]);
  add(g, box(0.5, 0.5, 0.6), M.accent, [4.1, 6.8, 2.6]);
  add(g, box(1.2, 0.4, 0.8), M.frame, [3.2, 4.4, 2.6]);
  add(g, tube([[3.2, 4.2, 2.6], [-2, 4.0, 3.6], [-7.2, 3.8, 4.35]], 0.07), M.loom);
  return g;
}

/* ---------------------------------------------------------------- export ---- */

// Collapse each part to one mesh per material so gltf-transform's `instance`
// pass cannot hoist duplicate meshes out of their Part_ group (see the
// turbofan builder and the viewer contract).
function compactPart(group) {
  group.updateMatrixWorld(true);
  // Bake transforms relative to the group: spinning clusters carry a
  // group.position (their hub), which must survive compaction exactly once.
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
  for (const { material: mat, geos } of byMaterial.values()) {
    const merged = mergeGeometries(geos, false);
    group.add(finish(new THREE.Mesh(merged, mat)));
    for (const geo of geos) geo.dispose();
  }
  return group;
}

const root = new THREE.Group();
root.name = 'TricycleAssembly';

const parts = [
  buildCargoBed(),
  buildFrame(),
  buildLeafSprings(),
  buildRearAxle(),
  buildDifferential(),
  buildMotor(),
  buildRearWheelL(),
  buildRearWheelR(),
  buildRearBrakes(),
  buildBattery(),
  buildController(),
  buildHarness(),
  buildSeat(),
  buildHandlebar(),
  buildThrottle(),
  buildFrontFork(),
  buildFrontWheel(),
  buildFrontBrake(),
  buildHeadlamp(),
  buildFenders(),
  buildTailLamp(),
  buildParkingBrake(),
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
    triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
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
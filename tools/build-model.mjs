import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      if (this.onloadend) this.onloadend();
    });
  }
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../assets/model.glb');
const TAU = Math.PI * 2;

const material = (name, params) => {
  const m = new THREE.MeshStandardMaterial(params);
  m.name = name;
  return m;
};

const M = {
  graphite: material('Graphite', { color: 0x24282f, metalness: 0.85, roughness: 0.4 }),
  graphiteSatin: material('Graphite Satin', { color: 0x1a1d22, metalness: 0.7, roughness: 0.52 }),
  steel: material('Machined Steel', { color: 0xbec7d2, metalness: 1, roughness: 0.3 }),
  steelDark: material('Dark Steel', { color: 0x5b636e, metalness: 1, roughness: 0.38 }),
  chrome: material('Chrome', { color: 0xe8eef7, metalness: 1, roughness: 0.13 }),
  copper: material('Copper Alloy', { color: 0xc07a47, metalness: 1, roughness: 0.33 }),
  orange: material('Anodized Orange', { color: 0xe25a20, metalness: 0.72, roughness: 0.34 }),
  black: material('Black Oxide', { color: 0x0f1115, metalness: 0.75, roughness: 0.48 }),
  rubber: material('Rubber', { color: 0x0c0d10, metalness: 0.08, roughness: 0.82 }),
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

function ringShape(outer, inner) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, 0, TAU, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, inner, 0, TAU, true);
  shape.holes.push(hole);
  return shape;
}

function extrudeX(shape, depth, { bevel = 0.02, curveSegments = 48 } = {}) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 3,
    curveSegments,
    steps: 1,
  });
  geo.rotateY(Math.PI / 2);
  geo.computeBoundingBox();
  const cx = (geo.boundingBox.min.x + geo.boundingBox.max.x) / 2;
  geo.translate(-cx, 0, 0);
  return geo;
}

function cylX(radiusTop, radiusBottom, xStart, xEnd, segments = 64) {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, xEnd - xStart, segments, 1, false);
  geo.rotateZ(-Math.PI / 2);
  geo.translate((xStart + xEnd) / 2, 0, 0);
  return geo;
}

function latheX(profile, segments = 96) {
  const geo = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments
  );
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

function gearShape({ teeth, rootR, tipR, boreR, holeRingR = 0, holeR = 0, holeCount = 0 }) {
  const shape = new THREE.Shape();
  const pitch = TAU / teeth;
  const points = [];
  const push = (r, angle) => points.push(new THREE.Vector2(Math.cos(angle) * r, Math.sin(angle) * r));

  for (let i = 0; i < teeth; i++) {
    const a = i * pitch;
    const rise = tipR - rootR;
    const profile = [
      [0.015, rootR],
      [0.17, rootR],
      [0.23, rootR + rise * 0.24],
      [0.285, rootR + rise * 0.78],
      [0.34, tipR],
      [0.66, tipR],
      [0.715, rootR + rise * 0.78],
      [0.77, rootR + rise * 0.24],
      [0.83, rootR],
      [0.985, rootR],
    ];
    for (const [t, r] of profile) push(r, a + t * pitch);
  }

  shape.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i].x, points[i].y);
  shape.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, boreR, 0, TAU, true);
  shape.holes.push(bore);

  for (let i = 0; i < holeCount; i++) {
    const angle = (i / holeCount) * TAU + Math.PI / holeCount;
    const hole = new THREE.Path();
    hole.absarc(Math.cos(angle) * holeRingR, Math.sin(angle) * holeRingR, holeR, 0, TAU, true);
    shape.holes.push(hole);
  }
  return shape;
}

function buildGear(name, opts) {
  const gear = part(name);
  const { thickness, boreR, hubR, faceMat, sideMat, hubFaceMat = M.graphite } = opts;

  const geo = extrudeX(gearShape(opts), thickness, { bevel: 0.022, curveSegments: 56 });
  gear.add(finish(new THREE.Mesh(geo, [faceMat, sideMat])));

  const hubGeo = extrudeX(ringShape(hubR, boreR), thickness + 0.14, { bevel: 0.014 });
  gear.add(finish(new THREE.Mesh(hubGeo, [hubFaceMat, M.steel])));

  const grooveGeo = new THREE.TorusGeometry(hubR * 0.82, 0.009, 8, 72);
  grooveGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const groove = new THREE.Mesh(grooveGeo, M.black);
    groove.position.x = side * ((thickness + 0.14) / 2 + 0.002);
    groove.castShadow = false;
    gear.add(groove);
  }

  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * TAU + Math.PI / 6;
    const plugGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.05, 12);
    plugGeo.rotateZ(-Math.PI / 2);
    const plug = new THREE.Mesh(plugGeo, M.black);
    plug.position.set(0, Math.cos(angle) * hubR, Math.sin(angle) * hubR);
    plug.rotation.x = angle;
    gear.add(plug);
  }
  return gear;
}

function buildBearing(name) {
  const bearing = part(name);

  const outerGeo = extrudeX(ringShape(0.8, 0.61), 0.3, { bevel: 0.012 });
  bearing.add(finish(new THREE.Mesh(outerGeo, [M.steelDark, M.steel])));

  const innerGeo = extrudeX(ringShape(0.455, 0.305), 0.35, { bevel: 0.01 });
  bearing.add(finish(new THREE.Mesh(innerGeo, [M.chrome, M.steel])));

  const ballGeo = new THREE.SphereGeometry(0.074, 20, 14);
  const count = 10;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * TAU + 0.15;
    const ball = finish(new THREE.Mesh(ballGeo, M.chrome));
    ball.position.set(0, Math.cos(angle) * 0.533, Math.sin(angle) * 0.533);
    bearing.add(ball);
  }

  const cageGeo = new THREE.TorusGeometry(0.533, 0.016, 8, 72);
  cageGeo.rotateY(Math.PI / 2);
  const cage = new THREE.Mesh(cageGeo, M.black);
  cage.scale.set(1, 0.94, 0.94);
  bearing.add(cage);

  for (const side of [-1, 1]) {
    const sealGeo = extrudeX(ringShape(0.76, 0.47), 0.018, { bevel: 0.005, curveSegments: 40 });
    const seal = new THREE.Mesh(sealGeo, M.rubber);
    seal.position.x = side * 0.148;
    seal.castShadow = false;
    bearing.add(seal);
  }
  return bearing;
}

function buildEndCap(name, direction) {
  const cap = part(name);

  const bodyGeo = extrudeX(ringShape(1.0, 0.37), 0.28, { bevel: 0.028 });
  const body = finish(new THREE.Mesh(bodyGeo, [M.graphite, M.steel]));
  cap.add(body);

  const collarGeo = extrudeX(ringShape(0.585, 0.37), 0.4, { bevel: 0.012 });
  cap.add(finish(new THREE.Mesh(collarGeo, [M.orange, M.steel])));

  bodyGeo.computeBoundingBox();
  const faceX = direction > 0 ? bodyGeo.boundingBox.max.x : bodyGeo.boundingBox.min.x;

  const ringGeo = new THREE.TorusGeometry(0.865, 0.011, 8, 96);
  ringGeo.rotateY(Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, M.black);
  ring.position.x = faceX + direction * 0.003;
  cap.add(ring);

  const headGeo = new THREE.CylinderGeometry(0.078, 0.083, 0.1, 6);
  headGeo.rotateZ(Math.PI / 2);
  const socketGeo = new THREE.CylinderGeometry(0.037, 0.037, 0.016, 6);
  socketGeo.rotateZ(Math.PI / 2);

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * TAU + Math.PI / 6;
    const y = Math.cos(angle) * 0.79;
    const z = Math.sin(angle) * 0.79;
    const head = finish(new THREE.Mesh(headGeo, M.steel));
    head.position.set(faceX + direction * 0.045, y, z);
    head.rotation.x = angle;
    cap.add(head);

    const socket = new THREE.Mesh(socketGeo, M.black);
    socket.position.set(faceX + direction * 0.097, y, z);
    socket.rotation.x = angle;
    cap.add(socket);
  }
  return cap;
}

function buildSpacer(name) {
  const spacer = part(name);
  const inner = 0.31;
  const outer = 0.5;
  const groove = 0.435;
  const profile = [
    [inner, -0.48],
    [outer, -0.48],
    [outer, -0.34],
    [groove, -0.3],
    [groove, -0.2],
    [outer, -0.16],
    [outer, 0.06],
    [groove, 0.1],
    [groove, 0.2],
    [outer, 0.24],
    [outer, 0.48],
    [inner, 0.48],
    [inner, -0.48],
  ];
  const geo = latheX(profile, 96);
  spacer.add(finish(new THREE.Mesh(geo, M.copper)));
  return spacer;
}

function buildShaft(name) {
  const shaft = part(name);
  const geos = [
    cylX(0.3, 0.24, -3.3, -3.2),
    cylX(0.3, 0.3, -3.2, -2.24),
    cylX(0.36, 0.36, -2.24, -2.08),
    cylX(0.3, 0.3, -2.08, 1.3),
    cylX(0.36, 0.36, 1.3, 2.98),
    cylX(0.3, 0.3, 2.98, 3.08),
    cylX(0.24, 0.3, 3.08, 3.2),
  ];
  const merged = mergeGeometries(geos, false);
  shaft.add(finish(new THREE.Mesh(merged, M.chrome)));

  const ringGeo = new THREE.TorusGeometry(0.302, 0.014, 8, 80);
  ringGeo.rotateY(Math.PI / 2);
  for (const x of [-2.31, 1.25]) {
    const ring = new THREE.Mesh(ringGeo, M.black);
    ring.position.x = x;
    shaft.add(ring);
  }

  const keyGeo = new THREE.BoxGeometry(0.46, 0.07, 0.12);
  keyGeo.translate(2.32, 0.365, 0);
  const key = finish(new THREE.Mesh(keyGeo, M.steel));
  shaft.add(key);

  const keywayGeo = new THREE.BoxGeometry(0.7, 0.02, 0.14);
  keywayGeo.translate(-0.42, 0.301, 0);
  const keyway = new THREE.Mesh(keywayGeo, M.black);
  shaft.add(keyway);

  return shaft;
}

function buildBrakeDisc(name) {
  const rotor = part(name);
  const discShape = ringShape(1.5, 0.6);
  for (let i = 0; i < 30; i++) {
    const angle = (i / 30) * TAU;
    const hole = new THREE.Path();
    hole.absarc(Math.cos(angle) * 1.17, Math.sin(angle) * 1.17, 0.056, 0, TAU, true);
    discShape.holes.push(hole);
  }

  const discGeo = extrudeX(discShape, 0.082, { bevel: 0.008, curveSegments: 32 });
  discGeo.computeBoundingBox();
  const half = (discGeo.boundingBox.max.x - discGeo.boundingBox.min.x) / 2;

  for (const side of [-1, 1]) {
    const disc = finish(new THREE.Mesh(discGeo.clone(), [M.steel, M.steelDark]));
    disc.position.x = side * 0.085;
    rotor.add(disc);
  }

  const vaneMat = M.graphiteSatin;
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * TAU;
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.74, 0.042), vaneMat);
    vane.position.set(0, Math.cos(angle) * 1.02, Math.sin(angle) * 1.02);
    vane.rotation.x = angle;
    vane.castShadow = false;
    rotor.add(vane);
  }

  const carrierGeo = extrudeX(ringShape(0.61, 0.552), 0.22, { bevel: 0.006 });
  rotor.add(finish(new THREE.Mesh(carrierGeo, M.black)));

  const barrelGeo = cylX(0.556, 0.556, -0.56, 0.12, 72);
  rotor.add(finish(new THREE.Mesh(barrelGeo, M.graphite)));

  const faceGeo = cylX(0.34, 0.34, 0.11, 0.21, 64);
  rotor.add(finish(new THREE.Mesh(faceGeo, M.graphite)));

  const accentGeo = new THREE.TorusGeometry(0.556, 0.012, 8, 96);
  accentGeo.rotateY(Math.PI / 2);
  const accent = new THREE.Mesh(accentGeo, M.copper);
  accent.position.x = 0.125;
  rotor.add(accent);

  const boltHead = new THREE.CylinderGeometry(0.058, 0.058, 0.055, 6);
  boltHead.rotateZ(Math.PI / 2);
  const boltSocket = new THREE.CylinderGeometry(0.026, 0.026, 0.012, 6);
  boltSocket.rotateZ(Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * TAU + 0.2;
    const y = Math.cos(angle) * 0.44;
    const z = Math.sin(angle) * 0.44;
    const head = finish(new THREE.Mesh(boltHead, M.steelDark));
    head.position.set(0.24, y, z);
    head.rotation.x = angle;
    rotor.add(head);
    const socket = new THREE.Mesh(boltSocket, M.black);
    socket.position.set(0.27, y, z);
    socket.rotation.x = angle;
    rotor.add(socket);
  }

  const nutGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 6);
  nutGeo.rotateZ(Math.PI / 2);
  const nut = finish(new THREE.Mesh(nutGeo, M.copper));
  nut.position.x = 0.27;
  rotor.add(nut);

  const nutSocketGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.014, 6);
  nutSocketGeo.rotateZ(Math.PI / 2);
  const nutSocket = new THREE.Mesh(nutSocketGeo, M.black);
  nutSocket.position.x = 0.325;
  rotor.add(nutSocket);

  return rotor;
}

const layout = {
  capA: -3.0,
  bearingA: -2.48,
  gearA: -1.68,
  spacer: -0.68,
  gearB: 0.28,
  bearingB: 1.08,
  capB: 1.62,
  rotor: 2.62,
};

const root = new THREE.Group();
root.name = 'CoaxialDriveAssembly';

const parts = [
  buildEndCap('Part_EndCapA', -1),
  buildBearing('Part_BearingA'),
  buildGear('Part_GearA', {
    teeth: 26,
    rootR: 1.4,
    tipR: 1.7,
    boreR: 0.32,
    holeRingR: 1.03,
    holeR: 0.19,
    holeCount: 5,
    thickness: 0.58,
    hubR: 0.68,
    faceMat: M.steel,
    sideMat: M.copper,
    hubFaceMat: M.graphite,
  }),
  buildSpacer('Part_Spacer'),
  buildGear('Part_GearB', {
    teeth: 18,
    rootR: 1.01,
    tipR: 1.28,
    boreR: 0.32,
    holeRingR: 0.79,
    holeR: 0.12,
    holeCount: 4,
    thickness: 0.44,
    hubR: 0.56,
    faceMat: M.graphite,
    sideMat: M.steel,
    hubFaceMat: M.steelDark,
  }),
  buildBearing('Part_BearingB'),
  buildEndCap('Part_EndCapB', 1),
  buildBrakeDisc('Part_BrakeDisc'),
  buildShaft('Part_Shaft'),
];

const positions = [
  layout.capA,
  layout.bearingA,
  layout.gearA,
  layout.spacer,
  layout.gearB,
  layout.bearingB,
  layout.capB,
  layout.rotor,
  0,
];

parts.forEach((p, i) => {
  p.position.x = positions[i];
  root.add(p);
});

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
    console.log(`Parts: ${parts.map((p) => p.name).join(', ')}`);
    console.log(`Triangles: ${Math.round(triangles)}  GLB: ${(size / 1024 / 1024).toFixed(2)} MB`);
    console.log('Bounds:', bounds.min.toArray().map((n) => n.toFixed(2)).join(', '), '→', bounds.max.toArray().map((n) => n.toFixed(2)).join(', '));
    const gltfJson = JSON.parse(
      Buffer.from(result.slice(20, 20 + new DataView(result).getUint32(12, true))).toString('utf8')
    );
    console.log('Exported nodes:', gltfJson.nodes?.map((n) => n.name).filter(Boolean).join(' | '));
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
  { binary: true, onlyVisible: true }
);

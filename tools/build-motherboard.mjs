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
const OUT = path.resolve(__dirname, '../assets/motherboard.glb');
const TAU = Math.PI * 2;

const material = (name, params) => {
  const m = new THREE.MeshStandardMaterial(params);
  m.name = name;
  return m;
};

const M = {
  pcb: material('PCB Matte', { color: 0x11151a, metalness: 0.35, roughness: 0.58 }),
  silk: material('PCB Silk', { color: 0xcfd6dd, metalness: 0.05, roughness: 0.72 }),
  gold: material('Gold Contact', { color: 0xd8a63f, metalness: 1, roughness: 0.3 }),
  fin: material('Aluminum Fin', { color: 0x99a3ab, metalness: 1, roughness: 0.37 }),
  shroud: material('Nickel Shroud', { color: 0x454b52, metalness: 0.95, roughness: 0.4 }),
  shroudDark: material('Dark Shroud', { color: 0x23272c, metalness: 0.9, roughness: 0.45 }),
  blade: material('Fan Blade', { color: 0x191c20, metalness: 0.4, roughness: 0.52 }),
  black: material('Connector Black', { color: 0x0a0c0f, metalness: 0.5, roughness: 0.48 }),
  capSilver: material('Cap Silver', { color: 0xb9c0c8, metalness: 1, roughness: 0.32 }),
  inductor: material('Inductor Grey', { color: 0x565b62, metalness: 0.75, roughness: 0.5 }),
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

/* The board lies flat on the XZ plane, top surface at y = +0.04. Components
   lift along +Y when the slider explodes; the PCB itself stays as the spine.
   Shape-based parts are drawn in XY and extruded upward (shape y maps to -z). */

function extrudeY(shape, height, { bevel = 0.006, curveSegments = 24 } = {}) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, height - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 2,
    curveSegments,
    steps: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const cy = (geo.boundingBox.min.y + geo.boundingBox.max.y) / 2;
  geo.translate(0, -cy, 0);
  return geo;
}

function extrudeZ(shape, depth, { bevel = 0.006, curveSegments = 24 } = {}) {
  // Shape drawn in XY, extruded along +z, centered on z - for parts whose
  // face normal is z (the CPU fan disc).
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 2,
    curveSegments,
    steps: 1,
  });
  geo.computeBoundingBox();
  const cz = (geo.boundingBox.min.z + geo.boundingBox.max.z) / 2;
  geo.translate(0, 0, -cz);
  return geo;
}

function box(w, h, d) {
  return new THREE.BoxGeometry(w, h, d);
}

function cylY(rTop, rBottom, height, segments = 40) {
  return new THREE.CylinderGeometry(rTop, rBottom, height, segments);
}

function cylZ(r, height, segments = 40) {
  const geo = new THREE.CylinderGeometry(r, r, height, segments);
  geo.rotateX(Math.PI / 2);
  return geo;
}

function roundedRectShape(w, h, r) {
  const shape = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

/* ---------------------------------------------------------------- PCB ---- */

const BOARD = { w: 6.1, d: 4.9, t: 0.08 };

function buildPCB() {
  const pcb = part('Part_PCB');

  const shape = roundedRectShape(BOARD.w, BOARD.d, 0.22);
  // Mounting holes: four corners plus two midsides. Shape y maps to -z.
  for (const [hx, hy] of [
    [-2.75, -2.15],
    [2.75, -2.15],
    [-2.75, 2.15],
    [2.75, 2.15],
    [0, -2.15],
    [-2.75, 0],
  ]) {
    const hole = new THREE.Path();
    hole.absarc(hx, hy, 0.075, 0, TAU, true);
    shape.holes.push(hole);
  }

  const boardGeo = extrudeY(shape, BOARD.t, { bevel: 0.008, curveSegments: 32 });
  pcb.add(finish(new THREE.Mesh(boardGeo, M.pcb)));

  // Gold rings around the mounting holes, on the top face.
  for (const [hx, hz] of [
    [-2.75, 2.15],
    [2.75, 2.15],
    [-2.75, -2.15],
    [2.75, -2.15],
    [0, 2.15],
    [-2.75, 0],
  ]) {
    const ringGeo = extrudeY(
      (() => {
        const s = new THREE.Shape();
        s.absarc(0, 0, 0.115, 0, TAU, false);
        const inner = new THREE.Path();
        inner.absarc(0, 0, 0.075, 0, TAU, true);
        s.holes.push(inner);
        return s;
      })(),
      0.012,
      { bevel: 0.002 }
    );
    const ring = new THREE.Mesh(ringGeo, M.gold);
    ring.position.set(hx, BOARD.t / 2 + 0.004, hz);
    pcb.add(ring);
  }

  // A few silkscreen strips so the board does not read as flat black plastic.
  const strips = [
    [-2.1, 0.021, -2.3, 1.6, 0.05],
    [0.6, 0.021, -2.3, 2.4, 0.05],
    [2.2, 0.021, 0.4, 0.05, 2.2],
    [-1.2, 0.021, 1.9, 1.8, 0.05],
  ];
  for (const [sx, sy, sz, sw, sd] of strips) {
    const strip = new THREE.Mesh(box(sw, 0.008, sd), M.silk);
    strip.position.set(sx, sy, sz);
    strip.receiveShadow = true;
    pcb.add(strip);
  }

  // CPU socket: frame, dark pin field, gold lever. Stays with the board.
  const socket = new THREE.Group();
  const frameGeo = extrudeY(
    (() => {
      const s = roundedRectShape(0.92, 0.92, 0.1);
      const inner = new THREE.Path();
      inner.absarc(0, 0, 0.34, 0, TAU, true);
      s.holes.push(inner);
      return s;
    })(),
    0.06,
    { bevel: 0.004 }
  );
  socket.add(finish(new THREE.Mesh(frameGeo, M.shroudDark)));
  const pins = new THREE.Mesh(cylY(0.34, 0.34, 0.02, 48), M.gold);
  pins.position.y = 0.01;
  socket.add(pins);
  const lever = new THREE.Mesh(box(0.07, 0.05, 0.62), M.shroud);
  lever.position.set(0.48, 0.06, 0.12);
  lever.rotation.y = 0.12;
  socket.add(lever);
  socket.position.set(0.2, BOARD.t / 2 + 0.03, -1.05);
  pcb.add(socket);

  return pcb;
}

/* ----------------------------------------------------------- CPU / IHS ---- */

function buildCpu() {
  const cpu = part('Part_Cpu');

  const substrate = new THREE.Mesh(box(0.62, 0.05, 0.62), M.pcb);
  cpu.add(finish(substrate));

  const ihsGeo = extrudeY(roundedRectShape(0.5, 0.5, 0.1), 0.05, { bevel: 0.008 });
  const ihs = finish(new THREE.Mesh(ihsGeo, M.capSilver));
  ihs.position.y = 0.05;
  cpu.add(ihs);

  cpu.position.set(0.2, BOARD.t / 2 + 0.11, -1.05);
  return cpu;
}

/* ------------------------------------------------- Tower cooler + fan ---- */

const CPU = { x: 0.2, z: -1.05 };

function buildCpuHeatsink() {
  const hs = part('Part_CpuHeatsink');

  const base = new THREE.Mesh(box(1.0, 0.16, 1.0), M.shroud);
  base.position.set(CPU.x, 0.28, CPU.z);
  hs.add(finish(base));

  // Fin stack: vertical plates facing the airflow (normal along z), spaced
  // front-to-back across the tower.
  const finCount = 26;
  for (let i = 0; i < finCount; i++) {
    const t = i / (finCount - 1);
    const fz = CPU.z + 0.42 - t * 0.84;
    const fin = new THREE.Mesh(box(1.42, 1.55, 0.014), M.fin);
    fin.position.set(CPU.x, 1.13, fz);
    fin.castShadow = true;
    hs.add(fin);
  }

  // Heatpipes: four vertical columns arcing over the top.
  for (const px of [-0.52, -0.18, 0.18, 0.52]) {
    const pipe = new THREE.Mesh(cylY(0.045, 0.045, 1.5, 24), M.shroud);
    pipe.position.set(CPU.x + px, 0.95, CPU.z - 0.52);
    hs.add(pipe);
    const cap = new THREE.Mesh(cylY(0.045, 0.045, 0.05, 24), M.gold);
    cap.position.set(CPU.x + px, 1.72, CPU.z - 0.52);
    hs.add(cap);
  }

  // Four corner posts carry the fan rails without hiding the fin stack.
  for (const px of [-0.68, 0.68]) {
    for (const sz of [-0.52, 0.52]) {
      const post = new THREE.Mesh(box(0.055, 1.62, 0.055), M.shroudDark);
      post.position.set(CPU.x + px, 1.14, CPU.z + sz);
      hs.add(finish(post));
    }
  }
  // Slim fan rails top and bottom, front face only.
  for (const py of [0.42, 1.86]) {
    const rail = new THREE.Mesh(box(1.46, 0.05, 0.04), M.shroudDark);
    rail.position.set(CPU.x, py, CPU.z + 0.55);
    hs.add(finish(rail));
  }

  return hs;
}

function fanBlades({ radius, count, axialTilt, bladeLen, bladeWidth, bladeThick, axis }) {
  // axis 'z': blades sweep the XY plane (radial x, tangential y, thin along z).
  // axis 'y': blades sweep the XZ plane (radial x, tangential z, thin along y).
  const group = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const holder = new THREE.Group();
    const angle = (i / count) * TAU;
    const blade =
      axis === 'z'
        ? new THREE.Mesh(box(bladeLen, bladeWidth, bladeThick), M.blade)
        : new THREE.Mesh(box(bladeLen, bladeThick, bladeWidth), M.blade);
    blade.position.x = radius * 0.58;
    blade.rotation.x = axialTilt;
    holder.add(blade);
    if (axis === 'z') holder.rotation.z = angle;
    else holder.rotation.y = angle;
    group.add(holder);
  }
  return group;
}

function buildCpuFan() {
  const fan = part('Part_CpuFan');

  const hub = new THREE.Mesh(cylZ(0.18, 0.12, 32), M.shroudDark);
  fan.add(finish(hub));

  // Nickel rim: a torus plus a thin annulus face, so the blades stay visible
  // through the opening instead of hiding under a solid disc cap.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.035, 12, 64), M.shroud);
  fan.add(finish(rim));
  const rimFace = new THREE.Mesh(
    (() => {
      const s = new THREE.Shape();
      s.absarc(0, 0, 0.62, 0, TAU, false);
      const inner = new THREE.Path();
      inner.absarc(0, 0, 0.55, 0, TAU, true);
      s.holes.push(inner);
      return extrudeZ(s, 0.03, { bevel: 0.004 });
    })(),
    M.shroud
  );
  fan.add(rimFace);
  const blades = fanBlades({
    radius: 0.58,
    count: 9,
    axialTilt: 0.55,
    bladeLen: 0.4,
    bladeWidth: 0.2,
    bladeThick: 0.02,
    axis: 'z',
  });
  fan.add(blades);

  // Center cap on both hub faces.
  for (const sz of [-1, 1]) {
    const cap = new THREE.Mesh(cylZ(0.09, 0.02, 20), sz > 0 ? M.capSilver : M.black);
    cap.position.z = sz * 0.065;
    fan.add(cap);
  }

  fan.position.set(CPU.x, 1.13, CPU.z + 0.68);
  return fan;
}

/* ---------------------------------------------------------------- VRM ---- */

function buildVrm() {
  const vrm = part('Part_Vrm');

  for (let i = 0; i < 6; i++) {
    const choke = new THREE.Mesh(box(0.17, 0.16, 0.17), M.inductor);
    choke.position.set(-1.7 + i * 0.24, BOARD.t / 2 + 0.08, -1.62);
    vrm.add(finish(choke));
  }
  for (let i = 0; i < 6; i++) {
    const cap = new THREE.Mesh(cylY(0.075, 0.075, 0.3, 20), [M.capSilver, M.capSilver, M.black]);
    cap.position.set(-1.7 + i * 0.24, BOARD.t / 2 + 0.15, -1.28);
    vrm.add(finish(cap));
  }
  // MOS bank outboard of the chokes, clear of the graphics card column.
  const mos = new THREE.Mesh(box(0.85, 0.1, 0.2), M.fin);
  mos.position.set(-2.0, BOARD.t / 2 + 0.05, -0.72);
  vrm.add(finish(mos));

  return vrm;
}

/* ---------------------------------------------------------- RAM / DIMM ---- */

const RAM_SLOTS = [1.55, 1.9, 2.25, 2.6];

function buildRamSlots() {
  const slots = part('Part_RamSlots');
  for (const sx of RAM_SLOTS) {
    const housing = new THREE.Mesh(box(0.22, 0.12, 1.85), M.black);
    housing.position.set(sx, BOARD.t / 2 + 0.06, -0.75);
    slots.add(finish(housing));
    for (const sz of [-0.955, 0.955]) {
      const endTab = new THREE.Mesh(box(0.26, 0.1, 0.06), M.shroudDark);
      endTab.position.set(sx, BOARD.t / 2 + 0.1, -0.75 + sz);
      slots.add(endTab);
    }
  }
  return slots;
}

function buildDimm(name, slotX) {
  const dimm = part(name);

  const stick = new THREE.Mesh(box(0.045, 0.62, 1.72), M.pcb);
  dimm.add(finish(stick));

  const spreader = new THREE.Mesh(box(0.06, 0.3, 1.66), M.shroud);
  spreader.position.y = 0.2;
  dimm.add(finish(spreader));

  const topBar = new THREE.Mesh(box(0.075, 0.05, 1.68), M.shroudDark);
  topBar.position.y = 0.37;
  dimm.add(finish(topBar));

  // Gold fingers along the bottom edge.
  const fingers = new THREE.Mesh(box(0.02, 0.07, 1.6), M.gold);
  fingers.position.y = -0.29;
  dimm.add(fingers);

  dimm.position.set(slotX, BOARD.t / 2 + 0.42, -0.75);
  return dimm;
}

/* ------------------------------------------------- PCIe + graphics card ---- */

// PCIe runs perpendicular to the rear IO edge: slot long axis along z, the
// card's IO bracket ends up at the rear like in a real case.
const GPU = { x: -0.9, zRear: -1.55, zFront: 1.85 };

function buildGpuSlot() {
  const slot = part('Part_GpuSlot');
  const housing = new THREE.Mesh(box(0.16, 0.12, 3.4), M.black);
  housing.position.set(GPU.x, BOARD.t / 2 + 0.06, (GPU.zRear + GPU.zFront) / 2);
  slot.add(finish(housing));
  const tab = new THREE.Mesh(box(0.2, 0.16, 0.2), M.shroudDark);
  tab.position.set(GPU.x, BOARD.t / 2 + 0.08, GPU.zFront - 0.1);
  slot.add(tab);
  return slot;
}

function buildGpu() {
  const gpu = part('Part_Gpu');

  const body = new THREE.Mesh(box(0.98, 0.3, 3.2), M.shroud);
  gpu.add(finish(body));

  const backplate = new THREE.Mesh(box(0.94, 0.03, 3.14), M.capSilver);
  backplate.position.y = -0.17;
  gpu.add(finish(backplate));

  const ioBracket = new THREE.Mesh(box(0.95, 0.55, 0.05), M.capSilver);
  ioBracket.position.set(0, -0.14, -1.63);
  gpu.add(finish(ioBracket));

  // Recesses where the two fans sit; the blade clusters are separate parts.
  for (const fz of [-0.62, 0.58]) {
    const recess = new THREE.Mesh(cylY(0.36, 0.36, 0.035, 40), M.shroudDark);
    recess.position.set(0, 0.16, fz);
    gpu.add(recess);
    const ring = new THREE.Mesh(cylY(0.4, 0.4, 0.028, 40), M.black);
    ring.position.set(0, 0.155, fz);
    gpu.add(ring);
  }

  gpu.position.set(GPU.x, BOARD.t / 2 + 0.4, (GPU.zRear + GPU.zFront) / 2 - 0.05);
  return gpu;
}

function buildGpuFan(name, offsetZ) {
  const fan = part(name);

  const hub = new THREE.Mesh(cylY(0.14, 0.14, 0.1, 28), M.shroudDark);
  fan.add(finish(hub));
  const cap = new THREE.Mesh(cylY(0.075, 0.075, 0.03, 20), M.capSilver);
  cap.position.y = 0.05;
  fan.add(cap);

  // Outer rim (torus + thin annulus) so the lifted cluster stays legible
  // without capping the blades under a solid disc. The torus is built in XY
  // like every TorusGeometry, so rotate it flat (XZ) to match the blades.
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.385, 0.03, 12, 56).rotateX(Math.PI / 2),
    M.shroud
  );
  fan.add(finish(rim));
  const rimFace = new THREE.Mesh(
    (() => {
      const s = new THREE.Shape();
      s.absarc(0, 0, 0.415, 0, TAU, false);
      const inner = new THREE.Path();
      inner.absarc(0, 0, 0.355, 0, TAU, true);
      s.holes.push(inner);
      return extrudeY(s, 0.028, { bevel: 0.004 });
    })(),
    M.shroud
  );
  fan.add(rimFace);

  for (let i = 0; i < 9; i++) {
    const holder = new THREE.Group();
    const blade = new THREE.Mesh(box(0.3, 0.018, 0.13), M.blade);
    blade.position.x = 0.24;
    blade.rotation.x = 0.5;
    holder.add(blade);
    holder.rotation.y = (i / 9) * TAU;
    fan.add(holder);
  }

  fan.position.set(GPU.x, BOARD.t / 2 + 0.58, offsetZ);
  return fan;
}

/* ------------------------------------------------------------- M.2 SSD ---- */

function buildM2Slot() {
  const slot = part('Part_M2Slot');
  const standoff = new THREE.Mesh(cylY(0.05, 0.05, 0.09, 16), M.capSilver);
  standoff.position.set(0.85, BOARD.t / 2 + 0.045, -0.1);
  slot.add(standoff);
  const housing = new THREE.Mesh(box(0.12, 0.07, 0.3), M.black);
  housing.position.set(-0.02, BOARD.t / 2 + 0.035, -0.1);
  slot.add(finish(housing));
  return slot;
}

function buildM2Ssd() {
  const ssd = part('Part_M2Ssd');
  const stick = new THREE.Mesh(box(0.82, 0.035, 0.28), M.pcb);
  ssd.add(finish(stick));
  const label = new THREE.Mesh(box(0.6, 0.012, 0.24), M.shroudDark);
  label.position.y = 0.023;
  ssd.add(label);
  const notch = new THREE.Mesh(box(0.03, 0.04, 0.2), M.gold);
  notch.position.set(-0.41, 0, 0);
  ssd.add(notch);
  ssd.position.set(0.42, BOARD.t / 2 + 0.14, -0.1);
  return ssd;
}

/* -------------------------------------------------------------- chipset ---- */

function buildChipset() {
  const chip = part('Part_Chipset');

  const die = new THREE.Mesh(box(0.55, 0.06, 0.55), M.black);
  chip.add(finish(die));

  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const fin = new THREE.Mesh(box(0.85, 0.34, 0.014), M.fin);
    fin.position.set(0, 0.24, 0.3 - t * 0.6);
    chip.add(fin);
  }

  chip.position.set(1.55, BOARD.t / 2 + 0.03, 1.35);
  return chip;
}

/* ---------------------------------------------------- power connectors ---- */

function buildPower24() {
  const pwr = part('Part_Power24');
  const block = new THREE.Mesh(box(0.34, 0.3, 1.15), M.black);
  pwr.add(finish(block));
  for (let i = 0; i < 2; i++) {
    const key = new THREE.Mesh(box(0.36, 0.05, 0.05), M.shroudDark);
    key.position.set(0, 0.12, i ? 0.3 : -0.42);
    pwr.add(key);
  }
  pwr.position.set(2.72, BOARD.t / 2 + 0.15, -1.35);
  return pwr;
}

function buildPower8() {
  const pwr = part('Part_Power8');
  const block = new THREE.Mesh(box(0.72, 0.28, 0.32), M.black);
  pwr.add(finish(block));
  const key = new THREE.Mesh(box(0.74, 0.05, 0.05), M.shroudDark);
  key.position.set(0, 0.11, 0.06);
  pwr.add(key);
  pwr.position.set(-2.0, BOARD.t / 2 + 0.14, -2.05);
  return pwr;
}

/* ------------------------------------------------- IO shield + battery ---- */

function buildIoShield() {
  const io = part('Part_IoShield');

  const plate = new THREE.Mesh(box(1.5, 0.34, 0.05), M.capSilver);
  io.add(finish(plate));

  const ports = [
    [-0.55, 0.02, 0.16, 0.12, M.black],
    [-0.18, 0.02, 0.1, 0.12, M.black],
    [0.12, 0.02, 0.1, 0.12, M.black],
    [0.46, 0.0, 0.24, 0.14, M.shroudDark],
    [0.72, -0.02, 0.08, 0.1, M.shroud],
  ];
  for (const [px, py, pw, pd, mat] of ports) {
    const port = new THREE.Mesh(box(pw, 0.13, pd), mat);
    port.position.set(px, py, 0.06);
    io.add(port);
  }

  io.position.set(-1.55, BOARD.t / 2 + 0.24, -2.42);
  return io;
}

function buildBattery() {
  const bat = part('Part_Battery');
  const holder = new THREE.Mesh(box(0.4, 0.05, 0.4), M.shroudDark);
  bat.add(finish(holder));
  const coin = new THREE.Mesh(cylY(0.16, 0.16, 0.035, 36), M.capSilver);
  coin.position.y = 0.04;
  bat.add(finish(coin));
  bat.position.set(-2.3, BOARD.t / 2 + 0.06, 1.7);
  return bat;
}

function buildSata() {
  const sata = part('Part_Sata');
  for (let i = 0; i < 4; i++) {
    const port = new THREE.Mesh(box(0.3, 0.14, 0.13), M.black);
    port.position.set(0, 0, i * 0.24);
    sata.add(finish(port));
    const contact = new THREE.Mesh(box(0.05, 0.08, 0.09), M.gold);
    contact.position.set(-0.14, 0, i * 0.24);
    sata.add(contact);
  }
  sata.position.set(2.8, BOARD.t / 2 + 0.09, 0.95);
  return sata;
}

/* ---------------------------------------------------------------- export ---- */

const root = new THREE.Group();
root.name = 'MotherboardAssembly';

const parts = [
  buildPCB(),
  buildCpu(),
  buildCpuHeatsink(),
  buildCpuFan(),
  buildVrm(),
  buildRamSlots(),
  buildDimm('Part_RamA', RAM_SLOTS[1]),
  buildDimm('Part_RamB', RAM_SLOTS[3]),
  buildGpuSlot(),
  buildGpu(),
  buildGpuFan('Part_GpuFanA', (GPU.zRear + GPU.zFront) / 2 - 0.05 - 0.62),
  buildGpuFan('Part_GpuFanB', (GPU.zRear + GPU.zFront) / 2 - 0.05 + 0.58),
  buildM2Slot(),
  buildM2Ssd(),
  buildChipset(),
  buildPower24(),
  buildPower8(),
  buildIoShield(),
  buildBattery(),
  buildSata(),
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
    process.exit(1);
  },
  { binary: true, onlyVisible: true }
);

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COAXIAL_ASSEMBLY } from '../src/coaxial-assembly.js';
import { MOTHERBOARD_ASSEMBLY } from '../src/motherboard-assembly.js';
import { WATER_PUMP_ASSEMBLY } from '../src/water-pump-assembly.js';
import { TURBOFAN_ASSEMBLY } from '../src/turbofan-assembly.js';
import { TRICYCLE_ASSEMBLY } from '../src/tricycle-assembly.js';

test('coaxial part table is complete and uniquely indexed', () => {
  const parts = Object.entries(COAXIAL_ASSEMBLY.parts);
  assert.equal(parts.length, 9);
  const indexes = parts.map(([, part]) => part.index).sort((a, b) => a - b);
  assert.deepEqual(indexes, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [, part] of parts) {
    assert.ok(part.label, 'missing label');
    assert.ok(typeof part.cn === 'string', 'missing cn');
    assert.ok(part.meta, 'missing meta');
  }
});

test('coaxial explode vectors and kinematics only reference known parts', () => {
  const names = new Set(Object.keys(COAXIAL_ASSEMBLY.parts));
  const vectors = Object.keys(COAXIAL_ASSEMBLY.explodeVectors);
  assert.equal(vectors.length, names.size);
  for (const name of vectors) assert.ok(names.has(name), `vector for unknown part ${name}`);
  for (const name of Object.keys(COAXIAL_ASSEMBLY.kinematics.parts)) {
    assert.ok(names.has(name), `kinematics for unknown part ${name}`);
  }
  assert.equal(COAXIAL_ASSEMBLY.kinematics.axis.length, 3);
  assert.ok(COAXIAL_ASSEMBLY.kinematics.speed > 0);
});

test('motherboard part table is complete and uniquely indexed', () => {
  const parts = Object.entries(MOTHERBOARD_ASSEMBLY.parts);
  assert.equal(parts.length, 20);
  const indexes = parts.map(([, part]) => part.index).sort((a, b) => a - b);
  assert.deepEqual(indexes, Array.from({ length: 20 }, (_, i) => i + 1));
  for (const [, part] of parts) {
    assert.ok(part.label, 'missing label');
    assert.ok(typeof part.cn === 'string', 'missing cn');
    assert.ok(part.meta, 'missing meta');
  }
});

test('motherboard vectors and kinematics only reference known parts', () => {
  const names = new Set(Object.keys(MOTHERBOARD_ASSEMBLY.parts));
  for (const name of Object.keys(MOTHERBOARD_ASSEMBLY.explodeVectors)) {
    assert.ok(names.has(name), `vector for unknown part ${name}`);
  }
  assert.equal(Object.keys(MOTHERBOARD_ASSEMBLY.explodeVectors).length, names.size);
  for (const name of Object.keys(MOTHERBOARD_ASSEMBLY.kinematics.parts)) {
    assert.ok(names.has(name), `kinematics for unknown part ${name}`);
  }
  // PCB is the spine and must not travel.
  assert.deepEqual(MOTHERBOARD_ASSEMBLY.explodeVectors.Part_PCB, [0, 0, 0]);
  // GPU fans face +Y; the front-mounted tower fan overrides to +Z.
  assert.equal(MOTHERBOARD_ASSEMBLY.kinematics.axis.join(','), '0,1,0');
  assert.deepEqual(MOTHERBOARD_ASSEMBLY.kinematics.partAxes, {
    Part_CpuFan: [0, 0, 1],
  });
  for (const name of Object.keys(MOTHERBOARD_ASSEMBLY.kinematics.partAxes)) {
    assert.ok(names.has(name), `axis override for unknown part ${name}`);
  }
  assert.deepEqual(MOTHERBOARD_ASSEMBLY.kinematics.parts, {
    Part_CpuFan: 1,
    Part_GpuFanA: -1,
    Part_GpuFanB: 1,
  });
});

test('water pump part table is complete and uniquely indexed', () => {
  const parts = Object.entries(WATER_PUMP_ASSEMBLY.parts);
  assert.equal(parts.length, 23);
  const indexes = parts.map(([, part]) => part.index).sort((a, b) => a - b);
  assert.deepEqual(indexes, Array.from({ length: 23 }, (_, i) => i + 1));
  for (const [, part] of parts) {
    assert.ok(part.label, 'missing label');
    assert.ok(typeof part.cn === 'string' && part.cn, 'missing cn');
    assert.ok(part.meta, 'missing meta');
  }
  assert.ok(WATER_PUMP_ASSEMBLY.parts.Part_PressureSwitchLid);
});

test('water pump vectors and kinematics only reference known parts', () => {
  const names = new Set(Object.keys(WATER_PUMP_ASSEMBLY.parts));
  for (const name of Object.keys(WATER_PUMP_ASSEMBLY.explodeVectors)) {
    assert.ok(names.has(name), `vector for unknown part ${name}`);
  }
  assert.equal(Object.keys(WATER_PUMP_ASSEMBLY.explodeVectors).length, names.size);
  for (const name of Object.keys(WATER_PUMP_ASSEMBLY.kinematics.parts)) {
    assert.ok(names.has(name), `kinematics for unknown part ${name}`);
  }
  // The base is the spine and must not travel.
  assert.deepEqual(WATER_PUMP_ASSEMBLY.explodeVectors.Part_Base, [0, 0, 0]);
  // Fan, rotor and impeller turn on the motor shaft (+X).
  assert.equal(WATER_PUMP_ASSEMBLY.kinematics.axis.join(','), '1,0,0');
  assert.deepEqual(WATER_PUMP_ASSEMBLY.kinematics.parts, {
    Part_Fan: 1,
    Part_Rotor: 1,
    Part_Impeller: 1,
  });
  // The RUN overlay has a priming cycle: air, recirculation, then water.
  assert.ok(Array.isArray(WATER_PUMP_ASSEMBLY.flows));
  assert.equal(WATER_PUMP_ASSEMBLY.flows.length, 3);
  for (const stream of WATER_PUMP_ASSEMBLY.flows) {
    assert.ok(Array.isArray(stream.path));
    assert.ok(stream.path.length >= 2);
    assert.ok(Array.isArray(stream.window));
    for (const point of stream.path) {
      assert.equal(point.length, 3);
      assert.ok(point.every((value) => Number.isFinite(value)));
    }
  }
  assert.equal(WATER_PUMP_ASSEMBLY.flowCycle, 12);
});

test('turbofan part table is complete and uniquely indexed', () => {
  const parts = Object.entries(TURBOFAN_ASSEMBLY.parts);
  assert.equal(parts.length, 24);
  const indexes = parts.map(([, part]) => part.index).sort((a, b) => a - b);
  assert.deepEqual(indexes, Array.from({ length: 24 }, (_, i) => i + 1));
  for (const [, part] of parts) {
    assert.ok(part.label, 'missing label');
    assert.ok(typeof part.cn === 'string' && part.cn, 'missing cn');
    assert.ok(part.meta, 'missing meta');
  }
});

test('turbofan vectors and kinematics only reference known parts', () => {
  const names = new Set(Object.keys(TURBOFAN_ASSEMBLY.parts));
  for (const name of Object.keys(TURBOFAN_ASSEMBLY.explodeVectors)) {
    assert.ok(names.has(name), `vector for unknown part ${name}`);
  }
  assert.equal(Object.keys(TURBOFAN_ASSEMBLY.explodeVectors).length, names.size);
  for (const name of Object.keys(TURBOFAN_ASSEMBLY.kinematics.parts)) {
    assert.ok(names.has(name), `kinematics for unknown part ${name}`);
  }
  assert.equal(TURBOFAN_ASSEMBLY.kinematics.axis.join(','), '1,0,0');
});

test('turbofan runs two counter-rotating spools', () => {
  const k = TURBOFAN_ASSEMBLY.kinematics;
  // N1: spinner / fan / booster / LPT / LP shaft all turn together at 1x.
  for (const name of ['Part_Spinner', 'Part_Fan', 'Part_Booster', 'Part_LPT', 'Part_LPShaft']) {
    assert.equal(k.parts[name], 1, `${name} should be N1 (1x)`);
  }
  // N2: HPC and HPT counter-rotate at the documented 2.4x.
  assert.equal(k.parts.Part_HPC, k.parts.Part_HPT);
  assert.equal(k.parts.Part_HPC, -2.4, 'N2 must counter-rotate at 2.4x');
  // Static structures must not spin.
  for (const name of ['Part_FanCase', 'Part_CoreCase', 'Part_FrontBearing', 'Part_FADEC']) {
    assert.equal(k.parts[name], undefined, `${name} should be static`);
  }
});

test('turbofan has bypass + cold-core + hot-core flow streams', () => {
  assert.ok(Array.isArray(TURBOFAN_ASSEMBLY.flows));
  assert.equal(TURBOFAN_ASSEMBLY.flows.length, 3);
  const names = TURBOFAN_ASSEMBLY.flows.map((f) => f.name).sort();
  assert.deepEqual(names, ['bypass', 'core-cold', 'core-hot']);
  for (const stream of TURBOFAN_ASSEMBLY.flows) {
    assert.ok(Array.isArray(stream.path) && stream.path.length >= 2);
    assert.deepEqual(stream.window, [0, 1]);
    for (const point of stream.path) {
      assert.equal(point.length, 3);
      assert.ok(point.every((value) => Number.isFinite(value)));
    }
  }
  assert.equal(TURBOFAN_ASSEMBLY.flowCycle, 10);
});

test('tricycle part table is complete and uniquely indexed', () => {
  const parts = Object.entries(TRICYCLE_ASSEMBLY.parts);
  assert.equal(parts.length, 22);
  const indexes = parts.map(([, part]) => part.index).sort((a, b) => a - b);
  assert.deepEqual(indexes, Array.from({ length: 22 }, (_, i) => i + 1));
  for (const [, part] of parts) {
    assert.ok(part.label, 'missing label');
    assert.ok(typeof part.cn === 'string' && part.cn, 'missing cn');
    assert.ok(part.meta, 'missing meta');
  }
});

test('tricycle vectors and kinematics only reference known parts', () => {
  const names = new Set(Object.keys(TRICYCLE_ASSEMBLY.parts));
  for (const name of Object.keys(TRICYCLE_ASSEMBLY.explodeVectors)) {
    assert.ok(names.has(name), `vector for unknown part ${name}`);
  }
  assert.equal(Object.keys(TRICYCLE_ASSEMBLY.explodeVectors).length, names.size);
  for (const name of Object.keys(TRICYCLE_ASSEMBLY.kinematics.parts)) {
    assert.ok(names.has(name), `kinematics for unknown part ${name}`);
  }
  assert.equal(TRICYCLE_ASSEMBLY.kinematics.axis.join(','), '0,0,1');
});

test('tricycle spins wheels and motor but not the static structure', () => {
  const k = TRICYCLE_ASSEMBLY.kinematics;
  for (const name of ['Part_RearWheelL', 'Part_RearWheelR', 'Part_Differential']) {
    assert.equal(k.parts[name], 1, `${name} should turn with the wheels`);
  }
  // Smaller front tyre rolls 2.6/2.4 = 13/12 times the rear wheel rate.
  assert.equal(k.parts.Part_FrontWheel, 13 / 12);
  assert.equal(k.parts.Part_Motor, 3, 'motor spins 3x before the gear reduction');
  for (const name of ['Part_Frame', 'Part_RearAxle', 'Part_CargoBed', 'Part_Controller']) {
    assert.equal(k.parts[name], undefined, `${name} should be static`);
  }
});

test('tricycle has one continuous power flow stream', () => {
  assert.ok(Array.isArray(TRICYCLE_ASSEMBLY.flows));
  assert.equal(TRICYCLE_ASSEMBLY.flows.length, 1);
  const stream = TRICYCLE_ASSEMBLY.flows[0];
  assert.equal(stream.name, 'power');
  assert.deepEqual(stream.window, [0, 1]);
  assert.ok(stream.path.length >= 2);
  for (const point of stream.path) {
    assert.equal(point.length, 3);
    assert.ok(point.every((value) => Number.isFinite(value)));
  }
  assert.equal(TRICYCLE_ASSEMBLY.flowCycle, 8);
});

test('every assembly ships well-formed explode vectors and surface recipes', () => {
  const all = [
    COAXIAL_ASSEMBLY,
    MOTHERBOARD_ASSEMBLY,
    WATER_PUMP_ASSEMBLY,
    TURBOFAN_ASSEMBLY,
    TRICYCLE_ASSEMBLY,
  ];
  for (const spec of all) {
    const vectors = spec.explodeVectors;
    if (vectors && typeof vectors === 'object') {
      for (const [name, v] of Object.entries(vectors)) {
        assert.ok(Array.isArray(v) && v.length === 3, `${name} vector must be [x,y,z]`);
        assert.ok(v.every((n) => Number.isFinite(n)), `${name} vector must be finite`);
      }
    }
    for (const [name, recipe] of Object.entries(spec.surfaceRecipes ?? {})) {
      assert.ok(Array.isArray(recipe) && recipe.length === 4, `${name} recipe must be 4 numbers`);
      assert.ok(recipe.every((n) => Number.isFinite(n)), `${name} recipe must be finite`);
    }
  }
});

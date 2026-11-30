#!/usr/bin/env node
/**
 * Reproducible glTF optimization for the exploded-view viewer assemblies.
 *
 * Runs @gltf-transform/cli 4.5.1 `optimize` with flatten/join/palette/simplify
 * AND instance disabled, then verifies that the expected Part_* nodes and named
 * materials survived. `instance` must stay off: left on (the CLI default) it
 * hoists repeated meshes (bearing balls, fan blades, capacitors) into unnamed
 * instanced nodes at the scene root, outside the Part_* clusters, so explode /
 * RUN / focus silently skip them. Verification therefore asserts per-part
 * triangle conservation and that no mesh node lives outside the assembly
 * subtree, not merely that names and a global triangle total survived.
 * The source asset is hashed before and after the run and must not change.
 *
 * Usage: node tools/optimize-model.mjs [preset]
 *   preset: 'coaxial' (default), 'motherboard', 'water-pump', 'turbofan' or 'tricycle'
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PRESETS = {
  coaxial: {
    input: 'model.glb',
    output: 'model.web.glb',
    assembly: 'CoaxialDriveAssembly',
    parts: [
      'Part_EndCapA',
      'Part_BearingA',
      'Part_GearA',
      'Part_Spacer',
      'Part_GearB',
      'Part_BearingB',
      'Part_EndCapB',
      'Part_BrakeDisc',
      'Part_Shaft',
    ],
    materials: [
      'Graphite',
      'Machined Steel',
      'Anodized Orange',
      'Black Oxide',
      'Dark Steel',
      'Chrome',
      'Rubber',
      'Copper Alloy',
      'Graphite Satin',
    ],
  },
  motherboard: {
    input: 'motherboard.glb',
    output: 'motherboard.web.glb',
    assembly: 'MotherboardAssembly',
    parts: [
      'Part_PCB',
      'Part_Cpu',
      'Part_CpuHeatsink',
      'Part_CpuFan',
      'Part_Vrm',
      'Part_RamSlots',
      'Part_RamA',
      'Part_RamB',
      'Part_GpuSlot',
      'Part_Gpu',
      'Part_GpuFanA',
      'Part_GpuFanB',
      'Part_M2Slot',
      'Part_M2Ssd',
      'Part_Chipset',
      'Part_Power24',
      'Part_Power8',
      'Part_IoShield',
      'Part_Battery',
      'Part_Sata',
    ],
    materials: [
      'PCB Matte',
      'PCB Silk',
      'Gold Contact',
      'Aluminum Fin',
      'Nickel Shroud',
      'Dark Shroud',
      'Fan Blade',
      'Connector Black',
      'Cap Silver',
      'Inductor Grey',
    ],
  },
  'water-pump': {
    input: 'water-pump.glb',
    output: 'water-pump.web.glb',
    assembly: 'WaterPumpAssembly',
    parts: [
      'Part_Base',
      'Part_FanCover',
      'Part_Fan',
      'Part_MotorRearCap',
      'Part_MotorHousing',
      'Part_Stator',
      'Part_Rotor',
      'Part_MotorFrontCap',
      'Part_Bearing',
      'Part_TerminalBox',
      'Part_Capacitor',
      'Part_PressureTank',
      'Part_MechanicalSeal',
      'Part_Impeller',
      'Part_Volute',
      'Part_Oring',
      'Part_PumpCover',
      'Part_CheckValve',
      'Part_InletUnion',
      'Part_Outlet',
      'Part_PressureSwitch',
      'Part_PressureSwitchLid',
      'Part_Bolts',
    ],
    materials: [
      'Pump Green',
      'Pump Dark Green',
      'Motor Black',
      'Machined Steel',
      'Cast Iron',
      'Brass Impeller',
      'Copper Winding',
      'Rubber Seal',
      'Ceramic Seal',
      'Plastic Black',
      'Label Cream',
      'Red Accent',
      'Chrome',
    ],
  },
  turbofan: {
    input: 'turbofan.glb',
    output: 'turbofan.web.glb',
    assembly: 'TurbofanAssembly',
    parts: [
      'Part_Spinner',
      'Part_Fan',
      'Part_IntakeLip',
      'Part_FanCase',
      'Part_OGV',
      'Part_FrontBearing',
      'Part_Booster',
      'Part_HPC',
      'Part_HPCStator',
      'Part_CoreCase',
      'Part_Combustor',
      'Part_FuelNozzles',
      'Part_HPTNGV',
      'Part_HPT',
      'Part_LPT',
      'Part_LPShaft',
      'Part_TurbineFrame',
      'Part_TailCone',
      'Part_CoreNozzle',
      'Part_FanCowl',
      'Part_BypassNozzle',
      'Part_AGB',
      'Part_FADEC',
      'Part_Mounts',
    ],
    materials: [
      'Titanium Fan',
      'Spinner Gloss',
      'Spiral White',
      'Nacelle Pearl',
      'Case Titanium',
      'Core Case Steel',
      'Compressor Steel',
      'Guide Vane Steel',
      'Nickel Hot',
      'Liner Alloy',
      'Shaft Steel',
      'Cast Accessory',
      'FADEC Black',
      'Accent Orange',
      'Rubber Seal',
    ],
  },
  tricycle: {
    input: 'tricycle.glb',
    output: 'tricycle.web.glb',
    assembly: 'TricycleAssembly',
    parts: [
      'Part_CargoBed',
      'Part_Frame',
      'Part_LeafSprings',
      'Part_RearAxle',
      'Part_Differential',
      'Part_Motor',
      'Part_RearWheelL',
      'Part_RearWheelR',
      'Part_RearBrakes',
      'Part_Battery',
      'Part_Controller',
      'Part_Harness',
      'Part_Seat',
      'Part_Handlebar',
      'Part_Throttle',
      'Part_FrontFork',
      'Part_FrontWheel',
      'Part_FrontBrake',
      'Part_Headlamp',
      'Part_Fenders',
      'Part_TailLamp',
      'Part_ParkingBrake',
    ],
    materials: [
      'Bed Blue',
      'Frame Graphite',
      'Machined Steel',
      'Chrome Rim',
      'Rubber Tire',
      'Spring Steel',
      'Battery Black',
      'Controller Alloy',
      'Copper Winding',
      'Plastic Black',
      'Lamp Glass',
      'Seat Vinyl',
      'Loom Black',
      'Red Lens',
      'Accent Orange',
    ],
  },
};

const presetName = process.argv[2] || 'coaxial';
const preset = PRESETS[presetName];
if (!preset) {
  console.error(`optimize-model: unknown preset "${presetName}" (available: ${Object.keys(PRESETS).join(', ')})`);
  process.exit(2);
}

const INPUT = path.join(ROOT, 'assets', preset.input);
const OUTPUT = path.join(ROOT, 'assets', preset.output);

const CLI_VERSION = '4.5.1';
const ASSEMBLY = preset.assembly;
const PARTS = preset.parts;
const MATERIALS = preset.materials;
const REQUIRED_EXTENSIONS = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"

const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const formatBytes = (bytes) => `${(bytes / 1_000_000).toFixed(2)} MB (${bytes.toLocaleString('en-US')} bytes)`;
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const line = (char = '-') => console.log(char.repeat(64));

function parseGLB(file) {
  const buffer = readFileSync(file);
  if (buffer.length < 20 || buffer.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error(`${rel(file)} is not a valid GLB file.`);
  }
  const version = buffer.readUInt32LE(4);
  if (version !== 2) throw new Error(`${rel(file)} uses glTF version ${version}; expected 2.`);

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkLength = buffer.readUInt32LE(offset);
    const chunkType = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + chunkLength > buffer.length) break;
    if (chunkType === CHUNK_JSON) {
      const text = buffer
        .subarray(start, start + chunkLength)
        .toString('utf8')
        .replace(/\u0000+$/g, '')
        .trim();
      const json = JSON.parse(text);
      if (json.asset?.version !== '2.0') {
        throw new Error(`${rel(file)} JSON chunk is not glTF 2.0.`);
      }
      return { json, bytes: buffer.length };
    }
    offset = start + chunkLength;
  }
  throw new Error(`${rel(file)} has no JSON chunk.`);
}

function triangleCount(mesh, json) {
  let triangles = 0;
  for (const primitive of mesh.primitives ?? []) {
    const mode = primitive.mode ?? 4;
    if (mode !== 4) continue;
    const position = json.accessors?.[primitive.attributes?.POSITION];
    if (!position) continue;
    const indices = primitive.indices === undefined ? null : json.accessors?.[primitive.indices];
    triangles += (indices ? indices.count : position.count) / 3;
  }
  return triangles;
}

/** Primitive triangles plus instanced/duplicated node references. */
function measureGeometry(json) {
  let primitiveTriangles = 0;
  for (const mesh of json.meshes ?? []) primitiveTriangles += triangleCount(mesh, json);

  let renderedTriangles = 0;
  let meshNodes = 0;
  let instancedNodes = 0;
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    const mesh = json.meshes?.[node.mesh];
    if (!mesh) continue;
    meshNodes += 1;
    let instances = 1;
    const instancing = node.extensions?.EXT_mesh_gpu_instancing;
    if (instancing) {
      const attribute =
        instancing.attributes?.TRANSLATION ??
        instancing.attributes?.ROTATION ??
        instancing.attributes?.SCALE;
      instances = json.accessors?.[attribute]?.count ?? 0;
      if (instances > 0) instancedNodes += 1;
    }
    renderedTriangles += triangleCount(mesh, json) * instances;
  }
  return { primitiveTriangles, renderedTriangles, meshNodes, instancedNodes };
}

/** Primitive count and TEXCOORD_0 coverage, used to assert UV survival. */
function attributeUsage(json) {
  let primitives = 0;
  let withTexcoord = 0;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      primitives += 1;
      if (primitive.attributes?.TEXCOORD_0 !== undefined) withTexcoord += 1;
    }
  }
  return { primitives, withTexcoord };
}

/** Index set of a named node plus all of its descendants. */
function subtreeIndices(json, name) {
  const nodes = json.nodes ?? [];
  const rootIdx = nodes.findIndex((node) => node.name === name);
  const members = new Set();
  if (rootIdx < 0) return { rootIdx, members };
  const stack = [rootIdx];
  while (stack.length) {
    const i = stack.pop();
    if (i === undefined || members.has(i)) continue;
    members.add(i);
    for (const child of nodes[i].children ?? []) stack.push(child);
  }
  return { rootIdx, members };
}

/** Rendered triangles (instancing-aware) restricted to a node index set. */
function renderedTrianglesIn(json, indexSet) {
  const nodes = json.nodes ?? [];
  let total = 0;
  for (const i of indexSet) {
    const node = nodes[i];
    if (node?.mesh === undefined) continue;
    const mesh = json.meshes?.[node.mesh];
    if (!mesh) continue;
    let instances = 1;
    const instancing = node.extensions?.EXT_mesh_gpu_instancing;
    if (instancing) {
      const attribute =
        instancing.attributes?.TRANSLATION ??
        instancing.attributes?.ROTATION ??
        instancing.attributes?.SCALE;
      instances = json.accessors?.[attribute]?.count ?? 0;
    }
    total += triangleCount(mesh, json) * instances;
  }
  return total;
}

function findPackageJson(startDirectory) {
  let directory = startDirectory;
  while (true) {
    const candidate = path.join(directory, 'package.json');
    if (existsSync(candidate)) {
      try {
        const pkg = JSON.parse(readFileSync(candidate, 'utf8'));
        if (pkg.name === '@gltf-transform/cli') return { packagePath: candidate, pkg };
      } catch {
        // Keep walking: an unrelated or malformed package.json is not the CLI.
      }
    }
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

function resolveCli() {
  const require = createRequire(import.meta.url);
  let entryPath;
  try {
    // The package's exports map exposes its entry point, not package.json.
    entryPath = require.resolve('@gltf-transform/cli');
  } catch {
    throw new Error(
      `@gltf-transform/cli is not installed. Run: npm install --save-dev --save-exact @gltf-transform/cli@${CLI_VERSION}`,
    );
  }
  const found = findPackageJson(path.dirname(entryPath));
  if (!found) throw new Error('Could not locate @gltf-transform/cli package metadata.');
  const { packagePath, pkg } = found;
  if (pkg.version !== CLI_VERSION) {
    throw new Error(
      `Expected @gltf-transform/cli ${CLI_VERSION}, found ${pkg.version}. ` +
        `Run: npm install --save-dev --save-exact @gltf-transform/cli@${CLI_VERSION}`,
    );
  }
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.['gltf-transform'];
  if (!bin) throw new Error('Could not locate the gltf-transform CLI entry point.');
  const cliPath = path.resolve(path.dirname(packagePath), bin);
  if (!existsSync(cliPath)) throw new Error(`CLI entry point is missing: ${cliPath}`);
  return { cliPath, version: pkg.version };
}

function runOptimize(cliPath) {
  const args = [
    cliPath,
    'optimize',
    rel(INPUT),
    rel(OUTPUT),
    '--flatten',
    'false',
    '--join',
    'false',
    '--palette',
    'false',
    '--simplify',
    'false',
    '--instance',
    'false',
    '--compress',
    'meshopt',
  ];
  console.log(`\n> gltf-transform ${args.slice(2).join(' ')}\n`);
  const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`gltf-transform exited with code ${result.status ?? 'unknown'}.`);
  }
}

function verify() {
  const failures = [];
  const fail = (message) => failures.push(message);

  if (!existsSync(OUTPUT)) throw new Error(`Output was not created: ${rel(OUTPUT)}`);
  const outputStat = statSync(OUTPUT);
  if (outputStat.size === 0) fail('Output file is empty.');

  const source = parseGLB(INPUT);
  const output = parseGLB(OUTPUT);

  const nodeNames = new Set((output.json.nodes ?? []).map((node) => node.name).filter(Boolean));
  const materialNames = new Set((output.json.materials ?? []).map((material) => material.name).filter(Boolean));
  const usedExtensions = output.json.extensionsUsed ?? [];
  const requiredExtensions = output.json.extensionsRequired ?? [];

  if (!nodeNames.has(ASSEMBLY)) fail(`Missing node: ${ASSEMBLY}`);
  const missingParts = PARTS.filter((part) => !nodeNames.has(part));
  if (missingParts.length) fail(`Missing part node(s): ${missingParts.join(', ')}`);

  const missingMaterials = MATERIALS.filter((name) => !materialNames.has(name));
  if (missingMaterials.length) fail(`Missing material(s): ${missingMaterials.join(', ')}`);

  for (const extension of REQUIRED_EXTENSIONS) {
    if (!usedExtensions.includes(extension)) fail(`Extension not used: ${extension}`);
    if (!requiredExtensions.includes(extension)) fail(`Extension not required: ${extension}`);
  }

  const sourceGeometry = measureGeometry(source.json);
  const outputGeometry = measureGeometry(output.json);
  if (sourceGeometry.renderedTriangles !== outputGeometry.renderedTriangles) {
    fail(
      `Triangle mismatch: source ${sourceGeometry.renderedTriangles.toLocaleString('en-US')} vs ` +
        `output ${outputGeometry.renderedTriangles.toLocaleString('en-US')}.`,
    );
  }

  // Structural integrity: a global triangle total can stay constant while the
  // instance pass moves geometry out of the Part_* clusters into unnamed root
  // nodes. Assert ownership and per-part conservation so that cannot pass.
  const outTree = subtreeIndices(output.json, ASSEMBLY);
  const strayMesh = (output.json.nodes ?? [])
    .map((node, i) => ({ node, i }))
    .filter(({ node, i }) => node.mesh !== undefined && !outTree.members.has(i));
  if (strayMesh.length) {
    fail(
      `Mesh node(s) outside ${ASSEMBLY} (instance-pass hoisting?): ` +
        strayMesh.map(({ node, i }) => node.name || `#${i}`).join(', '),
    );
  }
  for (const part of PARTS) {
    const outPart = subtreeIndices(output.json, part);
    if (outPart.rootIdx < 0) continue; // already reported as missing above
    if (!outTree.members.has(outPart.rootIdx)) {
      fail(`Part ${part} is not a descendant of ${ASSEMBLY}.`);
    }
    const srcPart = subtreeIndices(source.json, part);
    const srcTriangles = renderedTrianglesIn(source.json, srcPart.members);
    const outTriangles = renderedTrianglesIn(output.json, outPart.members);
    if (srcTriangles === 0) fail(`Source part ${part} contains no geometry.`);
    if (outTriangles === 0) fail(`Part ${part} lost all of its geometry.`);
    if (srcTriangles !== outTriangles) {
      fail(`Part ${part} triangle mismatch: source ${srcTriangles} vs output ${outTriangles}.`);
    }
  }

  const sourceAttributes = attributeUsage(source.json);
  const outputAttributes = attributeUsage(output.json);

  line('=');
  console.log('GLB OPTIMIZATION REPORT');
  line('=');
  console.log(`CLI             @gltf-transform/cli ${CLI_VERSION}`);
  console.log(`Input           ${rel(INPUT)}  ${formatBytes(source.bytes)}`);
  console.log(`Output          ${rel(OUTPUT)}  ${formatBytes(output.bytes)}`);
  const saved = source.bytes > 0 ? (1 - output.bytes / source.bytes) * 100 : 0;
  console.log(`Size change     ${saved >= 0 ? '-' : '+'}${Math.abs(saved).toFixed(1)}%`);
  console.log(`Nodes           ${output.json.nodes?.length ?? 0}`);
  console.log(`Meshes          ${output.json.meshes?.length ?? 0}`);
  console.log(`Materials       ${materialNames.size}`);
  console.log(
    `UVs             ${outputAttributes.withTexcoord}/${outputAttributes.primitives} output primitives ` +
      `(source ${sourceAttributes.withTexcoord}/${sourceAttributes.primitives}; unused UVs are pruned)`,
  );
  console.log(
    `Triangles       ${Math.round(outputGeometry.primitiveTriangles).toLocaleString('en-US')} in mesh primitives`,
  );
  console.log(
    `                ${Math.round(outputGeometry.renderedTriangles).toLocaleString('en-US')} rendered ` +
      `(${outputGeometry.meshNodes} mesh nodes, ${outputGeometry.instancedNodes} instanced)`,
  );
  console.log(`Extensions      ${usedExtensions.length ? usedExtensions.join(', ') : '(none)'}`);
  console.log(`Required        ${requiredExtensions.length ? requiredExtensions.join(', ') : '(none)'}`);
  console.log('');

  console.log(`Hierarchy       ${nodeNames.has(ASSEMBLY) ? 'OK' : 'FAIL'} ${ASSEMBLY}`);
  for (const part of PARTS) {
    console.log(`                ${nodeNames.has(part) ? 'OK  ' : 'FAIL'} ${part}`);
  }
  console.log('');
  console.log(`Materials       ${MATERIALS.length - missingMaterials.length}/${MATERIALS.length} preserved`);
  for (const material of MATERIALS) {
    console.log(`                ${materialNames.has(material) ? 'OK  ' : 'FAIL'} ${material}`);
  }
  console.log('');

  if (failures.length) {
    line('=');
    console.error('RESULT: FAILED');
    for (const failure of failures) console.error(`  - ${failure}`);
    line('=');
    process.exitCode = 1;
    return false;
  }

  line('=');
  console.log('RESULT: OK - hierarchy, materials and geometry verified');
  line('=');
  return true;
}

function main() {
  if (!existsSync(INPUT)) throw new Error(`Source model not found: ${rel(INPUT)}`);

  const sourceHashBefore = sha256(readFileSync(INPUT));
  const { cliPath, version } = resolveCli();
  console.log(`gltf-transform CLI ${version} (${rel(cliPath)})`);

  runOptimize(cliPath);

  const sourceHashAfter = sha256(readFileSync(INPUT));
  if (sourceHashBefore !== sourceHashAfter) {
    throw new Error(`Source model was modified during optimization: ${rel(INPUT)}`);
  }
  console.log(`\nSource integrity  unchanged (sha256 ${sourceHashAfter.slice(0, 16)}...)`);

  const ok = verify();
  console.log(`Source hash       ${sourceHashAfter}`);
  if (!ok) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`\nERROR: ${error.message}`);
  process.exitCode = 1;
}

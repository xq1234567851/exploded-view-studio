import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  applySurfaceDetail,
  DETAIL_UNIFORM,
  DETAIL_PROGRAM_KEY,
} from '../src/surface-detail.js';

const RECIPES = { 'Machined Steel': [22, 0.075, 0.022, 70] };

test('disabled layer returns the material untouched', () => {
  const material = new THREE.MeshStandardMaterial({ name: 'Machined Steel' });
  // three's Material base ships empty onBeforeCompile / customProgramCacheKey
  // methods; assert they are not replaced rather than absent.
  const beforeCompile = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey;
  const result = applySurfaceDetail(material, RECIPES, false);
  assert.equal(result, material);
  assert.equal(material.onBeforeCompile, beforeCompile);
  assert.equal(material.customProgramCacheKey, beforeKey);
});

test('materials without a recipe pass through untouched', () => {
  const material = new THREE.MeshStandardMaterial({ name: 'Unknown Alloy' });
  const beforeCompile = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey;
  const result = applySurfaceDetail(material, RECIPES, true);
  assert.equal(result, material);
  assert.equal(material.onBeforeCompile, beforeCompile);
  assert.equal(material.customProgramCacheKey, beforeKey);
});

test('non-standard materials are never patched', () => {
  const material = new THREE.MeshBasicMaterial({ name: 'Machined Steel' });
  const beforeCompile = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey;
  const result = applySurfaceDetail(material, RECIPES, true);
  assert.equal(result, material);
  assert.equal(material.onBeforeCompile, beforeCompile);
  assert.equal(material.customProgramCacheKey, beforeKey);
});

test('a recipe for a standard material installs the patch hooks', () => {
  const material = new THREE.MeshStandardMaterial({ name: 'Machined Steel' });
  const result = applySurfaceDetail(material, RECIPES, true);
  assert.equal(result, material);
  assert.equal(typeof material.onBeforeCompile, 'function');
  assert.equal(material.customProgramCacheKey(), DETAIL_PROGRAM_KEY);
});

test('onBeforeCompile injects the uniform and the object-space GLSL', () => {
  const material = new THREE.MeshStandardMaterial({ name: 'Machined Steel' });
  applySurfaceDetail(material, RECIPES, true);

  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>',
    fragmentShader:
      '#include <roughnessmap_fragment>\n#include <normal_fragment_begin>',
  };
  material.onBeforeCompile(shader);

  const uniform = shader.uniforms[DETAIL_UNIFORM];
  assert.ok(uniform, 'uDetail uniform missing');
  assert.ok(uniform.value instanceof THREE.Vector4);
  assert.deepEqual(
    uniform.value.toArray(),
    RECIPES['Machined Steel']
  );

  // Vertex: surface position captured after begin_vertex.
  assert.ok(
    shader.vertexShader.includes('vSurfacePos = position;'),
    'vertex shader missing surface position capture'
  );

  // Fragment: declarations prepended, roughness and normal blocks inserted.
  assert.ok(
    shader.fragmentShader.startsWith(`\nvarying vec3 vSurfacePos;`) ||
      shader.fragmentShader.includes('varying vec3 vSurfacePos;'),
    'fragment shader missing declarations'
  );
  assert.ok(
    shader.fragmentShader.includes('roughnessFactor = clamp('),
    'fragment shader missing roughness swing'
  );
  assert.ok(
    shader.fragmentShader.includes('normal = normalize('),
    'fragment shader missing normal tilt'
  );
  // The include anchors must survive so the stock chunks still run.
  assert.ok(shader.fragmentShader.includes('#include <roughnessmap_fragment>'));
  assert.ok(shader.fragmentShader.includes('#include <normal_fragment_begin>'));
  assert.ok(shader.vertexShader.includes('#include <begin_vertex>'));
});

test('injection survives against the real r187 standard shader', () => {
  // Synthetic anchor-only strings cannot detect a three upgrade renaming the
  // chunks; feed the actual ShaderLib source so a broken anchor fails here.
  const material = new THREE.MeshStandardMaterial({ name: 'Machined Steel' });
  applySurfaceDetail(material, RECIPES, true);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('vSurfacePos = position;'));
  assert.ok(shader.vertexShader.includes('vDetailRot = mat3(modelMatrix);'));
  assert.ok(shader.fragmentShader.includes('varying mat3 vDetailRot;'));
  assert.ok(shader.fragmentShader.includes('vDetailRot * toothGradient'));
  assert.ok(shader.fragmentShader.includes('roughnessFactor = clamp('));
});

test('the normal gradient carries the object rotation into view space', () => {
  const material = new THREE.MeshStandardMaterial({ name: 'Machined Steel' });
  applySurfaceDetail(material, RECIPES, true);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  material.onBeforeCompile(shader);
  // RUN spins parts, so viewMatrix alone would leave the micro-normal world-
  // fixed; the rotation varying (and instancing branch) must be present.
  assert.ok(shader.vertexShader.includes('#ifdef USE_INSTANCING'));
  assert.ok(shader.vertexShader.includes('mat3(instanceMatrix)'));
  assert.ok(!shader.fragmentShader.includes('(viewMatrix * vec4(toothGradient, 0.0))'));
});

test('malformed recipes pass through untouched instead of throwing', () => {
  const bad = {
    object: { grain: 1 },
    short: [22, 0.075, 0.022],
    nan: [22, NaN, 0.022, 70],
    long: [22, 0.075, 0.022, 70, 1],
  };
  for (const [label, recipe] of Object.entries(bad)) {
    const material = new THREE.MeshStandardMaterial({ name: 'Machined Steel' });
    const beforeCompile = material.onBeforeCompile;
    const result = applySurfaceDetail(material, { 'Machined Steel': recipe }, true);
    assert.equal(result, material, label);
    assert.equal(material.onBeforeCompile, beforeCompile, label);
  }
});

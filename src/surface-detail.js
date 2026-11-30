/* --------------------------------------------------------------------------
   Procedural surface detail
   --------------------------------------------------------------------------

   The web GLB ships without UVs. gltf-transform prunes the unreferenced
   TEXCOORD_0 and keeping it would cost +0.9 MB for a channel nothing reads,
   but the layout would be unusable for a single 2D map anyway: ExtrudeGeometry
   gives caps planar world coordinates and walls (arc length, depth), so one
   texture can never be coherent across both.

   The grain is therefore evaluated in the fragment shader from the object-space
   position. It is continuous across every primitive of a part and stays locked
   to the part while the slider translates it. RUN spins some parts (fans,
   rotors, wheels), so the object-space gradient is carried into view space
   through a per-object rotation varying (modelMatrix, plus instanceMatrix for
   instanced bolts) rather than viewMatrix alone; the roughness field already
   rides on vSurfacePos and needs no rotation. Instanced bolts sample the same
   field as their template, which is right - they are the same machined part.

   Two scales do the work: a low-frequency fbm that swings roughness across
   machining zones, and a high-frequency tooth that tilts the shading normal.
   uDetail = (grain frequency, roughness swing, normal tilt, tooth frequency).
   -------------------------------------------------------------------------- */

import * as THREE from 'three';

export const DETAIL_UNIFORM = 'uDetail';
export const DETAIL_PROGRAM_KEY = 'coaxial-surface-detail';

const DETAIL_DECLARATIONS = /* glsl */ `
varying vec3 vSurfacePos;
varying mat3 vDetailRot;
uniform vec4 ${DETAIL_UNIFORM};

float detailHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float detailNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n00 = mix(detailHash(i), detailHash(i + vec3(1.0, 0.0, 0.0)), f.x);
  float n10 = mix(detailHash(i + vec3(0.0, 1.0, 0.0)), detailHash(i + vec3(1.0, 1.0, 0.0)), f.x);
  float n01 = mix(detailHash(i + vec3(0.0, 0.0, 1.0)), detailHash(i + vec3(1.0, 0.0, 1.0)), f.x);
  float n11 = mix(detailHash(i + vec3(0.0, 1.0, 1.0)), detailHash(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(n00, n10, f.y), mix(n01, n11, f.y), f.z);
}

float detailFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int step = 0; step < 4; step++) {
    sum += amp * detailNoise(p);
    p *= 2.03;
    amp *= 0.5;
  }
  return sum;
}
`;

// The 4-octave fbm sums to 0.9375 at full scale, so its midpoint is ~0.47.
// Features are stretched along X, the axis every part is built around: on a
// barrel that reads as turning marks, on a face whose normal is X it collapses
// to fine isotropic grain.
const DETAIL_ROUGHNESS_GLSL = /* glsl */ `
vec3 detailCoord = vSurfacePos * ${DETAIL_UNIFORM}.x * vec3(0.34, 1.0, 1.0);
float detailField = detailFbm(detailCoord);
roughnessFactor = clamp(
  roughnessFactor + (detailField - 0.47) * ${DETAIL_UNIFORM}.y,
  0.035,
  1.0
);
`;

const DETAIL_NORMAL_GLSL = /* glsl */ `
float detailTooth = 0.32;
vec3 toothCoord = vSurfacePos * ${DETAIL_UNIFORM}.w * vec3(0.45, 1.0, 1.0);
float toothBase = detailNoise(toothCoord);
vec3 toothGradient = vec3(
  detailNoise(toothCoord + vec3(detailTooth, 0.0, 0.0)),
  detailNoise(toothCoord + vec3(0.0, detailTooth, 0.0)),
  detailNoise(toothCoord + vec3(0.0, 0.0, detailTooth))
) - toothBase;
normal = normalize(
  normal - (viewMatrix * vec4(vDetailRot * toothGradient, 0.0)).xyz * (${DETAIL_UNIFORM}.z / detailTooth)
);
// Edge-wear cue: grazing angles (part edges / rim) read slightly brighter and
// smoother, like polished wear on machined edges, without UVs or curvature.
float detailFresnel = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
roughnessFactor = clamp(roughnessFactor - detailFresnel * 0.12, 0.035, 1.0);
diffuseColor.rgb += detailFresnel * 0.05;
`;

// If a future three rename moves these chunks, .replace would silently no-op
// and the detail layer would vanish with every test still green. Gate on the
// real standard shader so an upgrade disables detail loudly (test asserts the
// anchors) instead of shipping an invisible no-op.
const STANDARD_SHADER = THREE.ShaderLib.standard;
const ANCHORS_PRESENT =
  STANDARD_SHADER.vertexShader.includes('#include <begin_vertex>') &&
  STANDARD_SHADER.fragmentShader.includes('#include <roughnessmap_fragment>') &&
  STANDARD_SHADER.fragmentShader.includes('#include <normal_fragment_begin>');

const isRecipe = (value) =>
  Array.isArray(value) && value.length === 4 && value.every((n) => Number.isFinite(n));

// Real CC0 PBR surface via triplanar mapping (no UVs needed). Core GLSL authored
// by GLM-5.3; integration/wiring here. uPbrMix=0 falls back to procedural-only.
const PBR_DECL = /* glsl */ `
uniform sampler2D uPbrDiff, uPbrRough, uPbrNor;
uniform float uPbrMix, uPbrScale;
vec3 triplanar( sampler2D t, vec3 p, vec3 n, float scale ) {
	vec3 w = abs( n );
	w = pow( w, vec3( 4.0 ) );
	w /= ( w.x + w.y + w.z );
	vec3 x = texture2D( t, p.yz * scale ).rgb;
	vec3 y = texture2D( t, p.xz * scale ).rgb;
	vec3 z = texture2D( t, p.xy * scale ).rgb;
	return w.x * x + w.y * y + w.z * z;
}
`;
const PBR_INJECT = /* glsl */ `
if ( uPbrMix > 0.0001 ) {
	mat3 objToView = mat3( viewMatrix ) * vDetailRot;
	vec3 objN = normalize( normal * objToView );
	float tRough = triplanar( uPbrRough, vSurfacePos, objN, uPbrScale ).r;
	roughnessFactor = mix( roughnessFactor, clamp( tRough, 0.045, 1.0 ), uPbrMix );
	vec3 tNor = triplanar( uPbrNor, vSurfacePos, objN, uPbrScale ) * 2.0 - 1.0;
	vec3 mapN = normalize( objToView * normalize( tNor ) );
	normal = normalize( mix( normal, mapN, uPbrMix ) );
	vec3 tDiff = triplanar( uPbrDiff, vSurfacePos, objN, uPbrScale );
	diffuseColor.rgb *= mix( vec3( 1.0 ), tDiff, uPbrMix * 0.35 );
}
`;

/**
 * Patch a named MeshStandardMaterial with object-space surface detail.
 * `recipes` maps material name -> [grain, swing, tilt, tooth]; `enabled` is
 * the `detail` enhancement layer flag, injected by the caller so this module
 * stays free of URL/DOM state. Materials without a recipe pass through
 * untouched. `pbr` optionally supplies {diff,rough,nor,mix,scale} CC0 textures
 * for a triplanar real-surface layer on top of the procedural detail.
 */
export function applySurfaceDetail(material, recipes, enabled, pbr = null) {
  if (!enabled || !ANCHORS_PRESENT) return material;
  const detail = material && material.name ? recipes[material.name] : null;
  if (!isRecipe(detail) || !material.isMeshStandardMaterial) return material;

  const value = new THREE.Vector4(...detail);
  material.onBeforeCompile = (shader) => {
    shader.uniforms[DETAIL_UNIFORM] = { value };
    if (pbr) {
      shader.uniforms.uPbrDiff = { value: pbr.diff };
      shader.uniforms.uPbrRough = { value: pbr.rough };
      shader.uniforms.uPbrNor = { value: pbr.nor };
      shader.uniforms.uPbrMix = { value: pbr.mix ?? 1 };
      shader.uniforms.uPbrScale = { value: pbr.scale ?? 0.15 };
    }

    shader.vertexShader = `varying vec3 vSurfacePos;\nvarying mat3 vDetailRot;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
	vSurfacePos = position;
	vDetailRot = mat3(modelMatrix);
	#ifdef USE_INSTANCING
		vDetailRot = vDetailRot * mat3(instanceMatrix);
	#endif`
    );

    shader.fragmentShader = `${DETAIL_DECLARATIONS}\n${pbr ? PBR_DECL : ''}\n${shader.fragmentShader}`
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\n${DETAIL_ROUGHNESS_GLSL}`
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>\n${DETAIL_NORMAL_GLSL}\n${pbr ? PBR_INJECT : ''}`
      );
  };
  material.customProgramCacheKey = () => DETAIL_PROGRAM_KEY + (pbr ? '-pbr' : '');
  return material;
}

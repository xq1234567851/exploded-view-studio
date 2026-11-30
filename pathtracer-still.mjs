// Photoreal hero still via three-gpu-pathtracer WebGLPathTracer (WebGL backend,
// works headless; WebGPU variant blocked by headless adapter availability).
// Core structure authored by GLM-5.3; backend switch + wiring by reviewer.
import * as THREE from 'three';
import { GLTFLoader } from './vendor/addons/loaders/GLTFLoader.js';
import { RGBELoader } from './vendor/addons/loaders/RGBELoader.js';
import { WebGLPathTracer } from 'pathtracer';

export async function init({ canvas, glbUrl, hdriUrl, onProgress = () => {} }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setSize(canvas.clientWidth || 1600, canvas.clientHeight || 900, false);
  const scene = new THREE.Scene();
  const aspect = (canvas.clientWidth || 1600) / (canvas.clientHeight || 900);
  const camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 500);
  camera.position.set(60, 25, 60);
  camera.lookAt(0, 5, 0);
  camera.updateMatrixWorld();

  const [gltf, hdr] = await Promise.all([
    new Promise((res, rej) => new GLTFLoader().load(glbUrl, res, undefined, rej)),
    new Promise((res, rej) => new RGBELoader().load(hdriUrl, res, undefined, rej)),
  ]);
  scene.add(gltf.scene);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = hdr;

  const pathtracer = new WebGLPathTracer(renderer);
  pathtracer.setScene(scene, camera);
  let n = 0;
  renderer.setAnimationLoop(() => {
    pathtracer.renderSample();
    n += 1;
    onProgress(n);
  });
  return { renderer, pathtracer, camera };
}

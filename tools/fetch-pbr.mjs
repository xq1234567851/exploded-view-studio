#!/usr/bin/env node
/**
 * Fetch CC0 PBR maps + studio HDRI from Poly Haven (public API, no key; a
 * descriptive User-Agent is required by their terms). Reproducible asset prep
 * for the triplanar real-surface layer. Assets are CC0 (commercial OK, no
 * attribution required); provenance recorded in vendor/pbr/PROVENANCE.md.
 *
 *   node tools/fetch-pbr.mjs [metalAssetId] [hdriAssetId]
 */

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = { 'User-Agent': 'exploded-view-studio/1.0' };
const metal = process.argv[2] || 'metal_plate';
const hdri = process.argv[3] || 'brown_photostudio_02';
const outDir = path.join(ROOT, 'vendor', 'pbr');
mkdirSync(outDir, { recursive: true });

const get = async (url) => (await fetch(url, { headers: UA })).json();
const dl = async (url, dest) => {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`download ${url} -> ${res.status}`);
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  return res.status;
};

const files = await get(`https://api.polyhaven.com/files/${metal}`);
const pick = (branch) => files?.[branch]?.['1k']?.jpg?.url;
const provenance = [`# PBR provenance (CC0, Poly Haven)`, `- metal: ${metal} (1k jpg diff/rough/nor_gl)`, `- hdri: ${hdri} (1k hdr)`, `- license: CC0 https://polyhaven.com/license`];
for (const [branch, name] of [['Diffuse', 'diff'], ['Rough', 'rough'], ['nor_gl', 'nor']]) {
  const url = pick(branch);
  if (!url) throw new Error(`no 1k jpg for ${metal}/${branch}`);
  const dest = path.join(outDir, `${metal}_${name}.jpg`);
  if (!existsSync(dest)) await dl(url, dest);
  provenance.push(`- ${metal}_${name}.jpg <- ${url}`);
}
const hfiles = await get(`https://api.polyhaven.com/files/${hdri}`);
const hurl = hfiles?.hdri?.['1k']?.hdr?.url;
if (!hurl) throw new Error(`no 1k hdr for ${hdri}`);
const hdest = path.join(outDir, 'studio.hdr');
if (!existsSync(hdest)) await dl(hurl, hdest);
provenance.push(`- studio.hdr <- ${hurl}`);
writeFileSync(path.join(outDir, 'PROVENANCE.md'), provenance.join('\n') + '\n');
console.log(`fetch-pbr: ${metal} + ${hdri} -> vendor/pbr/ (CC0)`);
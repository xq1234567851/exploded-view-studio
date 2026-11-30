/* --------------------------------------------------------------------------
   Coaxial drive assembly specification

   Everything that says "which machine is on screen" lives in one object, so a
   second model is a second config rather than a second viewer. createViewer()
   merges a partial `assembly` over COAXIAL_ASSEMBLY; ui.js passes a partial
   assembly object when the page declares a `data-assembly` attribute. `parts`
   and `explodeVectors` are optional: when they are absent the viewer discovers the
   part groups itself and explodes them radially, which is what makes an
   unlabelled GLB usable without authoring anything.
   -------------------------------------------------------------------------- */

// Source of truth for the nine components. This is the default assembly's
// part table; the viewer derives labels for any part missing from it.
const COAXIAL_PARTS = {
  Part_EndCapA: { index: 1, label: 'END CAP A', cn: '左端盖', meta: '6× M8 BOLTS' },
  Part_BearingA: { index: 2, label: 'BEARING A', cn: '轴承 A', meta: '10× BALL' },
  Part_GearA: { index: 3, label: 'GEAR A', cn: '主齿轮', meta: '26 TEETH' },
  Part_Spacer: { index: 4, label: 'SPACER', cn: '隔套', meta: 'COPPER ALLOY' },
  Part_GearB: { index: 5, label: 'GEAR B', cn: '副齿轮', meta: '18 TEETH' },
  Part_BearingB: { index: 6, label: 'BEARING B', cn: '轴承 B', meta: '10× BALL' },
  Part_EndCapB: { index: 7, label: 'END CAP B', cn: '右端盖', meta: '6× M8 BOLTS' },
  Part_BrakeDisc: { index: 8, label: 'ROTOR', cn: '制动盘', meta: '30 VANES' },
  Part_Shaft: { index: 9, label: 'SHAFT', cn: '主轴', meta: 'Ø 3.2' },
};

/* --------------------------------------------------------------------------
   Authored explode directions
   --------------------------------------------------------------------------

   The assembly is authored along +X: end cap A sits at x = -3, the shaft runs
   through the middle and the rotor sits at the +X end. These are *translation*
   vectors in assembly space, not unit directions: their length is the distance
   the part travels when the slider reaches 100%.

   The vectors fan away from the shaft (mostly ±X, with small Y/Z offsets) so
   the exploded silhouette reads as a single mechanical axis rather than a pile
   of parts. The shaft stays on its base pose and acts as the visual spine.
   -------------------------------------------------------------------------- */

const COAXIAL_EXPLODE_VECTORS = {
  Part_EndCapA: [-1.62, 0.28, 0.06],
  Part_BearingA: [-1.08, 0.47, -0.22],
  Part_GearA: [-1.30, -0.20, 0.38],
  Part_Spacer: [-0.58, -0.48, -0.36],
  Part_GearB: [0.98, 0.33, 0.31],
  Part_BearingB: [1.12, -0.39, -0.26],
  Part_EndCapB: [1.55, 0.27, 0.05],
  Part_BrakeDisc: [2.10, -0.14, 0.03],
  Part_Shaft: [0, 0, 0],
};

/* --------------------------------------------------------------------------
   Drive kinematics
   --------------------------------------------------------------------------

   The train is coaxial: shaft, both gears, spacer and rotor turn together about
   +X while the bearing outer races and end caps stay put. `parts` maps a node to
   a multiplier of `speed` (rad/s); omitted nodes are stationary. Spin winds down
   with (1 - explode) so the exploded plate reads static and the assembled drive
   runs. Assemblies without a `kinematics` block (no moving parts) never spin.
   -------------------------------------------------------------------------- */

const COAXIAL_KINEMATICS = {
  axis: [1, 0, 0],
  speed: 2.4,
  parts: {
    Part_Shaft: 1,
    Part_GearA: 1,
    Part_GearB: 1,
    Part_Spacer: 1,
    Part_BrakeDisc: 1,
  },
};

/* --------------------------------------------------------------------------
   Per-material surface recipe
   --------------------------------------------------------------------------

   Frequencies are in assembly units (the drive spans ~6.5 along X, parts are
   0.5-1.7 in radius), so a grain cell of 1/22 is a machining zone a few tens of
   pixels wide at hero distance and a tooth cell of 1/70 stays above the pixel
   footprint, where SMAA can still resolve it. Swings are in roughness units and
   deliberately small: the point is to break a single mirror highlight into many
   short ones, not to add a second layer of visible pattern.
   -------------------------------------------------------------------------- */

const SURFACE_RECIPES = {
  'Machined Steel': [22, 0.075, 0.022, 70],
  'Dark Steel': [24, 0.07, 0.02, 66],
  Chrome: [16, 0.03, 0.01, 52],
  'Copper Alloy': [26, 0.06, 0.018, 78],
  Graphite: [20, 0.07, 0.02, 60],
  'Graphite Satin': [18, 0.06, 0.016, 48],
  'Anodized Orange': [22, 0.055, 0.016, 64],
  'Black Oxide': [26, 0.06, 0.018, 72],
  Rubber: [14, 0.05, 0.025, 40],
};

export const COAXIAL_ASSEMBLY = {
  // Node to look for inside the GLB scene.
  rootName: 'CoaxialDriveAssembly',
  // Tried in order; the first one that loads wins.
  modelUrls: ['./assets/model.web.glb', './assets/model.glb'],
  // Node names that count as parts when auto-discovering.
  partPrefix: 'Part_',
  parts: COAXIAL_PARTS,
  explodeVectors: COAXIAL_EXPLODE_VECTORS,
  // Optional: fold hundreds of fine-grained nodes into readable clusters.
  groupParts: null,
  // 'authored' travels each part by its explodeVectors entry; 'radial' pushes
  // every part away from the assembly centroid along its own offset, scaled by
  // explodeSpread. Anything unrecognised falls back to radial.
  explodeMode: 'authored',
  explodeSpread: 0.62,
  heroDirection: [0.9, 0.5, 1.18],
  accent: 0xe25a20,
  surfaceRecipes: SURFACE_RECIPES,
  sectionExempt: ['Part_Shaft'],
  kinematics: COAXIAL_KINEMATICS,
};

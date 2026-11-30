/* --------------------------------------------------------------------------
   Two-spool high-bypass turbofan specification (teaching model)

   The machine that moved the series from the backyard to the wing: a
   high-bypass turbofan opened along its axis. The cold bypass stream makes
   most of the thrust; the core runs intake -> compression -> combustion ->
   exhaust. Two counter-rotating spools: N1 (fan / booster / LPT / LP shaft)
   and N2 (HPC / HPT). Every cluster a maintenance crew would recognise is
   its own part, from the fan blades to the FADEC.

   The model is authored by tools/build-turbofan.mjs and loads from
   turbofan.html or ?assembly=turbofan.
   -------------------------------------------------------------------------- */

const TURBOFAN_PARTS = {
  Part_Spinner: { index: 1, label: 'SPINNER', cn: '整流锥', meta: 'ANTI-ICE SPIRAL' },
  Part_Fan: { index: 2, label: 'FAN', cn: '风扇', meta: '22 WIDE-CHORD BLADES' },
  Part_IntakeLip: { index: 3, label: 'INTAKE LIP', cn: '进气唇口', meta: 'BELLMOUTH · ANTI-ICE' },
  Part_FanCase: { index: 4, label: 'FAN CASE', cn: '风扇机匣', meta: 'CONTAINMENT RING' },
  Part_OGV: { index: 5, label: 'OUTLET GUIDE VANES', cn: '出口导叶', meta: '28 VANES · DE-SWIRL' },
  Part_FrontBearing: { index: 6, label: 'FRONT BEARING', cn: '前轴承', meta: '#1 · BALL' },
  Part_Booster: { index: 7, label: 'BOOSTER', cn: '增压级', meta: '3 STAGES · N1' },
  Part_HPC: { index: 8, label: 'HPC', cn: '高压压气机', meta: '6 STAGES · N2' },
  Part_HPCStator: { index: 9, label: 'HPC STATOR', cn: '压气机静叶', meta: '7 ROWS · IGV + EGV' },
  Part_CoreCase: { index: 10, label: 'CORE CASE', cn: '核心机匣', meta: 'LPT STATORS INSIDE' },
  Part_Combustor: { index: 11, label: 'COMBUSTOR', cn: '燃烧室', meta: 'ANNULAR LINER' },
  Part_FuelNozzles: { index: 12, label: 'FUEL NOZZLES', cn: '燃油喷嘴', meta: '12 · MANIFOLD' },
  Part_HPTNGV: { index: 13, label: 'HPT NGV', cn: '涡轮导向器', meta: '24 VANES · HOTTEST' },
  Part_HPT: { index: 14, label: 'HPT', cn: '高压涡轮', meta: '1 STAGE · N2' },
  Part_LPT: { index: 15, label: 'LPT', cn: '低压涡轮', meta: '3 STAGES · N1' },
  Part_LPShaft: { index: 16, label: 'LP SHAFT', cn: '低压轴', meta: 'THROUGH THE HP BORE' },
  Part_TurbineFrame: { index: 17, label: 'TURBINE FRAME', cn: '涡轮后机架', meta: '6 STRUTS · REAR BEARING' },
  Part_TailCone: { index: 18, label: 'TAIL CONE', cn: '尾锥', meta: 'EXHAUST PLUG' },
  Part_CoreNozzle: { index: 19, label: 'CORE NOZZLE', cn: '核心喷管', meta: 'HOT STREAM' },
  Part_FanCowl: { index: 20, label: 'FAN COWL', cn: '外涵机匣', meta: 'BYPASS DUCT WALL' },
  Part_BypassNozzle: { index: 21, label: 'BYPASS NOZZLE', cn: '外涵喷管', meta: 'COLD STREAM · MOST THRUST' },
  Part_AGB: { index: 22, label: 'ACCESSORY GEARBOX', cn: '附件齿轮箱', meta: 'FUEL · OIL · HYD' },
  Part_FADEC: { index: 23, label: 'FADEC', cn: '控制器', meta: 'FULL-AUTHORITY DIGITAL' },
  Part_Mounts: { index: 24, label: 'ENGINE MOUNTS', cn: '安装节', meta: 'FRONT + REAR' },
};

/* Exploded travel in assembly units. Rotors slide apart along the axis in
   station order, casings lift +Y off the train, the LP shaft drops out
   front-down, accessories leave sideways. The axis itself stays the spine. */
const TURBOFAN_EXPLODE_VECTORS = {
  Part_Spinner: [13, 0, 0],
  Part_Fan: [9.5, 0, 0],
  Part_IntakeLip: [17, 0, 0],
  Part_FanCase: [6, 7.5, 0],
  Part_OGV: [4, 0, 0],
  Part_FrontBearing: [5.5, -3.5, 0],
  Part_Booster: [2.5, 0, 0],
  Part_HPC: [0.5, 0, 0],
  Part_HPCStator: [0, 5.5, 0],
  Part_CoreCase: [0, 10, 0],
  Part_Combustor: [-3.5, 0, 0],
  Part_FuelNozzles: [-1.5, 6.5, 0],
  Part_HPTNGV: [-4.5, 0, 0],
  Part_HPT: [-6, 0, 0],
  Part_LPT: [-8.5, 0, 0],
  Part_LPShaft: [13, -6.5, 0],
  Part_TurbineFrame: [-11, 0, 0],
  Part_TailCone: [-14, 0, 0],
  Part_CoreNozzle: [-12, -4, 0],
  Part_FanCowl: [2, 13, 0],
  Part_BypassNozzle: [-9, 8, 0],
  Part_AGB: [0, -8, 0],
  Part_FADEC: [0, 2, 8],
  Part_Mounts: [0, 7, 0],
};

// Two counter-rotating spools. N1 (1x): spinner, fan, booster, LPT, LP shaft.
// N2 (-2.4x): HPC and HPT. The spin winds down as the explode slider opens.
const TURBOFAN_KINEMATICS = {
  axis: [1, 0, 0],
  speed: 5,
  parts: {
    Part_Spinner: 1,
    Part_Fan: 1,
    Part_Booster: 1,
    Part_LPT: 1,
    Part_LPShaft: 1,
    Part_HPC: -2.4,
    Part_HPT: -2.4,
  },
};

// [grain, swing, tilt, tooth] per material.
const TURBOFAN_SURFACE_RECIPES = {
  'Titanium Fan': [28, 0.03, 0.01, 100],
  'Spinner Gloss': [20, 0.02, 0.006, 70],
  'Spiral White': [16, 0.02, 0.006, 50],
  'Nacelle Pearl': [18, 0.025, 0.008, 60],
  'Case Titanium': [24, 0.04, 0.012, 80],
  'Core Case Steel': [22, 0.045, 0.014, 72],
  'Compressor Steel': [30, 0.03, 0.01, 104],
  'Guide Vane Steel': [28, 0.03, 0.01, 96],
  'Nickel Hot': [20, 0.05, 0.016, 64],
  'Liner Alloy': [18, 0.055, 0.018, 56],
  'Shaft Steel': [32, 0.025, 0.008, 112],
  'Cast Accessory': [16, 0.055, 0.02, 52],
  'FADEC Black': [22, 0.03, 0.01, 78],
  'Accent Orange': [22, 0.03, 0.01, 70],
  'Rubber Seal': [14, 0.02, 0.01, 40],
};

export const TURBOFAN_ASSEMBLY = {
  rootName: 'TurbofanAssembly',
  modelUrls: ['./assets/turbofan.web.glb', './assets/turbofan.glb'],
  partPrefix: 'Part_',
  parts: TURBOFAN_PARTS,
  explodeVectors: TURBOFAN_EXPLODE_VECTORS,
  groupParts: null,
  explodeMode: 'authored',
  explodeSpread: 0.62,
  heroDirection: [0.9, 0.5, 1.18],
  accent: 0xe25a20,
  lightScale: 1.1,
  focusScale: 1.6,
  mobileHeroScale: 0.5,
  surfaceRecipes: TURBOFAN_SURFACE_RECIPES,
  // Keep both spools whole while casings/combustor open: the intact blade rows
  // read against the cut casing (HOOPS local cut visibility).
  sectionExempt: ['Part_Spinner', 'Part_Fan', 'Part_Booster', 'Part_HPC', 'Part_HPT', 'Part_LPT', 'Part_LPShaft'],
  kinematics: TURBOFAN_KINEMATICS,
  // Three streams while RUN is on: the cold bypass makes most of the thrust;
  // the core runs cold (blue-white) to the combustor, then hot (orange) out
  // the core nozzle. Solid hides the internal stretch; SECTION/GHOST shows it.
  flows: [
    {
      name: 'bypass',
      path: [
        [31.5, 9.0, 0],
        [27, 9.6, 0],
        [22, 10.0, 0],
        [15, 9.9, 0],
        [8, 9.6, 0],
        [0, 9.2, 0],
        [-8, 8.8, 0],
        [-15, 8.3, 0],
        [-20, 7.9, 0],
        [-24.5, 7.5, 0],
      ],
      window: [0, 1],
      count: 56,
      speed: 0.22,
      size: 2.6,
      opacity: 1,
      color: 0x9fdcff,
    },
    {
      name: 'core-cold',
      path: [
        [31.5, 3.0, 0],
        [26, 3.6, 0],
        [21, 4.0, 0],
        [16.8, 4.6, 0],
        [13, 4.4, 0],
        [9, 4.2, 0],
        [5, 4.0, 0],
        [2.8, 4.2, 0],
        [0.5, 4.3, 0],
      ],
      window: [0, 1],
      count: 50,
      speed: 0.16,
      size: 2.4,
      opacity: 1,
      color: 0xcfe9ff,
    },
    {
      name: 'core-hot',
      path: [
        [-1.5, 4.3, 0],
        [-4.3, 3.8, 0],
        [-5.6, 3.6, 0],
        [-7.6, 3.8, 0],
        [-9.8, 4.0, 0],
        [-12, 4.2, 0],
        [-14.5, 3.6, 0],
        [-17, 2.8, 0],
        [-20, 2.0, 0],
        [-23.5, 1.4, 0],
      ],
      window: [0, 1],
      count: 52,
      speed: 0.28,
      size: 2.7,
      opacity: 1,
      color: 0xff8a2c,
    },
  ],
  flowCycle: 10,
};
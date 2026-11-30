/* --------------------------------------------------------------------------
   Household self-priming pump specification

   The most common repairable domestic pump in China: a single-phase
   370-750 W self-priming centrifugal pump with the motor at the back, the
   wet end at the front, a pressure switch on the outlet and a small pressure
   tank on top. This config is the exploded-study version: every wear part a
   repair person would touch is its own cluster, from the mechanical seal and
   impeller to the check valve and pressure switch.

   The model is authored by tools/build-water-pump.mjs and loads from
   water-pump.html or ?assembly=water-pump.
   -------------------------------------------------------------------------- */

const WATER_PUMP_PARTS = {
  Part_Base: { index: 1, label: 'BASE', cn: '底座', meta: '4× RUBBER FEET' },
  Part_FanCover: { index: 2, label: 'FAN COVER', cn: '风罩', meta: 'COOLING INTAKE' },
  Part_Fan: { index: 3, label: 'COOLING FAN', cn: '风扇', meta: 'CLEAN THE DUST' },
  Part_MotorRearCap: { index: 4, label: 'REAR END CAP', cn: '后轴承座', meta: 'REAR BEARING' },
  Part_MotorHousing: { index: 5, label: 'MOTOR HOUSING', cn: '电机外壳', meta: '12 COOLING FINS' },
  Part_Stator: { index: 6, label: 'STATOR', cn: '定子', meta: 'WINDING · BURNOUT' },
  Part_Rotor: { index: 7, label: 'ROTOR + SHAFT', cn: '转子 / 轴', meta: 'BEARING SEAT · BEND' },
  Part_MotorFrontCap: { index: 8, label: 'FRONT END CAP', cn: '前轴承座', meta: 'SEAL SEAT · BEARING' },
  Part_Bearing: { index: 9, label: 'FRONT BEARING', cn: '前轴承', meta: '6202 · NOISE' },
  Part_TerminalBox: { index: 10, label: 'TERMINAL BOX', cn: '接线盒', meta: 'WIRING · CAPACITOR' },
  Part_Capacitor: { index: 11, label: 'CAPACITOR', cn: '电容', meta: 'NO START · HUMMING' },
  Part_PressureTank: { index: 12, label: 'PRESSURE TANK', cn: '压力罐', meta: 'DIAPHRAGM · SHORT CYCLE' },
  Part_MechanicalSeal: { index: 13, label: 'MECHANICAL SEAL', cn: '机械密封', meta: 'LEAK · AIR INGRESS' },
  Part_Impeller: { index: 14, label: 'IMPELLER', cn: '叶轮', meta: 'WEAR · BLOCKAGE' },
  Part_Volute: { index: 15, label: 'VOLUTE', cn: '蜗壳', meta: 'SELF-PRIMING CHAMBER' },
  Part_Oring: { index: 16, label: 'O-RING', cn: '密封圈', meta: 'LEAK · NO SUCTION' },
  Part_PumpCover: { index: 17, label: 'PUMP COVER', cn: '泵盖 / 进水口', meta: 'PRIME HERE · INLET' },
  Part_CheckValve: { index: 18, label: 'CHECK VALVE', cn: '单向阀', meta: 'STUCK · NO HOLD' },
  Part_InletUnion: { index: 19, label: 'INLET UNION', cn: '进水活接', meta: 'AIR LEAK · TIGHTEN' },
  Part_Outlet: { index: 20, label: 'OUTLET', cn: '出水口', meta: 'PRESSURE GAUGE' },
  Part_PressureSwitch: { index: 21, label: 'PRESSURE SWITCH', cn: '压力开关', meta: 'DIAPHRAGM · SHORT CYCLE' },
  Part_PressureSwitchLid: { index: 22, label: 'SWITCH LID', cn: '开关上盖', meta: 'ADJUST · LOCK NUT' },
  Part_Bolts: { index: 23, label: 'THROUGH BOLTS', cn: '穿心螺栓', meta: '4× M6 · TORQUE' },
};

/* Exploded travel in assembly units. The motor internals lift and fan out in
   Z, the wet end pulls forward along +X, so the pump reads as one horizontal
   machine opened along its real service order. The base stays as the spine. */
const WATER_PUMP_EXPLODE_VECTORS = {
  Part_Base: [0, 0, 0],
  Part_FanCover: [-5.2, 1.2, 0],
  Part_Fan: [-3.6, 2.0, 0],
  Part_MotorRearCap: [-2.2, 3.0, 0],
  Part_MotorHousing: [-1.0, 4.6, -4.2],
  Part_Stator: [0, 7.0, 0],
  Part_Rotor: [1.0, 9.2, 4.2],
  Part_MotorFrontCap: [2.2, 3.6, -2.8],
  Part_Bearing: [3.2, 5.8, -4.8],
  Part_TerminalBox: [-2.6, 5.6, -6.8],
  Part_Capacitor: [-4.2, 7.6, 6.6],
  Part_PressureTank: [-2.2, 6.6, 6.2],
  Part_MechanicalSeal: [4.0, 7.6, -1.6],
  Part_Impeller: [5.2, 10.2, 3.0],
  Part_Volute: [6.2, 1.6, 0],
  Part_Oring: [7.4, 4.6, 0.5],
  Part_PumpCover: [8.8, 0.8, 0],
  Part_CheckValve: [10.0, 4.8, 2.0],
  Part_InletUnion: [11.2, 0.2, 0],
  Part_Outlet: [4.8, 8.4, -2.4],
  Part_PressureSwitch: [7.4, 11.0, -4.8],
  Part_PressureSwitchLid: [7.4, 15.0, -6.0],
  Part_Bolts: [-1.6, 4.0, -7.6],
};

// Motor shaft, cooling fan and impeller turn together while the pump is
// assembled; the spin winds down as the explode slider opens the machine.
const WATER_PUMP_KINEMATICS = {
  axis: [1, 0, 0],
  speed: 6,
  parts: {
    Part_Fan: 1,
    Part_Rotor: 1,
    Part_Impeller: 1,
  },
};

// [grain, swing, tilt, tooth] per material.
const WATER_PUMP_SURFACE_RECIPES = {
  'Pump Green': [22, 0.045, 0.014, 72],
  'Pump Dark Green': [24, 0.045, 0.014, 64],
  'Motor Black': [20, 0.035, 0.012, 84],
  'Machined Steel': [30, 0.03, 0.01, 104],
  'Cast Iron': [18, 0.055, 0.02, 60],
  'Brass Impeller': [26, 0.04, 0.012, 92],
  'Copper Winding': [30, 0.03, 0.008, 112],
  'Rubber Seal': [14, 0.02, 0.01, 40],
  'Ceramic Seal': [36, 0.02, 0.006, 120],
  'Plastic Black': [24, 0.03, 0.01, 80],
  'Label Cream': [12, 0.02, 0.006, 40],
  'Red Accent': [22, 0.03, 0.01, 70],
  Chrome: [30, 0.02, 0.008, 120],
};

export const WATER_PUMP_ASSEMBLY = {
  rootName: 'WaterPumpAssembly',
  modelUrls: ['./assets/water-pump.web.glb', './assets/water-pump.glb'],
  partPrefix: 'Part_',
  parts: WATER_PUMP_PARTS,
  explodeVectors: WATER_PUMP_EXPLODE_VECTORS,
  groupParts: null,
  explodeMode: 'authored',
  explodeSpread: 0.62,
  heroDirection: [0.85, 0.55, 1.15],
  accent: 0xf07a2a,
  lightScale: 1.25,
  focusScale: 1.65,
  mobileHeroScale: 0.8,
  surfaceRecipes: WATER_PUMP_SURFACE_RECIPES,
  sectionExempt: ['Part_Fan', 'Part_Rotor', 'Part_Impeller'],
  kinematics: WATER_PUMP_KINEMATICS,
  // Self-priming cycle overlay. First half: air (white) enters, mixes and is
  // pushed out while water recirculates from the volute back to the eye.
  // Second half: the pump is primed, so blue water runs inlet -> eye -> outlet.
  flows: [
    {
      name: 'air',
      path: [
        [24.5, 15.5, 0],
        [21.0, 15.5, 0],
        [18.5, 15.5, 0],
        [14.4, 15.5, 0],
        [11.0, 15.5, 0],
        [13.4, 17.0, 0],
        [10.5, 20.0, 0],
        [10.5, 24.5, 0],
        [10.5, 29.0, 0],
        [10.5, 36.0, 0],
      ],
      window: [0, 0.5],
      count: 100,
      speed: 0.3,
      size: 1.3,
      opacity: 1,
      color: 0xffffff,
    },
    {
      name: 'recirculation',
      path: [
        [10.5, 24.5, 0],
        [12.6, 21.0, 0],
        [12.0, 17.5, 0],
        [11.0, 15.5, 0],
      ],
      window: [0.05, 0.5],
      count: 60,
      speed: 0.32,
      size: 1.0,
      opacity: 1,
      color: 0x66e0ff,
    },
    {
      name: 'water',
      path: [
        [24.5, 15.5, 0],
        [21.0, 15.5, 0],
        [18.5, 15.5, 0],
        [14.4, 15.5, 0],
        [11.0, 15.5, 0],
        [13.4, 17.0, 0],
        [10.5, 20.0, 0],
        [10.5, 24.5, 0],
        [10.5, 29.0, 0],
        [10.5, 36.0, 0],
      ],
      window: [0.5, 1],
      count: 120,
      speed: 0.22,
      size: 1.15,
      opacity: 1,
      color: 0x7fe4ff,
    },
  ],
  flowCycle: 12,
};

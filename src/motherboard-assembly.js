/* --------------------------------------------------------------------------
   Motherboard assembly specification

   A stylised consumer ATX board, built procedurally by
   tools/build-motherboard.mjs as one flat PCB spine with 19 component
   clusters that lift along +Y in authored layers: cooler highest, silicon in
   the middle band, slots and connectors low, the IO shield sliding out the
   back. The three fan blade clusters spin about +Y while the board is
   assembled and wind down as the plate explodes (shared kinematics machinery,
   see src/kinematics.js). Load it from motherboard.html or
   ?assembly=motherboard.
   -------------------------------------------------------------------------- */

// Label table keyed by the Part_* node names. `index` orders the component
// rail top-to-bottom; `cn` and `meta` ride along into the label callouts.
const MOTHERBOARD_PARTS = {
  Part_PCB: { index: 1, label: 'PCB', cn: '主板基板', meta: 'ATX · 8 LAYER' },
  Part_Cpu: { index: 2, label: 'CPU', cn: '处理器', meta: '8C / 16T' },
  Part_CpuHeatsink: { index: 3, label: 'TOWER COOLER', cn: '塔式散热器', meta: '4× HEATPIPE' },
  Part_CpuFan: { index: 4, label: 'COOLER FAN', cn: '散热风扇', meta: 'PWM · 120 MM' },
  Part_Vrm: { index: 5, label: 'VRM', cn: '供电模块', meta: '6+2 PHASE' },
  Part_Power8: { index: 6, label: 'EPS 12V', cn: 'CPU 供电', meta: '8 PIN' },
  Part_RamSlots: { index: 7, label: 'DIMM SLOTS', cn: '内存插槽', meta: '4× DDR5' },
  Part_RamA: { index: 8, label: 'DIMM A', cn: '内存条 A', meta: '16 GB' },
  Part_RamB: { index: 9, label: 'DIMM B', cn: '内存条 B', meta: '16 GB' },
  Part_GpuSlot: { index: 10, label: 'PCIE X16', cn: '显卡插槽', meta: 'PCIE 5.0' },
  Part_Gpu: { index: 11, label: 'GPU', cn: '显卡', meta: 'DUAL FAN' },
  Part_GpuFanA: { index: 12, label: 'GPU FAN A', cn: '显卡风扇 A', meta: '0 DB MODE' },
  Part_GpuFanB: { index: 13, label: 'GPU FAN B', cn: '显卡风扇 B', meta: '0 DB MODE' },
  Part_M2Slot: { index: 14, label: 'M.2 SLOT', cn: 'M.2 插槽', meta: 'PCIE 4.0 ×4' },
  Part_M2Ssd: { index: 15, label: 'M.2 SSD', cn: '固态硬盘', meta: '1 TB NVME' },
  Part_Chipset: { index: 16, label: 'CHIPSET', cn: '芯片组', meta: 'PCH' },
  Part_Sata: { index: 17, label: 'SATA', cn: '硬盘接口', meta: '4× SATA 6GB' },
  Part_Power24: { index: 18, label: 'ATX 24PIN', cn: '主板供电', meta: '24 PIN' },
  Part_IoShield: { index: 19, label: 'IO SHIELD', cn: '后窗挡板', meta: 'USB · LAN · AUDIO' },
  Part_Battery: { index: 20, label: 'CMOS CELL', cn: '纽扣电池', meta: 'CR2032' },
};

/* Layered lift-off travel vectors, in assembly units. The board lies flat on
   XZ and the parts rise along +Y: the tower clears 2.9 units, silicon rides
   the middle band, sockets and connectors hover just above the board, and the
   IO shield slides out the back (-z). Lateral offsets fan the clusters apart
   so nothing lands on its neighbour. */
const MOTHERBOARD_EXPLODE_VECTORS = {
  Part_PCB: [0, 0, 0],
  Part_Cpu: [0.1, 0.9, -0.1],
  Part_CpuHeatsink: [0, 1.85, 0],
  Part_CpuFan: [0.15, 3.3, 0.35],
  Part_Vrm: [-0.75, 1.25, -0.35],
  Part_Power8: [-0.8, 1.15, -0.7],
  Part_RamSlots: [0.3, 0.5, -0.15],
  Part_RamA: [0.95, 1.25, -0.25],
  Part_RamB: [1.55, 1.6, 0.2],
  Part_GpuSlot: [-0.15, 0.42, 0.35],
  Part_Gpu: [-0.35, 1.5, 0.55],
  Part_GpuFanA: [-0.15, 2.2, 0.25],
  Part_GpuFanB: [-0.3, 2.5, 0.85],
  Part_M2Slot: [0.12, 0.4, 0.05],
  Part_M2Ssd: [0.35, 0.95, 0.3],
  Part_Chipset: [0.7, 1.05, 0.7],
  Part_Sata: [0.85, 0.6, 0.95],
  Part_Power24: [0.6, 0.8, -0.55],
  Part_IoShield: [-0.25, 0.65, -1.35],
  Part_Battery: [-1.0, 0.85, 0.95],
};

// The GPU pair spins about +Y while assembled and counter-rotates. The tower
// cooler's fan is mounted on the front of the heatsink, so its disc normal is
// +Z - partAxes overrides the shared axis for that one cluster. Wind-down with
// (1 - explode) is the shared viewer rule.
const MOTHERBOARD_KINEMATICS = {
  axis: [0, 1, 0],
  speed: 7,
  parts: {
    Part_CpuFan: 1,
    Part_GpuFanA: -1,
    Part_GpuFanB: 1,
  },
  partAxes: {
    Part_CpuFan: [0, 0, 1],
  },
};

// [grain, swing, tilt, tooth] per material, same recipe shape as the other
// assemblies. The PCB gets a faint copper-zone breakup; fins and shrouds get
// brushed-metal grain; blades stay dark and quiet.
const MOTHERBOARD_SURFACE_RECIPES = {
  'PCB Matte': [26, 0.05, 0.012, 80],
  'PCB Silk': [30, 0.03, 0.008, 90],
  'Gold Contact': [34, 0.04, 0.01, 110],
  'Aluminum Fin': [22, 0.06, 0.016, 72],
  'Nickel Shroud': [20, 0.055, 0.014, 66],
  'Dark Shroud': [24, 0.05, 0.012, 76],
  'Fan Blade': [28, 0.045, 0.014, 84],
  'Connector Black': [30, 0.04, 0.01, 96],
  'Cap Silver': [18, 0.045, 0.012, 60],
  'Inductor Grey': [26, 0.05, 0.012, 80],
};

export const MOTHERBOARD_ASSEMBLY = {
  rootName: 'MotherboardAssembly',
  modelUrls: ['./assets/motherboard.web.glb', './assets/motherboard.glb'],
  partPrefix: 'Part_',
  parts: MOTHERBOARD_PARTS,
  explodeVectors: MOTHERBOARD_EXPLODE_VECTORS,
  groupParts: null,
  explodeMode: 'authored',
  explodeSpread: 0.62,
  heroDirection: [0.5, 0.95, 1.05],
  accent: 0xd97a2b,
  surfaceRecipes: MOTHERBOARD_SURFACE_RECIPES,
  sectionExempt: ['Part_CpuFan', 'Part_GpuFanA', 'Part_GpuFanB'],
  kinematics: MOTHERBOARD_KINEMATICS,
};

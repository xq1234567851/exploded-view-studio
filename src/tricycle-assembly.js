/* --------------------------------------------------------------------------
   Household cargo electric tricycle specification (teaching model)

   The workhorse of rural China: battery -> controller -> differential motor
   -> differential rear axle -> two rear wheels. Every cluster a repair
   person would touch is its own part, from the controller and the battery
   to the drum brakes and the leaf springs. The differential is a cluster of
   its own so the "turning lets the wheels disagree" mechanism can be framed.

   The model is authored by tools/build-tricycle.mjs and loads from
   tricycle.html or ?assembly=tricycle.
   -------------------------------------------------------------------------- */

const TRICYCLE_PARTS = {
  Part_Battery: { index: 1, label: 'BATTERY PACK', cn: '电池组', meta: '60V LEAD-ACID · SULFATION' },
  Part_Controller: { index: 2, label: 'CONTROLLER', cn: '控制器', meta: 'MOSFET · BURNOUT' },
  Part_Harness: { index: 3, label: 'WIRING HARNESS', cn: '整车线束', meta: 'PLUGS · OXIDATION' },
  Part_Throttle: { index: 4, label: 'THROTTLE GRIP', cn: '调速转把', meta: 'HALL · 5V SIGNAL' },
  Part_ParkingBrake: { index: 5, label: 'PARKING BRAKE', cn: '手刹', meta: 'CABLE · RATCHET' },
  Part_CargoBed: { index: 6, label: 'CARGO BED', cn: '货厢', meta: '500 KG CLASS' },
  Part_Seat: { index: 7, label: 'SEAT', cn: '座垫', meta: 'VINYL · RAIL' },
  Part_LeafSprings: { index: 8, label: 'LEAF SPRINGS', cn: '钢板弹簧', meta: '3 LEAVES · SAG' },
  Part_RearBrakes: { index: 9, label: 'REAR DRUM BRAKES', cn: '后鼓刹', meta: 'SHOES · CUT-OFF SWITCH' },
  Part_RearWheelL: { index: 10, label: 'REAR WHEEL L', cn: '左后轮', meta: 'DRIVEN · DRUM' },
  Part_RearWheelR: { index: 11, label: 'REAR WHEEL R', cn: '右后轮', meta: 'DRIVEN · DRUM' },
  Part_Motor: { index: 12, label: 'DIFFERENTIAL MOTOR', cn: '差速电机', meta: '1000W BRUSHLESS' },
  Part_Differential: { index: 13, label: 'DIFFERENTIAL', cn: '差速器', meta: 'CROSS SHAFT · 2 PLANETS' },
  Part_RearAxle: { index: 14, label: 'REAR AXLE', cn: '后桥壳', meta: 'GEAR OIL · SEALS' },
  Part_Frame: { index: 15, label: 'FRAME', cn: '车架', meta: 'RECTANGLE TUBE' },
  Part_FrontBrake: { index: 16, label: 'FRONT DRUM BRAKE', cn: '前鼓刹', meta: 'CABLE · SHOES' },
  Part_FrontWheel: { index: 17, label: 'FRONT WHEEL', cn: '前轮', meta: 'STEERS · FREE' },
  Part_FrontFork: { index: 18, label: 'FRONT FORK', cn: '前叉', meta: 'SPRING · DAMPER' },
  Part_Handlebar: { index: 19, label: 'HANDLEBAR', cn: '车把', meta: 'METER · LEVERS' },
  Part_Headlamp: { index: 20, label: 'HEADLAMP', cn: '大灯', meta: '12V DC-DC' },
  Part_Fenders: { index: 21, label: 'FENDERS', cn: '挡泥板', meta: 'FRONT + REAR PAIR' },
  Part_TailLamp: { index: 22, label: 'TAIL LAMPS', cn: '尾灯', meta: 'BRAKE · TURN' },
};

/* Exploded travel in assembly units. The electrical layer leaves first
   (battery down-out, controller sideways, harness up), the bed and seat
   lift, then the drive line opens: wheels out along the axle, brakes and
   axle down, differential drops out of its shell, motor slides off. */
const TRICYCLE_EXPLODE_VECTORS = {
  Part_Battery: [0, -4, -7],
  Part_Controller: [0, -2, 8],
  Part_Harness: [0, 7, 5],
  Part_Throttle: [3, 4, 5],
  Part_ParkingBrake: [2, 3, 6],
  Part_CargoBed: [0, 11, 0],
  Part_Seat: [0, 8, 0],
  Part_LeafSprings: [0, 5, 0],
  Part_RearBrakes: [0, -4, 0],
  Part_RearWheelL: [0, 0, -8],
  Part_RearWheelR: [0, 0, 8],
  Part_Motor: [3, -4, 6],
  // Lift the differential clear of the frame rails (they occlude it at running
  // height) while the shell drops away; a deep drop would also push it out of
  // the macro frame, whose focus target biases toward the assembly centre.
  Part_Differential: [0, 2.2, 0],
  Part_RearAxle: [-3, -7, 0],
  Part_Frame: [0, 0, 0],
  Part_FrontBrake: [4, 0, 4],
  Part_FrontWheel: [9, 0, 0],
  Part_FrontFork: [6, 2, 0],
  Part_Handlebar: [4, 7, 0],
  Part_Headlamp: [7, 5, 0],
  Part_Fenders: [0, 8, 0],
  Part_TailLamp: [-6, 5, 0],
};

// One shared +Z axis: both rear wheels, the front wheel, the motor and the
// differential ring all turn about it. The motor spins 3x before the gear
// reduction; the ring turns with the wheels. Spin winds down with explode.
// The front tyre is smaller (r2.4 vs r2.6), so pure rolling needs it to turn
// 2.6/2.4 = 13/12 times the rear wheel rate; the shared +Z sign is a display
// convention (all wheels co-rotate), not a ground-contact simulation.
const TRICYCLE_KINEMATICS = {
  axis: [0, 0, 1],
  speed: 4,
  parts: {
    Part_RearWheelL: 1,
    Part_RearWheelR: 1,
    Part_FrontWheel: 13 / 12,
    Part_Motor: 3,
    Part_Differential: 1,
  },
};

// [grain, swing, tilt, tooth] per material.
const TRICYCLE_SURFACE_RECIPES = {
  'Bed Blue': [20, 0.03, 0.01, 64],
  'Frame Graphite': [24, 0.04, 0.012, 80],
  'Machined Steel': [30, 0.03, 0.01, 104],
  'Chrome Rim': [18, 0.02, 0.006, 60],
  'Rubber Tire': [14, 0.02, 0.01, 40],
  'Spring Steel': [26, 0.045, 0.014, 88],
  'Battery Black': [18, 0.03, 0.01, 56],
  'Controller Alloy': [28, 0.035, 0.012, 96],
  'Copper Winding': [32, 0.025, 0.008, 112],
  'Plastic Black': [16, 0.025, 0.008, 52],
  'Lamp Glass': [12, 0.015, 0.004, 36],
  'Seat Vinyl': [15, 0.03, 0.01, 44],
  'Loom Black': [14, 0.02, 0.008, 40],
  'Red Lens': [14, 0.02, 0.006, 44],
  'Accent Orange': [22, 0.03, 0.01, 70],
};

export const TRICYCLE_ASSEMBLY = {
  rootName: 'TricycleAssembly',
  modelUrls: ['./assets/tricycle.web.glb', './assets/tricycle.glb'],
  partPrefix: 'Part_',
  parts: TRICYCLE_PARTS,
  explodeVectors: TRICYCLE_EXPLODE_VECTORS,
  groupParts: null,
  explodeMode: 'authored',
  explodeSpread: 0.62,
  heroDirection: [0.9, 0.5, 1.18],
  accent: 0xe25a20,
  lightScale: 1.15,
  focusScale: 1.2,
  // Portrait fit of the exploded sphere lands ~262 units; 0.8 brings the
  // phone frame to ~210 (inside the 300 far plane) so the plate reads large
  // enough without cropping the full explode.
  mobileHeroScale: 0.8,
  surfaceRecipes: TRICYCLE_SURFACE_RECIPES,
  sectionExempt: ['Part_RearWheelL', 'Part_RearWheelR', 'Part_FrontWheel', 'Part_Motor', 'Part_Differential'],
  kinematics: TRICYCLE_KINEMATICS,
  // One continuous energy stream while RUN is on: battery -> controller ->
  // motor -> differential -> rear hub. Force path reads yellow per the series
  // colour semantics; SECTION opens the axle shell and the battery box.
  flows: [
    {
      name: 'power',
      path: [
        [-4.5, 6.7, 2.6],
        [-3.6, 5.6, 3.8],
        [-3, 4.6, 4.4],
        [-4.6, 3.4, 4.0],
        [-6.2, 3.0, 2.6],
        [-7.2, 2.6, 1.2],
        [-8, 2.6, 0],
        [-8, 2.6, -2.2],
        [-8, 2.6, -4.3],
      ],
      window: [0, 1],
      count: 44,
      speed: 0.2,
      size: 1.1,
      opacity: 1,
      color: 0xffc46b,
    },
  ],
  flowCycle: 8,
};
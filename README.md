# Exploded View Studio

一个纯前端、无构建步骤的 Three.js 机器爆炸图查看器：同一套渲染器装下五台程序化建模的机器，爆炸滑杆、部件索引、点击聚焦、RUN 运动副、实心剖切全部共享。

![Exploded view](docs/preview-exploded.webp)

<p align="center">
  <img src="docs/preview-focus.webp" width="49%" alt="Focused component inspection" />
  <img src="docs/preview-mobile.webp" width="22%" alt="Mobile exploded view" />
</p>

## English

Exploded View Studio is a pure front-end, build-step-free Three.js viewer for interactive machine exploded views. It ships five procedurally modeled machines: a nine-part coaxial drive, a 20-cluster ATX motherboard, a 23-cluster household self-priming pump, a 24-cluster two-spool turbofan engine, and a 22-cluster cargo electric tricycle. One shared renderer drives them all. The EXPLODE slider separates the machine from assembled to fully exploded with damped interpolation. A component index on the right isolates parts on hover and focuses them on click, and clicking any part or numbered marker smoothly dollies the camera in. RUN spins the kinematic joints — gear trains, fans, impellers, and the turbofan's counter-rotating two-spool spool system. CUT cycles SOLID → GHOST → SECTION, where SECTION cuts away the near half and fills the plane with a solid, hatched cross-section cap instead of a hollow opening. Everything is URL-driven (`?section=`, `?tone=`, `?enhance=`, `?assembly=`, …), and `?story=1` adds a scroll-driven narrative mode on the turbofan page. Run it with `npm run dev` — no bundler, no build step, and zero runtime network requests. Models are generated entirely by scripts in `tools/`, with no third-party model assets. Licensed under MIT; the Chinese sections below cover every detail.

## 它是什么

五台机器，全部由 `tools/` 下的建模脚本程序化生成，无第三方模型：

- **同轴驱动**（`index.html`，默认页）：9 件——端盖、轴承、齿轮、铜隔套、制动盘、主轴。
- **ATX 主板**（`motherboard.html`）：20 簇——散热器分层升空、三风扇独立转动。
- **家用自吸泵**（`water-pump.html`）：23 簇——按拆装顺序打开，重点标出机械密封、叶轮、单向阀、压力开关、电容。
- **双转子涡扇发动机**（`turbofan.html`）：24 簇——翼型叶片放样，N1/N2 双转子反转，三路气流可视化。
- **电动载货三轮**（`tricycle.html`）：22 簇——差速器独立成簇，能量流沿电池 → 控制器 → 电机 → 差速器 → 后轮毂走。

![Motherboard assembled](docs/captures/motherboard-assembled.png)

![Water pump assembled](docs/captures/water-pump-assembled.png)

<p align="center">
  <img src="docs/captures/water-pump-priming.png" width="49%" alt="Water pump priming" />
  <img src="docs/captures/water-pump-section.png" width="49%" alt="Water pump section" />
</p>

## 运行

```bash
npm install
npm run dev
# http://127.0.0.1:4173/
```

四个独立页面：

- `/motherboard.html` — ATX 主板
- `/water-pump.html` — 家用自吸泵
- `/turbofan.html` — 双转子涡扇发动机
- `/tricycle.html` — 电动载货三轮

`npm run dev` 是仓库内置的静态服务器（`tools/serve.mjs`）。页面用 import map 直接加载 `vendor/` 里的 three.js、addons 和 postprocessing，不需要 bundler；页面运行本身零依赖、零联网。

`npm test` 跑语法检查与纯逻辑单元测试（`node --test`），需要先 `npm install`，只为让单元测试能解析 `three`。

## 交互

- **拖拽** 旋转，**滚轮 / 双指** 缩放。
- **EXPLODE 滑杆**：0% 装配态 → 100% 完全拆解，阻尼插值，可反向拖动。
- **右侧 Component Index**：悬停隔离部件，点击聚焦。
- **点击部件或编号圆点**：平滑推近到该部件；点击空白处或 `RESET VIEW` 返回。
- **ORBIT**（原 AUTO ORBIT）：慢速环绕，拖拽时暂停，空闲后恢复。
- **CUT**：循环 `SOLID → GHOST → SECTION`。GHOST 把全部件半透明、关深度写入，直接看内部；SECTION 用一个平面切掉近侧一半，阴影和 AO 跟着切，并以 **stencil 实心盖面**填出剖面（机加工骨色 + 细 hatch + 法线描边，CAD/剖面书级 cross-section），而非空心开口；相机自动推近让剖面当主体；`?cap=0` 回退开口切做 A/B。装配可用 `sectionExempt` 让指定部件（如涡扇双转子、泵叶轮/转子、三轮 drivetrain）保持完整、只剖外壳。移动端为保帧预算自动回退开口切。
- **RUN**（定义了运动学的机器才显示）：让运动副转起来——同轴驱动主轴/双齿轮/隔套/制动盘绕 +X 同速旋转；自吸泵风扇/转子/叶轮同转；主板三风扇绕各自轴转；涡扇发动机**双转子反转**（N1 风扇/增压级/低压涡轮/低压轴 正转，N2 高压压气机/高压涡轮 反向 2.4 倍速）。转速随拆解度收油，拉满滑杆即回到静态爆炸图；轴承外圈、端盖、静叶静止。
- 支持键盘操作滑杆，尊重 `prefers-reduced-motion`。
- **滚动叙事**（`turbofan.html?story=1`）：sticky 3D 舞台 + 六段文案，滚动进度连续驱动爆炸、每段进入切剖切/聚焦（entrance/hold/exit），WebAudio 转场音（首次手势解锁、可关，WCAG 1.4.2）。
- **电影感特写**：聚焦部件时浅景深跟焦（rack focus）；金属屏幕空间互反射（SSR，missed rays 回退环境）；剖切面按部件材质 tint + hatch；边缘磨损 fresnel cue。

## URL 参数

| 参数 | 作用 |
| --- | --- |
| `?enhance=none` | 关掉三层质感增强，回到原始观感（已验证逐像素一致） |
| `?enhance=detail,ao,studio` | 任意子集，也用于低端设备降级 |
| `?section=0..1` | 剖切深度，0 不切、1 切到远端面 |
| `?cap=0` | 剖切回退开口切（A/B 对照实心盖面） |
| `?tone=neutral / agx / aces` | 色彩管线：默认 Neutral 产品色准；agx/aces 电影感 |
| `?ssr=0` | 关屏幕空间金属互反射（A/B 对照环境反射） |
| `?pbr=0` | 关 CC0 PBR 三平面贴图，回退纯程序化表面细节 |
| `?story=1` | 涡扇滚动叙事模式：sticky 舞台 + 分段文案驱动爆炸/剖切/聚焦 |
| `?film=1` | 影片模式：隐藏 UI 只留标注层，录制用纯舞台 |
| `?focus=Part_Impeller` | 就绪后直接把镜头对准指定部件 |
| `?assembly=auto` | 剥掉手写部件表和爆炸向量，改走**自动发现 + 径向爆炸** |
| `?assembly=turbofan` | 换载涡扇发动机：24 簇轴向爆炸 + 双转子反转 + 三路气流 |
| `?assembly=tricycle` | 换载电动载货三轮：22 簇拆装顺序爆炸 + 三轮同转 + 能量流 |

`?assembly=auto` 是这套查看器“换一台机器只要一份配置”的最小证明：同一个 GLB，部件自己找、标签从节点名派生、按离质心的距离散开。

## 换一台机器

源模型 `assets/model.glb` 由 `tools/build-model.mjs` 程序化生成（齿轮、轴承、端盖、隔套、制动盘、主轴）。网页实际加载的是压缩后的 `assets/model.web.glb`：

```bash
npm run model:build     # 重新生成 source GLB
npm run model:optimize  # 生成并校验 web GLB
```

其余四台机器各有对应的脚本：`model:build:mb|wp|tf|et` 建模、`model:optimize:mb|wp|tf|et` 压缩校验。

优化使用 `gltf-transform` 4.5.1，并显式关闭 `flatten / join / palette / instance`，以保留 9 个 `Part_*` 分组。`instance` 必须关：默认开启会把重复网格（滚珠、叶片、电容）提升成场景根的无名实例节点、脱离 `Part_*` 簇，导致爆炸 / RUN / 聚焦漏件：

```bash
gltf-transform optimize assets/model.glb assets/model.web.glb \
  --flatten false --join false --palette false --simplify false --instance false \
  --compress meshopt
```

体积从 **14.84 MB → 1.20 MB**（-91.9%），加载时使用 vendored `MeshoptDecoder`。`tools/optimize-model.mjs` 会在每次生成后校验层级与材质：除名字与材质外，还断言每个 `Part_*` 仍是装配根的后代、装配子树外没有 mesh 节点、且逐簇三角面源/输出守恒（防止实例提升把几何搬出部件而全局总数不变的假绿）。下文体积均按十进制 MB（与脚本 `formatBytes` 一致）。

各机器体积：主板 2.44 MB → 0.26 MB；自吸泵 2.81 MB → 0.32 MB；涡扇 14.04 MB → 1.00 MB（-92.9%）；三轮 1.27 MB → 0.14 MB（-88.7%）。

装配配置写法详见 `docs/VIEWER-CONTRACT.md`。

## 技术栈

- three.js r187（WebGLRenderer）
- pmndrs/postprocessing 6.39.6：SSAO、SMAA、Bloom、tone mapping（默认 **Khronos PBR Neutral** 产品色准，`?tone=agx|aces` 切换）、Vignette、DepthOfField 跟焦
- realism-effects 1.1.2（vendored）：SSR 金属屏幕空间互反射 + VelocityDepthNormalPass
- scrollama 3.2（vendored UMD）：`?story=1` 滚动叙事
- 程序化影棚环境贴图（柔光箱 + 线光源）经 PMREM 卷积，替代 RoomEnvironment
- 物体空间程序化表面细节：粗糙度分区 + 微观法线倾斜，注入 `MeshStandardMaterial`
- PCF 软阴影 + 接地阴影
- 原生 ES modules / import map，无运行时网络请求

## 质感分层

三层视觉增强互相独立，用 URL 参数单独开关，便于对照和在低端设备上降级：

| 参数 | 作用 |
| --- | --- |
| `?enhance=all`（默认） | 三层全开 |
| `?enhance=none` | 全部关闭，回到原始观感 |
| `?enhance=detail` / `detail,ao` | 任意子集 |

实心盖面与开口切的对照：`section-capped.png`（默认，stencil 实心剖面）vs `section-open.png`（`?cap=0`）：

<p align="center">
  <img src="docs/captures/section-capped.png" width="49%" alt="Solid section cap" />
  <img src="docs/captures/section-open.png" width="49%" alt="Open section" />
</p>

整体质感与微观细节：`quality-hero-exploded.jpg`（整机爆炸全景）与 `quality-macro-gear.jpg`（齿轮表面细节微距）：

<p align="center">
  <img src="docs/captures/quality-hero-exploded.jpg" width="49%" alt="Quality hero exploded" />
  <img src="docs/captures/quality-macro-gear.jpg" width="49%" alt="Quality macro gear" />
</p>

> 表面细节走 shader 而不是贴图：优化后的 `model.web.glb` 没有 UV（`gltf-transform`
> 会剥掉未被贴图引用的 `TEXCOORD_0`，保留要多 0.9 MB），而 ExtrudeGeometry 的面
> 用世界平面坐标、侧面用（周长, 深度），同一张 2D 贴图无法在两种 UV 空间里都读对。
> 物体空间噪声与部件一起平移，天然锁定在表面上。

## 性能与移动端

- **触摸设备自动降档**：`(pointer: coarse)` 命中时，DPR 上限 2 → 1.5，NormalPass 与 SSAO 走半分辨率、采样 16→8、环数 7→4；桌面路径不变（逐像素一致）。层选择仍可用 `?enhance=` 覆盖。
- **帧时探针** `tools/perf.mjs`：CDP 驱动，按视口/DPR/触摸模拟采样 rAF 帧间隔，输出 avg / p50 / p95 帧时与 fps。

  ```bash
  node tools/perf.mjs http://127.0.0.1:4173/ --width 1600 --height 900 --dpr 1 --seconds 4
  node tools/perf.mjs http://127.0.0.1:4173/ --width 390 --height 844 --dpr 3 --touch   # 手机模拟
  ```

- **已测**：桌面 1600×900 DPR1 与 390×844 DPR3 触摸模拟均稳定 60 fps（avg 16.67 ms，p95 16.7 ms），含最重的 194.5K 三角面涡扇发动机。这证明桌面有充足余量，但**手机视图模拟 ≠ 手机 GPU**——真机帧率仍需在设备上跑同一条命令（把 `CAPTURE_CDP` 指向手机 Chrome）复核。
- 移动端操作区改为 2×2 换行，四个按钮（RUN/CUT/ORBIT/RESET）不再溢出。

## 照片级路径

实时交互保持 60fps raster；照片级通过三条开源路径叠加：

- **CC0 PBR 三平面**：Poly Haven CC0 金属贴图经三平面映射（无 UV）注入表面细节层，`?pbr=0` 回退纯程序化；`tools/fetch-pbr.mjs` 可复现资产准备（CC0，来源见 `vendor/pbr/PROVENANCE.md`）。
- **Blender 烘焙**：`tools/bake_detail.py` headless 烘焙 UV+normal/rough 到程序化低模（`Part_*` 层级保留），供离线/高保真变体。
- **路径追踪静帧**：`tools/capture-pathtracer.mjs` 用 three-gpu-pathtracer 的 **WebGLPathTracer**（WebGL 后端，headless 可收敛）出照片级 hero 图（`pathtracer-still.html`，隔离模块不碰交互）。WebGPU 版在 headless 因 adapter 不可用而回退报错，故用 WebGL 后端。

![Turbofan path-traced hero](docs/captures/turbofan-pathtraced-hero.png)

## 仓库结构

```
assets/                 程序化模型（源 GLB + 网页用优化 GLB）与字体
  model.glb             同轴驱动源模型（14.84 MB）
  model.web.glb         同轴驱动网页用优化模型（1.20 MB）
  motherboard.glb / motherboard.web.glb
  water-pump.glb / water-pump.web.glb
  turbofan.glb / turbofan.web.glb
  tricycle.glb / tricycle.web.glb
  fonts/                Inter + JetBrains Mono（OFL 1.1）
src/
  viewer.js             Three.js 场景、灯光、后期、爆炸、标记、相机
  ui.js                 滑杆、部件索引、加载/错误状态、ARIA
  ui.css                全部界面样式
  coaxial-assembly.js   同轴驱动配置（部件表 / 爆炸向量 / 运动学 / 表面配方）
  motherboard-assembly.js ATX 主板配置（20 簇 / 分层升空向量 / 风扇运动学）
  water-pump-assembly.js  家用自吸泵配置（23 簇 / 轴向爆炸 / 叶轮运动学）
  turbofan-assembly.js    涡扇发动机配置（24 簇 / 工位顺序爆炸 / 双转子运动学 / 三路气流）
  tricycle-assembly.js    电动载货三轮配置（22 簇 / 拆装顺序爆炸 / 三轮同转 / 能量流）
  math.js               纯数学工具（缓动 / 阻尼）
  grouping.js           节点按 key 重组（保持世界变换）
  kinematics.js         RUN 运动学（相位累加 + 自旋四元数）
  surface-detail.js     物体空间表面细节着色器（无 UV 依赖）
index.html              单页 shell + import map（同轴驱动）
motherboard.html        ATX 主板爆炸图 shell（data-assembly="motherboard"）
water-pump.html         家用自吸泵 shell（data-assembly="water-pump"，原理/维修）
turbofan.html           涡扇发动机 shell（data-assembly="turbofan"，推力/工位）
tricycle.html           电动载货三轮 shell（data-assembly="tricycle"，动力/差速/维修）
pathtracer-still.html   路径追踪静帧页（隔离模块，不碰交互页）
pathtracer-still.mjs    路径追踪静帧脚本
test/
  *.test.mjs            单元与静态服务器回归测试（node --test，无需浏览器）
  visual-baseline.json  视觉回归机位清单
  baselines/            视觉回归基线图
tools/
  build-model.mjs       程序化建模 / 导出 GLB（同轴驱动）
  build-motherboard.mjs 程序化 ATX 主板建模（20 簇，风扇独立成簇）
  build-water-pump.mjs  程序化家用自吸泵建模（23 簇，湿端可拆）
  build-turbofan.mjs    程序化双转子涡扇建模（24 簇，翼型叶片放样 + 逐材质合并）
  build-tricycle.mjs    程序化电动载货三轮建模（22 簇，差速器独立成簇）
  optimize-model.mjs    压缩 + 层级/材质校验
  capture.mjs           CDP 定机位截图与录屏
  capture-pathtracer.mjs 路径追踪静帧渲染
  capture-shots.json    定机位截图清单
  tf-shots.json         涡扇发动机定机位截图清单
  tf-story.json         涡扇滚动叙事文案
  record.mjs            录屏辅助
  perf.mjs              CDP 帧时探针（桌面/手机模拟/真机复核）
  serve.mjs             零依赖静态服务器
  fetch-pbr.mjs         CC0 PBR 资产准备
  bake_detail.py        Blender headless 烘焙
  visual-regression.mjs 视觉回归门禁
vendor/
  three.module.js       three r187（+ three.core.js / three.tsl.js / three.webgpu.js）
  addons/               GLTFLoader、OrbitControls、RoomEnvironment、MeshoptDecoder 等
  postprocessing.module.js
  realism-effects.module.js
  pathtracer.module.js / pathtracer-webgl.module.js
  scrollama.min.js
  pbr/                  CC0 PBR 贴图与影棚 HDRI（PROVENANCE.md）
  LICENSES/             第三方许可证原文
docs/
  VIEWER-CONTRACT.md    查看器契约（装配配置、URL 参数、相机拟合、验收步骤）
  captures/             质感分层对照图
  preview-*.webp        README 预览图
```

## 开发

- **单元测试**：`npm test` —— 语法检查（`node --check` + `py_compile`）+ `node --test test/*.test.mjs`，无需浏览器。
- **视觉回归**：`npm run test:visual` —— 按 `test/visual-baseline.json` 的机位截图并与 `test/baselines/` 比对，需 headless Chrome。
- **截图与录屏**：`tools/capture.mjs`（CDP 定机位截图；录屏需 ffmpeg）。
- `npm install` 只为这些可选工具（gltf-transform、pixelmatch 等）与模型压缩服务，页面运行本身不需要。

## 资产与许可

- 五台机器的模型全部由 `tools/` 下的脚本程序化生成，无第三方模型。
- Inter 与 JetBrains Mono 以 OFL 1.1 授权，来源与完整许可见 `assets/fonts/README.md`。
- `vendor/` 中各库的许可证见 `THIRD_PARTY_LICENSES.md`（three.js MIT、postprocessing Zlib、其余 MIT）。
- `vendor/pbr/` 的 PBR 贴图与 HDRI 为 Poly Haven CC0，见 `vendor/pbr/PROVENANCE.md`。
- 本项目代码以 MIT 许可发布，见 `LICENSE`。

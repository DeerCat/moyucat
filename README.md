# moyucat

桌面上的黑猫：坐在键盘前，镜像你在全机按下的每一个键与鼠标动作。程序化 Canvas2D 绘制，没有贴图、没有骨骼动画文件——猫的形状、耳朵、手臂、尾巴全部由参数算出来。

- 平台：仅 Windows（全局输入用低级钩子 `WH_KEYBOARD_LL` / `WH_MOUSE_LL`）
- 壳：Tauri v2 + Rust；前端 Vite + TypeScript，零运行时框架
- 外观与动效数值逐字取自本机参考工程 kurocat 的实测值

## 快速开始

```bash
npm install
npm run tauri:dev     # 真机：拉起透明置顶的宠物窗口 + 全局键鼠采集
npm run dev           # 浏览器预览：localhost:1420，无 Rust 后端
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | Vite 开发服务器，端口 1420（`strictPort`） |
| `npm run build` | `tsc && vite build`，产出 `dist/`（两个入口页） |
| `npm run tauri:dev` / `tauri:build` | 带 Rust 后端的开发运行 / 打包 |
| `npm run icons` | `tauri icon assets/app-icon-source.png --fit cover` 生成图标 |

Rust 侧工具链由 `src-tauri/rust-toolchain.toml` 钉在 1.90.0；`Cargo.toml` 里 `rust-version = "1.90.0"` 配 `resolver = "3"`，把依赖图整体压在 MSRV 内。

## 交互

- 键盘：按下的键由对应侧的爪去戳，键帽下沉、手臂带分离线
- 鼠标：指针手移到鼠标垫（`mouseMode`），身体朝鼠标那侧探身；移动即重新落位
- 拖拽：抓住身体即 `start_dragging`，松手后 700ms 写回窗口位置
- 穿透：光标不在小猫轮廓（cat 椭圆 ∪ 尾巴带 ∪ 键盘桌面带）内时窗口自动透传，空白处的点击与右键落到下层应用；按住左键期间强制不穿透，否则拖到轮廓边缘会断
- 打开设置：在宠物上**右键**；或托盘**右键**。托盘**左键**显示/隐藏宠物
- 纯浏览器预览下没有后端，设置落 `localStorage`，右键改为 `window.open("panel.html")`

## 架构

数据流：Rust 钩子线程 → `emit_to("main", "pet-input")` → `PetEngine` 状态积分 → 每帧 `requestAnimationFrame` 重绘。设置反向：面板 → `set_settings` / `preview_settings` → Rust 落盘并 `emit_to("main", "pet-settings")`。

| 位置 | 职责 |
| --- | --- |
| `src-tauri/src/input.rs` | 低级键鼠钩子，去重与节流后发 `pet-input` 事件；`set_paused` 总开关 |
| `src-tauri/src/lib.rs` | 窗口与托盘：设置持久化、置顶/点击穿透、面板窗口尺寸与定位、`go_home` |
| `src/engine.ts` | 全部绘制与动效：脊椎轮廓、耳弧、爪机（idle/curled/poke/mouse）、弹簧、视口变换 |
| `src/petParams.ts` | 标定真值：`DEFAULT_EAR` / `DEFAULT_SHAPE` / `DEFAULT_MOTION` / `DEFAULT_POSE_EAR` |
| `src/keyboard.ts` | 键位表 `KEYS` / `BOARD_ROWS`，把真实键盘布局摆进 420×440 设计空间 |
| `src/main.ts` | 宠物窗口宿主：事件接线、拖拽、光标热区、`resize` |
| `src/settings.ts` | `Settings` 前后端镜像；壳内走 `invoke`，浏览器退回 `pet-settings:v1` |
| `src/panel.ts` + `panel.html` | 设置面板（常驻、只 hide 不 close） |
| `src/preview.ts` + `preview*.html` | 标定页：实时滑杆与姿态 delta 编辑 |

### 视口

设计空间 420×440，一个窗口。`resize()` 把 backing store 的 dpr 上限夹在 2（[src/engine.ts:387](src/engine.ts)），`getViewportTransform()` 做等比缩放并锚右下，`clientToLogical()` 负责命中测试的反向映射——所以非 420:440 比例的窗口是上下/左右留白，不会把猫拉变形。

### 朝向镜像

`kbFacing` = `cat`（键盘背对读者）或 `viewer`。翻转是整套键鼠绕键盘中心转 180°：座位、换爪、道具锚定相关的倾斜符号一起翻，眼睛与光标项仍跟原始光标（[src/engine.ts](src/engine.ts) 的 `mouseSeat()` / `mousePaw`）。

## 外观标定

运行时只吃 `src/petParams.ts` 里的 `DEFAULT_*`；预览页的滑杆改的是内存副本。

1. `npm run dev`，开 `http://localhost:1420/preview.html`（索引页进 完整场景 / 猫咪 / 键盘鼠标 三视图）
2. 拖滑杆；面板底部会列出「与代码默认值不同」的键，格式 `shape.headWidth=1.07`
3. 满意后把那几个数值抄回 `DEFAULT_*`，前端重新加载即为出厂外观

预览页会把草稿存进 `localStorage` 的 `petcalib:v2`，并在下次加载时无条件 `applyParams` 盖回出厂值。**存档不是配置源**：它可能比代码旧（缺的键自动兜底，存的键会顶掉你后来落盘的值）。以 `petParams.ts` 为准，页面里按「恢复默认」即可清掉。

## 设置项

`Settings` 默认值前后端一致（[src/settings.ts:24](src/settings.ts)、`src-tauri/src/lib.rs` 的 `Default`）：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `scale` | 0.65 | 渲染缩放，滑杆 0.30..1.60；改动会回写窗口 x/y 以保持右下角锚定 |
| `opacity` | 1 | 窗口整体不透明度 |
| `alwaysOnTop` | true | 置顶 |
| `clickThrough` | false | 强制整窗穿透；关闭时由 Rust 按小猫轮廓自动判定，见「交互」 |
| `paused` | false | 暂停输入镜像 |
| `kbTilt` | 0 | 键盘倾角：0 平放 / 3.4 斜靠姿态 |
| `kbFacing` | `cat` | 键鼠朝向，见上 |
| `eyeGazeMode` | `screen` | 眼神跟随：`screen` 以屏幕中心为基准、靠近小猫时切到对视 / `window` 始终以小猫为起点直视鼠标 |
| `keyBubbles` | true | 击键气泡 |
| `clickBubbles` | true | 左/右/中键徽标 |
| `x` / `y` | -1 | 物理左下角原点；-1 = 首次启动落主屏右下角 |

持久化在应用配置目录的 `settings.json`（Windows 下 `%APPDATA%\com.local.moyucat\settings.json`），写入用临时文件 + `rename` 原子替换。窗口 `420×440`、无边框、透明、无阴影、不进任务栏；面板窗口宽 298，高按工作区算出并夹在 360..608。

## 已知边界

- 只有 Windows：非 Windows 平台没有输入钩子实现
- 穿透走 Rust 里的粗轮廓（`input.rs` 的 `CAT_E` / `TAIL_R` / `DESK_R`：按侧倾包络算出的猫椭圆 + 尾巴带 + 键盘桌面带，约占整窗面积 51%），不是逐像素：侧倾到极致的耳朵外沿只剩几个像素余量。尾巴加上随机动画后得改成引擎按帧推包围盒（kurocat 的 `set_tail_picker_bounds` 那条路）
- 手臂没有 IK：单条锥形带 + 长度夹紧（腕恒比掌尖短 8px），不去判断"够不够得着"
- 姿态只有 6 种耳型 delta（专注 / 警觉竖耳 / 放松 / 微愠 / 飞机耳 / 打瞌睡）；kurocat 的 grooming、stretch、残影、impactSquash 等未移植
- `src-tauri/icons/` 不入库（`.gitignore`），干净环境需先 `npm run icons` 再打包
- 本项目没有自动化测试；校验用 `npx tsc --noEmit` 加一个离屏 Canvas 探针脚本

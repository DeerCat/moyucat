import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  BEHIND_CAT,
  DEFAULT_EQUIPPED,
  REGISTRY,
  UNEQUIPPED,
  canOcclude,
  type AnchorName,
  type Decoration,
  type Mount
} from "./decorations";
import { DEFAULTS, IN_SHELL, loadSettings, saveSettings, type Settings } from "./settings";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const scale = el<HTMLInputElement>("scale");
const opacity = el<HTMLInputElement>("opacity");
const scaleOut = el<HTMLSpanElement>("scaleOut");
const opacityOut = el<HTMLSpanElement>("opacityOut");
const items = Array.from(document.querySelectorAll<HTMLButtonElement>(".item[data-flag]"));
const facingPills = Array.from(
  document.querySelectorAll<HTMLButtonElement>('[data-group="kbFacing"] .pill')
);
const gazePills = Array.from(
  document.querySelectorAll<HTMLButtonElement>('[data-group="eyeGazeMode"] .pill')
);
const decoBlock = el<HTMLDivElement>("deco");
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(".tab"));
const panes = Array.from(document.querySelectorAll<HTMLElement>(".tab-pane"));

/** kbTilt is the only row that is not a plain boolean, so it is matched by string and handled apart. */
type Flag = "kbTilt" | "keyBubbles" | "clickBubbles" | "alwaysOnTop" | "clickThrough" | "paused";

let settings: Settings = { ...DEFAULTS, decorations: { equipped: {}, mounts: {}, occlude: {} } };

/** kurocat paints the filled part of the track with a --pct custom property. */
function fill(input: HTMLInputElement) {
  const min = Number(input.min);
  const max = Number(input.max);
  const pct = ((Number(input.value) - min) / (max - min)) * 100;
  input.style.setProperty("--pct", `${pct.toFixed(2)}%`);
}

/** kbTilt is a two-value setting stored as an angle, so it reads as on/off here. */
function flagOn(flag: Flag): boolean {
  return flag === "kbTilt" ? settings.kbTilt > 0 : settings[flag];
}

function render() {
  scale.value = String(settings.scale);
  opacity.value = String(settings.opacity);
  fill(scale);
  fill(opacity);
  scaleOut.textContent = `${Math.round(settings.scale * 100)}%`;
  opacityOut.textContent = `${Math.round(settings.opacity * 100)}%`;
  facingPills.forEach((pill) =>
    pill.classList.toggle("active", pill.dataset.value === settings.kbFacing)
  );
  gazePills.forEach((pill) =>
    pill.classList.toggle("active", pill.dataset.value === settings.eyeGazeMode)
  );
  items.forEach((item) => item.classList.toggle("on", flagOn(item.dataset.flag as Flag)));
}

/** Slider drag previews live in the pet window without persisting anything;
 *  the native window resizes once when the slider is released (kurocat's
 *  preview/commit split). */
function sendPreview() {
  if (IN_SHELL) {
    void invoke("preview_settings", {
      scale: settings.scale,
      opacity: settings.opacity,
      kbTilt: settings.kbTilt,
      kbFacing: settings.kbFacing,
      decorations: settings.decorations
    });
  } else {
    window.opener?.postMessage({ type: "pet-preview", ...settings }, "*");
  }
}

/* ------------------------------------------------------------------ 装饰 -- */

const ANCHOR_LABELS: Record<AnchorName, string> = {
  crown: "头顶",
  face: "面部",
  "ear.L": "左耳",
  "ear.R": "右耳",
  neck: "颈部",
  back: "背部",
  desk: "桌面"
};

/** dx/dy are design-space pixels measured along the anchor frame's own axes, and `scale` is capped
 *  at 0.9 rather than the calibration page's 1.2: past that the duck's ink clears the click-through
 *  silhouette (README 装饰) and the pet stops taking the drag. */
const MOUNT_FIELDS: { key: keyof Mount; label: string; min: number; max: number; step: number }[] = [
  { key: "dx", label: "左右", min: -26, max: 26, step: 1 },
  { key: "dy", label: "上下", min: -12, max: 12, step: 1 },
  { key: "scale", label: "大小", min: 0.35, max: 0.9, step: 0.01 },
  { key: "tilt", label: "旋转", min: -180, max: 180, step: 1 }
];

function mountText(key: keyof Mount, v: number): string {
  if (key === "scale") return `${Math.round(v * 100)}%`;
  if (key === "tilt") return `${v.toFixed(0)}°`;
  return v.toFixed(0);
}

/** The slider works in degrees, the Mount stores radians (`applyMount` rotates by it directly), so
 *  every read and write of `tilt` crosses this pair. Leaving it raw made one notch 57°. */
const DEG = 57.29578;
const shown = (key: keyof Mount, m: Mount) => (key === "tilt" ? m.tilt * DEG : m[key]);
const stored = (key: keyof Mount, v: number) => (key === "tilt" ? v / DEG : v);

/** What the pet really wears: the saved override if there is one, else the value shipped in the
 *  decoration file. Mirrors the merge in drawLayer, so the sliders always start on the live pose. */
function effectiveMount(d: Decoration): Mount {
  return { ...d.mount, ...settings.decorations.mounts[d.id] };
}

/** Whether the piece currently paints over the cat. A stored entry only exists once the user touches
 *  the row, so an absent key means "as shipped". */
function effectiveOcclude(d: Decoration): boolean {
  return d.layer !== BEHIND_CAT && settings.decorations.occlude[d.id] !== false;
}

/** One toggle row, in the same shape as the flag rows of the other tab. */
function occludeRow(d: Decoration) {
  const row = document.createElement("button");
  row.className = "item";
  row.type = "button";
  row.title = "关闭后整只猫都盖在这件装饰前面";
  const label = document.createElement("span");
  label.textContent = "装饰遮挡猫咪";
  const check = document.createElement("span");
  check.className = "check";
  check.textContent = "✓";
  row.append(label, check);
  row.classList.toggle("on", effectiveOcclude(d));
  row.addEventListener("click", () => {
    settings.decorations = {
      ...settings.decorations,
      occlude: { ...settings.decorations.occlude, [d.id]: !effectiveOcclude(d) }
    };
    void saveSettings(settings);
    sendPreview();
    renderDeco();
  });
  return row;
}

function equippedAs(anchor: AnchorName): string {
  return (
    settings.decorations.equipped[anchor] ?? DEFAULT_EQUIPPED[anchor] ?? UNEQUIPPED
  );
}

function headLabel(text: string) {
  const head = document.createElement("div");
  head.className = "head";
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = text;
  head.append(name);
  return head;
}

function sub(label: string, value: string) {
  const head = headLabel(label);
  const chip = document.createElement("span");
  chip.className = "chip";
  chip.textContent = value;
  head.append(chip);
  return { head, chip };
}

function ticks(spec: { min: number; max: number }, mid: string) {
  const box = document.createElement("div");
  box.className = "ticks";
  for (const text of [`${spec.min}`, mid, `${spec.max}`]) {
    const s = document.createElement("span");
    s.textContent = text;
    box.append(s);
  }
  return box;
}

function equipPills(anchor: AnchorName) {
  const pills = document.createElement("div");
  pills.className = "pills";
  const buttons: { button: HTMLButtonElement; value: string }[] = [];
  const choices = [
    { value: UNEQUIPPED, label: "不装" },
    ...REGISTRY.filter((d) => d.anchor === anchor).map((d) => ({ value: d.id, label: d.label }))
  ];
  for (const choice of choices) {
    const button = document.createElement("button");
    button.className = "pill";
    button.type = "button";
    button.textContent = choice.label;
    button.addEventListener("click", () => {
      setEquipped(anchor, choice.value);
    });
    buttons.push({ button, value: choice.value });
    pills.append(button);
  }
  return { pills, buttons };
}

function setEquipped(anchor: AnchorName, id: string) {
  settings.decorations = {
    ...settings.decorations,
    equipped: { ...settings.decorations.equipped, [anchor]: id }
  };
  void saveSettings(settings);
  sendPreview();
  renderDeco();
}

function mountSlider(d: Decoration, spec: (typeof MOUNT_FIELDS)[number]) {
  const value = shown(spec.key, effectiveMount(d));
  const { head, chip } = sub(spec.label, mountText(spec.key, value));
  const box = document.createElement("div");
  box.className = "slider";
  const input = document.createElement("input");
  input.type = "range";
  input.min = String(spec.min);
  input.max = String(spec.max);
  input.step = String(spec.step);
  input.value = String(value);
  box.append(input, ticks(spec, mountText(spec.key, shown(spec.key, d.mount))));

  const paint = () => {
    chip.textContent = mountText(spec.key, Number(input.value));
    fill(input);
  };
  input.addEventListener("input", () => {
    settings.decorations = {
      ...settings.decorations,
      mounts: {
        ...settings.decorations.mounts,
        [d.id]: { ...effectiveMount(d), [spec.key]: stored(spec.key, Number(input.value)) }
      }
    };
    paint();
    sendPreview();
  });
  for (const ev of ["change", "pointerup"]) {
    input.addEventListener(ev, () => void saveSettings(settings));
  }
  paint();
  return { head, box };
}

/** Rebuilt from the registry whenever the choice changes, so the Mount rows only exist for a piece
 *  that is actually worn and a new decoration needs no markup here. */
function renderDeco() {
  decoBlock.replaceChildren();
  for (const anchor of [...new Set(REGISTRY.map((d) => d.anchor))]) {
    const card = document.createElement("div");
    card.className = "card";
    const { pills, buttons } = equipPills(anchor);
    card.append(headLabel(ANCHOR_LABELS[anchor]), pills);
    const worn = REGISTRY.find(
      (d) => d.anchor === anchor && d.id === equippedAs(anchor)
    );
    if (worn) {
      const divider = document.createElement("div");
      divider.className = "divider";
      card.append(divider);
      if (canOcclude(worn)) card.append(occludeRow(worn));
      for (const spec of MOUNT_FIELDS) {
        const row = mountSlider(worn, spec);
        card.append(row.head, row.box);
      }
    }
    buttons.forEach((b) => b.button.classList.toggle("active", b.value === equippedAs(anchor)));
    decoBlock.append(card);
  }
  if (!decoBlock.childElementCount) {
    const empty = document.createElement("div");
    empty.className = "name";
    empty.textContent = "还没有可用的装饰";
    decoBlock.append(empty);
  }
}

for (const tab of tabs) {
  tab.addEventListener("click", () => {
    const name = tab.dataset.tab;
    tabs.forEach((t) => t.classList.toggle("active", t === tab));
    panes.forEach((p) => (p.hidden = p.dataset.pane !== name));
  });
}

scale.addEventListener("input", () => {
  settings.scale = Number(scale.value);
  render();
  sendPreview();
});
opacity.addEventListener("input", () => {
  settings.opacity = Number(opacity.value);
  render();
  sendPreview();
});
for (const slider of [scale, opacity]) {
  slider.addEventListener("change", () => void saveSettings(settings));
  slider.addEventListener("pointerup", () => void saveSettings(settings));
}

for (const pill of facingPills) {
  pill.addEventListener("click", () => {
    settings.kbFacing = pill.dataset.value === "viewer" ? "viewer" : "cat";
    void saveSettings(settings);
    render();
  });
}

for (const pill of gazePills) {
  pill.addEventListener("click", () => {
    settings.eyeGazeMode = pill.dataset.value === "window" ? "window" : "screen";
    void saveSettings(settings);
    render();
  });
}

for (const item of items) {
  item.addEventListener("click", () => {
    const flag = item.dataset.flag as Flag;
    if (flag === "kbTilt") settings.kbTilt = settings.kbTilt > 0 ? 0 : 3.4;
    else settings[flag] = !settings[flag];
    void saveSettings(settings);
    render();
  });
}

const homeBtn = el<HTMLButtonElement>("home");
if (IN_SHELL) homeBtn.addEventListener("click", () => void invoke("go_home"));
else homeBtn.style.display = "none";
el<HTMLButtonElement>("quit").addEventListener("click", () => {
  if (IN_SHELL) void invoke("quit");
  else {
    // The preview pet page opened this panel, so it is script-closable; the
    // panel always closes itself.
    window.opener?.close();
    window.close();
  }
});

if (IN_SHELL) {
  const win = getCurrentWindow();
  el<HTMLButtonElement>("tbMin").addEventListener("click", () => void win.minimize());
  // Hide, not close: the panel webview stays alive so the next open is instant
  // and a dismissal during a pet drag can never tear down a WebView2.
  el<HTMLButtonElement>("tbClose").addEventListener("click", () => void win.hide());
} else {
  // Browser popups have their own chrome; a fake titlebar would be dead weight.
  document.body.classList.add("web");
}

renderDeco();
void loadSettings().then((loaded) => {
  settings = loaded;
  render();
  renderDeco();
});

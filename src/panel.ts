import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IN_SHELL, loadSettings, saveSettings, type Settings } from "./settings";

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

type Flag = "kbTilt" | "keyBubbles" | "clickBubbles" | "alwaysOnTop" | "clickThrough" | "paused";

let settings: Settings = {
  scale: 0.65,
  opacity: 1,
  alwaysOnTop: true,
  clickThrough: false,
  paused: false,
  kbTilt: 0,
  kbFacing: "cat",
  eyeGazeMode: "screen",
  keyBubbles: true,
  clickBubbles: true,
  x: -1,
  y: -1
};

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
  items.forEach((item) =>
    item.classList.toggle("on", flagOn(item.dataset.flag as Flag))
  );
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
      kbFacing: settings.kbFacing
    });
  } else {
    window.opener?.postMessage({ type: "pet-preview", ...settings }, "*");
  }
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

void loadSettings().then((loaded) => {
  settings = loaded;
  render();
});

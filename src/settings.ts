import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Facing, GazeMode } from "./engine";

export interface Settings {
  scale: number;
  opacity: number;
  alwaysOnTop: boolean;
  clickThrough: boolean;
  paused: boolean;
  kbTilt: number;
  kbFacing: Facing;
  eyeGazeMode: GazeMode;
  keyBubbles: boolean;
  clickBubbles: boolean;
  x: number;
  y: number;
}

export const IN_SHELL = "__TAURI_INTERNALS__" in window;

const STORAGE_KEY = "pet-settings:v1";

/** Mirrors the Rust `Settings::default`; the browser preview has no backend to ask. */
const DEFAULTS: Settings = {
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

/** The shell persists through the Rust backend; the browser preview falls back to
 *  localStorage so the panel works outside tauri:dev too. */
export async function loadSettings(): Promise<Settings> {
  if (!IN_SHELL) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : { ...DEFAULTS };
    } catch {
      return { ...DEFAULTS };
    }
  }
  return invoke<Settings>("get_settings");
}

export function saveSettings(settings: Settings): Promise<void> {
  if (!IN_SHELL) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return Promise.resolve();
  }
  return invoke("set_settings", { settings });
}

/** Live updates from the panel: the Rust `pet-settings` event in the shell, the
 *  cross-window `storage` event in the browser. */
export function onSettingsChanged(cb: (settings: Settings) => void): void {
  if (IN_SHELL) {
    void listen<Settings>("pet-settings", ({ payload }) => cb(payload));
  } else {
    window.addEventListener("storage", (e) => {
      if (e.key === STORAGE_KEY) void loadSettings().then(cb);
    });
  }
}

mod input;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

/// Design-space window size in logical pixels. The canvas draws into this box and
/// `scale` only changes the window size, so the artwork never needs rescaling.
const BASE_W: f64 = 420.0;
const BASE_H: f64 = 440.0;
const TASKBAR_MARGIN_LOGICAL: f64 = 46.0;
const SCALE_MIN: f64 = 0.30;
const SCALE_MAX: f64 = 1.60;
const PANEL_LABEL: &str = "panel";
/// kurocat lib.rs:2207 SIDE_MENU_LOGICAL_W, the width its menu and wardrobe windows share.
const PANEL_W: f64 = 298.0;
/// kurocat lib.rs:2343: the panel is as tall as the work area allows, clamped to
/// 360..608 logical px; anything longer scrolls inside the panel's own content box.
const PANEL_H_MIN: f64 = 360.0;
const PANEL_H_MAX: f64 = 608.0;
/// WebView2 requires every webview sharing a user data folder to run with identical
/// browser arguments (WebView2Feedback#2323); the main window sets these in
/// tauri.conf.json, so the panel must repeat them verbatim or its environment
/// creation fails and the window flashes out of existence.
const BROWSER_ARGS: &str = "--autoplay-policy=no-user-gesture-required --disable-background-networking --disable-gpu-shader-disk-cache --disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints --renderer-process-limit=1 --disk-cache-size=1048576 --js-flags=\"--max-old-space-size=40\"";

/// Which way the desk set points. `Cat` is the seated-cat view (board rotated 180°,
/// mouse screen-left); `Viewer` rotates the whole set back about the board centre.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Facing {
    #[default]
    Cat,
    Viewer,
}

/// KuroCat's `eyeGazeMode` (catEngine.ts:484, default 'screen'): `Screen` keeps a screen-centred
/// basis and fades into direct eye contact as the cursor nears the pet, `Window` always looks
/// straight at the cursor.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum GazeMode {
    #[default]
    Screen,
    Window,
}

/// The adjustable face of one accessory: the only four numbers any decoration exposes.
#[derive(Serialize, Deserialize, Clone, Copy, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Mount {
    pub dx: f64,
    pub dy: f64,
    pub scale: f64,
    pub tilt: f64,
}

/// Which accessory occupies which anchor slot, plus the Mount and occlusion overrides. Every map
/// stays sparse: an absent entry means "use what the decoration's own file ships", so this block only
/// ever carries what the user actually changed.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Decorations {
    pub equipped: HashMap<String, String>,
    pub mounts: HashMap<String, Mount>,
    /// `false` paints the piece under the whole cat; a missing key keeps its authored layer.
    pub occlude: HashMap<String, bool>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub scale: f64,
    pub opacity: f64,
    pub always_on_top: bool,
    pub click_through: bool,
    pub paused: bool,
    /// Keyboard board tilt in degrees, 0 (flat) or 3.4 (the angled rest pose).
    pub kb_tilt: f64,
    /// Board and mouse together, facing the cat or the viewer.
    pub kb_facing: Facing,
    /// Which cursor basis the eyes follow.
    pub eye_gaze_mode: GazeMode,
    /// Spawn-time effects: the typed-key bubbles and the LMB/RMB/MMB badges.
    pub key_bubbles: bool,
    pub click_bubbles: bool,
    /// Anchor slots and Mount overrides. Empty by default: the pet wears what the registry ships.
    pub decorations: Decorations,
    /// Physical bottom-left origin of the pet window. -1 means "place at the
    /// bottom-right corner of the primary monitor on next start".
    pub x: i32,
    pub y: i32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            scale: 0.65,
            opacity: 1.0,
            always_on_top: true,
            click_through: false,
            paused: false,
            kb_tilt: 0.0,
            kb_facing: Facing::Cat,
            eye_gaze_mode: GazeMode::Screen,
            key_bubbles: true,
            click_bubbles: true,
            decorations: Decorations::default(),
            x: -1,
            y: -1,
        }
    }
}

pub struct AppState {
    settings: Mutex<Settings>,
    panel_creating: Arc<AtomicBool>,
}

/// Releases the creation flag on every exit path, including an early `return`
/// when the builder fails, so the panel is never locked out for good.
struct CreatingGuard(Arc<AtomicBool>);

impl Drop for CreatingGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> Settings {
    settings_path(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
        .unwrap_or_default()
}

/// Unique temp file then rename, so a crash mid-write cannot leave a truncated
/// settings.json behind.
fn write_settings(app: &AppHandle, settings: &Settings) {
    let Some(path) = settings_path(app) else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    let raw = serde_json::to_string_pretty(settings).unwrap_or_default();
    let tmp = path.with_extension(format!("json.{}.tmp", std::process::id()));
    if fs::write(&tmp, raw).is_ok() {
        let _ = fs::rename(&tmp, &path);
    } else {
        let _ = fs::remove_file(&tmp);
    }
}

fn current(app: &AppHandle) -> Settings {
    app.state::<AppState>().settings.lock().unwrap().clone()
}

/// Bottom-right of the primary work area, pulled in by a small margin so the cat
/// does not sit under the taskbar or off the edge.
fn home_position(app: &AppHandle) -> (i32, i32) {
    let Some(win) = app.get_webview_window("main") else {
        return (0, 0);
    };
    let sf = win.scale_factor().unwrap_or(1.0).max(0.5);
    let w = (BASE_W * current(app).scale * sf) as i32;
    let h = (BASE_H * current(app).scale * sf) as i32;
    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten());
    match monitor {
        Some(mon) => {
            let p = mon.position();
            let size = mon.size();
            let margin = (TASKBAR_MARGIN_LOGICAL * sf) as i32;
            (
                p.x + size.width as i32 - w - (16.0 * sf) as i32,
                (p.y + size.height as i32 - h - margin).max(p.y),
            )
        }
        None => (0, 0),
    }
}

/// The panel's range input bounds scale to 0.30..1.60, but settings.json is
/// user-editable and a NaN there would reach `set_size` as garbage, so every
/// value that sizes the window passes through here first.
fn clamped_scale(v: f64) -> f64 {
    if v.is_finite() {
        v.clamp(SCALE_MIN, SCALE_MAX)
    } else {
        0.65
    }
}

fn apply_window_flags(app: &AppHandle, s: &Settings) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let _ = win.set_always_on_top(s.always_on_top);
    let _ = win.set_size(LogicalSize::new(
        BASE_W * clamped_scale(s.scale),
        BASE_H * clamped_scale(s.scale),
    ));
    // After the resize: the resync reads the window rect, so it has to see the new one.
    input::set_click_through_lock(app, s.click_through);
    if let Some(panel) = app.get_webview_window(PANEL_LABEL) {
        let _ = panel.set_always_on_top(s.always_on_top);
    }
}

fn apply_settings(app: &AppHandle, settings: Settings) {
    // Store first: the cursor polling thread reads this lock every tick, so it must see the new
    // flags before the emit lands. `Settings` lost `Copy` when the decoration maps arrived.
    *app.state::<AppState>().settings.lock().unwrap() = settings.clone();
    input::set_paused(settings.paused);
    apply_window_flags(app, &settings);
    write_settings(app, &settings);
    let _ = app.emit_to("main", "pet-settings", &settings);
}

/// kurocat lib.rs:2343: the secondary panel takes the work area's height minus a 24px
/// margin, clamped to 360..608 logical px, and scrolls whatever does not fit.
fn panel_height(app: &AppHandle) -> f64 {
    let Some(win) = app.get_webview_window("main") else {
        return PANEL_H_MAX;
    };
    let sf = win.scale_factor().unwrap_or(1.0).max(0.5);
    let work_h = match win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten())
    {
        Some(mon) => mon.size().height as f64 - (TASKBAR_MARGIN_LOGICAL * sf).round(),
        None => 1030.0 * sf,
    };
    ((work_h / sf) - 24.0).clamp(PANEL_H_MIN, PANEL_H_MAX)
}

/// Showing the panel is the only place a second WebView2 gets created, and on
/// Windows that call deadlocks the tao event loop when it runs on the UI
/// thread. Every caller must therefore reach it from an async context.
/// KuroCat lib.rs:2208 compute_side_menu_pos: prefers LEFT of the pet (which sits
/// at the bottom-right by default), then RIGHT, then ABOVE, bottom-aligned with the
/// pet and clamped inside the monitor work area. All math in physical pixels.
fn panel_position(app: &AppHandle, panel_h: f64) -> (i32, i32) {
    const GAP_LOGICAL: f64 = 10.0;
    const PAD_LOGICAL: f64 = 10.0;
    let Some(win) = app.get_webview_window("main") else {
        return (0, 0);
    };
    let sf = win.scale_factor().unwrap_or(1.0).max(0.5);
    let (px, py, pw, ph) = match (win.outer_position(), win.outer_size()) {
        (Ok(p), Ok(s)) => (p.x, p.y, s.width as i32, s.height as i32),
        _ => return (0, 0),
    };
    let (wx, wy, ww, wh) = match win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten())
    {
        Some(mon) => {
            let mp = mon.position();
            let ms = mon.size();
            let taskbar = (TASKBAR_MARGIN_LOGICAL * sf).round() as i32;
            (
                mp.x,
                mp.y,
                ms.width as i32,
                (ms.height as i32 - taskbar).max(320),
            )
        }
        None => (
            0,
            0,
            (1920.0 * sf).round() as i32,
            (1030.0 * sf).round() as i32,
        ),
    };
    let mw = (PANEL_W * sf).round() as i32;
    let mh = (panel_h * sf).round() as i32;
    let gap = (GAP_LOGICAL * sf).round() as i32;
    let pad = (PAD_LOGICAL * sf).round() as i32;
    let min_x = wx + pad;
    let max_x = (wx + ww - mw - pad).max(min_x);
    let min_y = wy + pad;
    let max_y = (wy + wh - mh - pad).max(min_y);

    let space_left = (px - gap) - min_x;
    let space_right = (wx + ww - pad) - (px + pw + gap);
    if space_left >= mw {
        let mx = px - mw - gap;
        let my = (py + ph - mh).clamp(min_y, max_y);
        return (mx.clamp(min_x, max_x), my);
    }
    if space_right >= mw {
        let mx = px + pw + gap;
        let my = (py + ph - mh).clamp(min_y, max_y);
        return (mx.clamp(min_x, max_x), my);
    }
    let space_above = (py - gap) - min_y;
    if space_above >= mh {
        let mx = (px + (pw - mw) / 2).clamp(min_x, max_x);
        let my = (py - mh - gap).clamp(min_y, max_y);
        return (mx, my);
    }
    let mx = if space_left >= space_right { min_x } else { max_x };
    let my = (py + ph - mh).clamp(min_y, max_y);
    (mx, my)
}

async fn open_panel(app: &AppHandle) {
    let h = panel_height(app);
    if let Some(existing) = app.get_webview_window(PANEL_LABEL) {
        // The pet may have moved, and the panel may have ended up on another
        // monitor, since the last open; re-size then re-place beside the pet.
        let (mx, my) = panel_position(app, h);
        let _ = existing.set_size(LogicalSize::new(PANEL_W, h));
        let _ = existing.set_position(PhysicalPosition::new(mx, my));
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let flag = app.state::<AppState>().panel_creating.clone();
    if flag
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }
    let _guard = CreatingGuard(flag);

    // Another call may have finished building between the check above and the flag.
    if let Some(existing) = app.get_webview_window(PANEL_LABEL) {
        let (mx, my) = panel_position(app, h);
        let _ = existing.set_position(PhysicalPosition::new(mx, my));
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let s = current(app);
    let Ok(panel) = WebviewWindowBuilder::new(
        app,
        PANEL_LABEL,
        WebviewUrl::App("panel.html".into()),
    )
    .title("moyucat 设置")
    .inner_size(PANEL_W, h)
    .resizable(false)
    .decorations(false)
    .always_on_top(s.always_on_top)
    // kurocat lib.rs:2723: the panel is a secondary window; without this Windows
    // adds a taskbar button for it even though the main pet window skips one.
    .skip_taskbar(true)
    // Built hidden, placed beside the pet, shown last — kurocat lib.rs:2721 +
    // 2824-2841. Showing at the OS default spot first is the top-left flash.
    .visible(false)
    .additional_browser_args(BROWSER_ARGS)
    .build() else {
        return;
    };

    let (mx, my) = panel_position(app, h);
    let _ = panel.set_position(PhysicalPosition::new(mx, my));
    let _ = panel.show();
    let _ = panel.set_focus();
}

#[tauri::command]
fn get_settings(state: tauri::State<AppState>) -> Settings {
    state.settings.lock().unwrap().clone()
}

#[tauri::command]
fn set_settings(app: AppHandle, settings: Settings) {
    let prev = current(&app);
    let mut s = settings;
    s.scale = clamped_scale(s.scale);
    // Position is owned by save_position/go_home/anchor_resize, never by the
    // panel's payload copy, which is stale by the time a checkbox commits.
    s.x = prev.x;
    s.y = prev.y;
    if (s.scale - prev.scale).abs() > f64::EPSILON {
        if let Some((nx, ny)) = anchor_resize(&app, s.scale) {
            s.x = nx;
            s.y = ny;
        }
    }
    apply_settings(&app, s);
}

/// Resizes the main window keeping its bottom-right corner fixed (kurocat's
/// resize_window_anchored_bottom_right) so the pet grows in place instead of
/// drifting down-right, and returns the anchored spot for persistence.
fn anchor_resize(app: &AppHandle, scale: f64) -> Option<(i32, i32)> {
    let win = app.get_webview_window("main")?;
    let pos = win.outer_position().ok()?;
    let old_size = win.outer_size().ok()?;
    let _ = win.set_size(LogicalSize::new(BASE_W * scale, BASE_H * scale));
    let new_size = win.outer_size().ok()?;
    if new_size == old_size {
        return None;
    }
    let nx = pos.x + old_size.width as i32 - new_size.width as i32;
    let ny = pos.y + old_size.height as i32 - new_size.height as i32;
    let _ = win.set_position(PhysicalPosition::new(nx, ny));
    Some((nx, ny))
}

/// Panel slider drag: forward scale/opacity to the pet window for a live local
/// preview. Nothing is persisted and the native window is not resized.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PreviewPayload {
    scale: f64,
    opacity: f64,
    kb_tilt: f64,
    kb_facing: Facing,
    decorations: Decorations,
}

#[tauri::command]
fn preview_settings(
    app: AppHandle,
    scale: f64,
    opacity: f64,
    kb_tilt: f64,
    kb_facing: Facing,
    decorations: Decorations,
) {
    let _ = app.emit_to(
        "main",
        "pet-preview",
        PreviewPayload {
            scale: clamped_scale(scale),
            opacity,
            kb_tilt,
            kb_facing,
            decorations,
        },
    );
}

/// Called by the renderer when a drag ends, so the pet is where the user left it
/// after the next start.
#[tauri::command]
fn save_position(app: AppHandle, window: WebviewWindow) {
    let Ok(pos) = window.outer_position() else {
        return;
    };
    let mut s = current(&app);
    if s.x != pos.x || s.y != pos.y {
        s.x = pos.x;
        s.y = pos.y;
        *app.state::<AppState>().settings.lock().unwrap() = s.clone();
        write_settings(&app, &s);
    }
}

#[tauri::command]
async fn show_panel(app: AppHandle) {
    open_panel(&app).await;
}

#[tauri::command]
fn go_home(app: AppHandle) {
    let mut s = current(&app);
    let (x, y) = home_position(&app);
    s.x = x;
    s.y = y;
    apply_settings(&app, s);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState {
            settings: Mutex::new(Settings::default()),
            panel_creating: Arc::new(AtomicBool::new(false)),
        })
        .on_window_event(|window, event| {
            // Popup semantics: losing focus to any focusable window (other apps,
            // desktop, taskbar) hides the panel. Clicks on the pet itself cannot
            // blur it since the pet never takes focus — the input hook's
            // PanelProbe covers those.
            if let WindowEvent::Focused(false) = event {
                if window.label() == PANEL_LABEL {
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let mut settings = load_settings(&handle);
            // Normalize once at the boundary so every later `current()` reader
            // (home_position, panel placement, the renderer payload) sees the
            // same scale that sizes the window.
            settings.scale = clamped_scale(settings.scale);
            *handle.state::<AppState>().settings.lock().unwrap() = settings.clone();

            if let Some(win) = handle.get_webview_window("main") {
                // Never steals foreground, so clicking the cat does not
                // interrupt whatever the user is working in.
                let _ = win.set_focusable(false);
                apply_window_flags(&handle, &settings);
                let (x, y) = if settings.x >= 0 && settings.y >= 0 {
                    (settings.x, settings.y)
                } else {
                    home_position(&handle)
                };
                let _ = win.set_position(PhysicalPosition::new(x, y));
            }

            input::start(handle.clone());

            // `tauri icon` emits no tray-specific asset, and Windows sizes the
            // tray at 32px, so the manifest's 32px icon is reused here.
            let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;
            TrayIconBuilder::with_id("tray")
                .icon(icon)
                .tooltip("moyucat")
                .on_tray_icon_event(|tray, event| {
                    // TrayIconEvent is #[non_exhaustive], so the catch-all arm
                    // is required rather than optional.
                    match event {
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } => {
                            let app = tray.app_handle().clone();
                            tauri::async_runtime::spawn(async move {
                                if let Some(win) = app.get_webview_window("main") {
                                    if win.is_visible().unwrap_or(false) {
                                        let _ = win.hide();
                                    } else {
                                        let _ = win.show();
                                    }
                                }
                            });
                        }
                        TrayIconEvent::Click {
                            button: MouseButton::Right,
                            button_state: MouseButtonState::Up,
                            ..
                        } => {
                            let app = tray.app_handle().clone();
                            tauri::async_runtime::spawn(async move {
                                open_panel(&app).await;
                            });
                        }
                        _ => {}
                    }
                })
                .build(&handle)?;

            let _ = handle.emit_to("main", "pet-settings", &settings);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_settings,
            preview_settings,
            save_position,
            show_panel,
            go_home,
            quit
        ])
        .build(tauri::generate_context!())
        .expect("failed to build moyucat")
        .run(|_app, _event| {});
}

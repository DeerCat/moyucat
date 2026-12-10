use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicI64, AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const CHANNEL_CAP: usize = 256;
/// Mouse-move events are dropped unless the cursor moved more than this many
/// pixels and at least this many milliseconds since the last one we forwarded.
const MOUSE_MIN_PX: i32 = 2;
const MOUSE_MIN_MS: i64 = 30;

#[derive(Clone, Serialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum InputEvent {
    KeyDown { vk: u32, scan: u32, repeat: bool },
    KeyUp { vk: u32 },
    MouseDown { button: &'static str },
    MouseUp { button: &'static str },
    /// `nx/ny` is normalised over the whole virtual screen; `rx/ry` is normalised over the pet
    /// window and filled in by the dispatcher, which is the thread that owns window access. The
    /// 0.5 seed means "cursor dead centre" if a rect has never been read.
    MouseMove {
        x: i32,
        y: i32,
        nx: f32,
        ny: f32,
        rx: f32,
        ry: f32,
    },
    MouseWheel { delta: i32, horizontal: bool },
    /// Never forwarded to the webview: consumed by the dispatcher to dismiss
    /// the panel when a left click lands outside it.
    PanelProbe { x: i32, y: i32 },
}

static SENDER: OnceLock<SyncSender<InputEvent>> = OnceLock::new();
static PAUSED: AtomicBool = AtomicBool::new(false);
/// VK 0..255 as a bitmap, used to tell a fresh press from an auto-repeat.
static HELD: [AtomicU64; 4] = [
    AtomicU64::new(0),
    AtomicU64::new(0),
    AtomicU64::new(0),
    AtomicU64::new(0),
];
static LAST_MOVE_MS: AtomicI64 = AtomicI64::new(0);
static LAST_MOVE_X: AtomicI32 = AtomicI32::new(0);
static LAST_MOVE_Y: AtomicI32 = AtomicI32::new(0);
static VS_X: AtomicI32 = AtomicI32::new(0);
static VS_Y: AtomicI32 = AtomicI32::new(0);
static VS_W: AtomicI32 = AtomicI32::new(1);
static VS_H: AtomicI32 = AtomicI32::new(1);

#[inline]
fn push(ev: InputEvent) {
    if PAUSED.load(Ordering::Relaxed) {
        return;
    }
    if let Some(tx) = SENDER.get() {
        // Bounded and non-blocking: a slow webview must never stall the hook
        // callback, or Windows starts dropping every low-level hook in the chain.
        let _ = tx.try_send(ev);
    }
}

#[cfg(windows)]
fn clear_held_keys() {
    for slot in HELD.iter() {
        slot.store(0, Ordering::Relaxed);
    }
}

#[cfg(windows)]
fn refresh_virtual_screen() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN,
        SM_YVIRTUALSCREEN,
    };
    unsafe {
        VS_X.store(GetSystemMetrics(SM_XVIRTUALSCREEN), Ordering::Relaxed);
        VS_Y.store(GetSystemMetrics(SM_YVIRTUALSCREEN), Ordering::Relaxed);
        VS_W.store(GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1), Ordering::Relaxed);
        VS_H.store(GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1), Ordering::Relaxed);
    }
}

#[cfg(windows)]
unsafe extern "system" fn keyboard_proc(code: i32, wparam: usize, lparam: isize) -> isize {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, KBDLLHOOKSTRUCT, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
    };

    if code >= 0 {
        let kb = &*(lparam as *const KBDLLHOOKSTRUCT);
        let msg = wparam as u32;
        if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
            let vk = kb.vkCode & 0xFF;
            let bit = 1u64 << (vk & 63);
            let was_held = (HELD[((vk >> 6) & 3) as usize].fetch_or(bit, Ordering::Relaxed) & bit) != 0;
            push(InputEvent::KeyDown {
                vk,
                scan: kb.scanCode,
                repeat: was_held,
            });
        } else if msg == WM_KEYUP || msg == WM_SYSKEYUP {
            let vk = kb.vkCode & 0xFF;
            HELD[((vk >> 6) & 3) as usize].fetch_and(!(1u64 << (vk & 63)), Ordering::Relaxed);
            push(InputEvent::KeyUp { vk });
        }
    }

    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

#[cfg(windows)]
unsafe extern "system" fn mouse_proc(code: i32, wparam: usize, lparam: isize) -> isize {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, MSLLHOOKSTRUCT, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN,
        WM_MBUTTONUP, WM_MOUSEHWHEEL, WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_RBUTTONDOWN, WM_RBUTTONUP,
        WM_XBUTTONDOWN, WM_XBUTTONUP,
    };

    if code >= 0 {
        let ms = &*(lparam as *const MSLLHOOKSTRUCT);
        match wparam as u32 {
            WM_MOUSEMOVE => {
                let last_x = LAST_MOVE_X.load(Ordering::Relaxed);
                let last_y = LAST_MOVE_Y.load(Ordering::Relaxed);
                let elapsed = (ms.time as i64).wrapping_sub(LAST_MOVE_MS.load(Ordering::Relaxed));
                if (ms.pt.x - last_x)
                    .abs()
                    .max((ms.pt.y - last_y).abs())
                    >= MOUSE_MIN_PX
                    && elapsed >= MOUSE_MIN_MS
                {
                    LAST_MOVE_MS.store(ms.time as i64, Ordering::Relaxed);
                    LAST_MOVE_X.store(ms.pt.x, Ordering::Relaxed);
                    LAST_MOVE_Y.store(ms.pt.y, Ordering::Relaxed);

                    if ms.pt.x < VS_X.load(Ordering::Relaxed)
                        || ms.pt.x >= VS_X.load(Ordering::Relaxed) + VS_W.load(Ordering::Relaxed)
                    {
                        // A monitor was added, removed or resized.
                        refresh_virtual_screen();
                    }
                    let w = VS_W.load(Ordering::Relaxed) as f32;
                    let h = VS_H.load(Ordering::Relaxed) as f32;
                    push(InputEvent::MouseMove {
                        x: ms.pt.x,
                        y: ms.pt.y,
                        nx: ((ms.pt.x - VS_X.load(Ordering::Relaxed)) as f32 / w).clamp(0.0, 1.0),
                        ny: ((ms.pt.y - VS_Y.load(Ordering::Relaxed)) as f32 / h).clamp(0.0, 1.0),
                        rx: 0.5,
                        ry: 0.5,
                    });
                }
            }
            WM_LBUTTONDOWN => {
                push(InputEvent::MouseDown { button: "left" });
                // Panel dismissal has to work while the pet is paused too, so
                // the probe bypasses the pause gate. Consumed in Rust only.
                if let Some(tx) = SENDER.get() {
                    let _ = tx.try_send(InputEvent::PanelProbe {
                        x: ms.pt.x,
                        y: ms.pt.y,
                    });
                }
            }
            WM_LBUTTONUP => push(InputEvent::MouseUp { button: "left" }),
            WM_RBUTTONDOWN => push(InputEvent::MouseDown { button: "right" }),
            WM_RBUTTONUP => push(InputEvent::MouseUp { button: "right" }),
            WM_MBUTTONDOWN => push(InputEvent::MouseDown { button: "middle" }),
            WM_MBUTTONUP => push(InputEvent::MouseUp { button: "middle" }),
            WM_XBUTTONDOWN => push(InputEvent::MouseDown { button: "x1" }),
            WM_XBUTTONUP => push(InputEvent::MouseUp { button: "x1" }),
            // The notch delta lives in the high word of mouseData, not in the low
            // word the hooks use for X button ids.
            WM_MOUSEWHEEL | WM_MOUSEHWHEEL => push(InputEvent::MouseWheel {
                delta: (((ms.mouseData >> 16) & 0xffff) as u16) as i16 as i32,
                horizontal: wparam as u32 == WM_MOUSEHWHEEL,
            }),
            _ => {}
        }
    }

    CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
}

/// Low-level hooks only fire while the thread that installed them pumps messages,
/// so this runs its own loop instead of relying on Tauri's event loop. Keeping the
/// callback free of IPC, locks and allocations is what holds it under
/// LowLevelHooksTimeout.
#[cfg(windows)]
fn hook_thread() {
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, GetMessageW, PeekMessageW, SetWindowsHookExW, UnhookWindowsHookEx, MSG,
        PM_NOREMOVE, WH_KEYBOARD_LL, WH_MOUSE_LL,
    };

    refresh_virtual_screen();
    clear_held_keys();

    unsafe {
        let mut init_msg: MSG = std::mem::zeroed();
        PeekMessageW(&mut init_msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);

        let hmod = GetModuleHandleW(std::ptr::null());
        let kb_hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), hmod, 0);
        let ms_hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), hmod, 0);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            DispatchMessageW(&msg);
        }

        if !kb_hook.is_null() {
            UnhookWindowsHookEx(kb_hook);
        }
        if !ms_hook.is_null() {
            UnhookWindowsHookEx(ms_hook);
        }
    }
}

/// Left click outside the panel bounds hides it (kurocat dismisses his menu the
/// same way). It hides instead of closing: destroying the WebView2 mid-gesture
/// churns focus/capture and aborts the pet window's modal drag loop, so a
/// press-then-drag on the pet while the panel is open would silently fail.
fn dismiss_panel_outside(app: &AppHandle, x: i32, y: i32) {
    use tauri::Manager;
    let Some(panel) = app.get_webview_window(crate::PANEL_LABEL) else {
        return;
    };
    if !panel.is_visible().unwrap_or(false) {
        return;
    }
    let (Ok(pos), Ok(size)) = (panel.outer_position(), panel.outer_size()) else {
        return;
    };
    if x < pos.x
        || x >= pos.x + size.width as i32
        || y < pos.y
        || y >= pos.y + size.height as i32
    {
        let _ = panel.hide();
    }
}

/// Pet window rect in physical pixels, for the window-relative half of the cursor report.
fn pet_rect(app: &AppHandle) -> Option<(i32, i32, f32, f32)> {
    use tauri::Manager;
    let win = app.get_webview_window("main")?;
    let pos = win.outer_position().ok()?;
    let size = win.outer_size().ok()?;
    if size.width < 1 || size.height < 1 {
        return None;
    }
    Some((pos.x, pos.y, size.width as f32, size.height as f32))
}

fn dispatcher_thread(app: AppHandle, rx: std::sync::mpsc::Receiver<InputEvent>) {
    let mut rect: Option<(i32, i32, f32, f32)> = None;
    let mut rect_at = Instant::now();
    while let Ok(mut ev) = rx.recv() {
        if let InputEvent::PanelProbe { x, y } = ev {
            dismiss_panel_outside(&app, x, y);
            continue;
        }
        if let InputEvent::MouseMove {
            x,
            y,
            rx: rel_x,
            ry: rel_y,
            ..
        } = &mut ev
        {
            // Dragging the pet moves the window under the cursor, so the cache stays short.
            if rect.is_none() || rect_at.elapsed() >= Duration::from_millis(120) {
                rect = pet_rect(&app).or(rect);
                rect_at = Instant::now();
            }
            if let Some((left, top, w, h)) = rect {
                *rel_x = (*x - left) as f32 / w;
                *rel_y = (*y - top) as f32 / h;
            }
        }
        let _ = app.emit_to("main", "pet-input", &ev);
    }
}

pub fn start(app: AppHandle) {
    let (tx, rx) = sync_channel(CHANNEL_CAP);
    if SENDER.set(tx).is_err() {
        return;
    }

    #[cfg(windows)]
    std::thread::Builder::new()
        .name("pet-hook".into())
        .spawn(hook_thread)
        .ok();

    std::thread::spawn(move || dispatcher_thread(app, rx));
}

pub fn set_paused(paused: bool) {
    PAUSED.store(paused, Ordering::Relaxed);
    #[cfg(windows)]
    clear_held_keys();
}

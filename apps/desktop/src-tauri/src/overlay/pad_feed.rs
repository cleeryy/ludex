//! The controllers, in the W3C standard layout, for Ludex's own web views.
//!
//! A web view does not always hand a pad over whole. WebKitGTK forwards only
//! the buttons and axes it can name: on a pad the system has no mapping for,
//! the sticks and the face buttons arrive while the d-pad (a hat) and the
//! analog triggers never do. The floating overlay is worse off: it may never
//! receive the focus a web view wants before it reports a pad at all.
//!
//! The listener thread already reads every controller through `gilrs`, so it
//! also publishes what it reads. One `pad://state` event carries every pad in
//! the standard layout and names the one window allowed to act on it:
//!
//! - the floating overlay while it is open (it draws above a game that still
//!   owns the focus);
//! - otherwise the main window, while it has the system focus;
//! - otherwise nobody: the pad is being used to play.
//!
//! The web merges these frames with what its own Gamepad API reports
//! (`apps/web/src/lib/native-pad.ts`). Both are levels, never events, so a
//! button seen twice is still one button.

use std::sync::atomic::{AtomicU8, Ordering};
use std::time::{Duration, Instant};

use gilrs::{Axis, Button, Gilrs};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::overlay::{OverlayPresentation, OVERLAY_LABEL};
use crate::state::AppState;

pub const PAD_STATE_EVENT: &str = "pad://state";
pub const MAIN_LABEL: &str = "main";

/// Buttons in a standard gamepad (the seventeenth is Guide/Home).
pub const STANDARD_BUTTONS: usize = 17;
pub const STANDARD_AXES: usize = 4;

/// Frames are coalesced to this interval: a stick reports far faster than a
/// screen redraws, and every frame crosses the IPC bridge.
pub const MIN_FRAME_INTERVAL: Duration = Duration::from_millis(8);

/// A hat or a trigger reported as an axis counts as pressed past this.
const AXIS_AS_BUTTON: f32 = 0.5;

/// One controller in the standard layout.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PadSnapshot {
    pub index: usize,
    /// Shaped like a browser's `Gamepad.id`, so the web recognises the family.
    pub id: String,
    pub buttons: [f32; STANDARD_BUTTONS],
    pub axes: [f32; STANDARD_AXES],
}

/// What the web views receive.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PadFrame {
    /// Label of the window that may act on this frame; empty for nobody.
    pub target: String,
    pub pads: Vec<PadSnapshot>,
}

impl PadFrame {
    /// The pad belongs to no Ludex window: it is being used to play.
    pub fn nobody() -> Self {
        Self {
            target: String::new(),
            pads: Vec::new(),
        }
    }
}

/// Every button of the standard layout, in its W3C order.
///
/// `gilrs` names the bumpers `LeftTrigger`/`RightTrigger` and the analog
/// triggers `LeftTrigger2`/`RightTrigger2`.
pub const STANDARD_SOURCE_BUTTONS: [Button; STANDARD_BUTTONS] = [
    Button::South,
    Button::East,
    Button::West,
    Button::North,
    Button::LeftTrigger,
    Button::RightTrigger,
    Button::LeftTrigger2,
    Button::RightTrigger2,
    Button::Select,
    Button::Start,
    Button::LeftThumb,
    Button::RightThumb,
    Button::DPadUp,
    Button::DPadDown,
    Button::DPadLeft,
    Button::DPadRight,
    Button::Mode,
];

/// A pad as the driver reports it, before it is laid out. Kept as plain
/// numbers so the layout rules are tested without hardware.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct RawPad {
    /// Button values by standard index, 0..1.
    pub buttons: [f32; STANDARD_BUTTONS],
    /// Sticks as `gilrs` reports them: right and **up** are positive.
    pub left: (f32, f32),
    pub right: (f32, f32),
    /// A d-pad that reports as two axes instead of four buttons.
    pub dpad: (f32, f32),
    /// Triggers that report as axes (`LeftZ`/`RightZ`) instead of buttons.
    pub trigger_axes: (f32, f32),
}

fn clamp_unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

fn clamp_axis(value: f32) -> f32 {
    if value.is_finite() {
        // Two decimals: enough for navigation, and it keeps sensor noise from
        // producing a new frame every millisecond.
        (value.clamp(-1.0, 1.0) * 100.0).round() / 100.0
    } else {
        0.0
    }
}

/// Lays a raw reading out as a standard gamepad.
pub fn standard_layout(raw: &RawPad) -> ([f32; STANDARD_BUTTONS], [f32; STANDARD_AXES]) {
    let mut buttons = [0.0f32; STANDARD_BUTTONS];
    for (slot, value) in buttons.iter_mut().zip(raw.buttons.iter()) {
        *slot = (clamp_unit(*value) * 100.0).round() / 100.0;
    }
    // A hat reported as axes is still a d-pad. Up is positive in `gilrs`.
    let (dpad_x, dpad_y) = raw.dpad;
    if dpad_y >= AXIS_AS_BUTTON {
        buttons[12] = 1.0;
    }
    if dpad_y <= -AXIS_AS_BUTTON {
        buttons[13] = 1.0;
    }
    if dpad_x <= -AXIS_AS_BUTTON {
        buttons[14] = 1.0;
    }
    if dpad_x >= AXIS_AS_BUTTON {
        buttons[15] = 1.0;
    }
    // Triggers reported as axes: only the positive half is a pull (an axis
    // that rests at -1 is at rest, not half pressed).
    let (left_trigger, right_trigger) = raw.trigger_axes;
    buttons[6] = buttons[6].max((clamp_unit(left_trigger) * 100.0).round() / 100.0);
    buttons[7] = buttons[7].max((clamp_unit(right_trigger) * 100.0).round() / 100.0);

    // The web's sticks point down and right; `gilrs` points up and right.
    let axes = [
        clamp_axis(raw.left.0),
        clamp_axis(-raw.left.1),
        clamp_axis(raw.right.0),
        clamp_axis(-raw.right.1),
    ];
    (buttons, axes)
}

/// A browser-shaped id: `Name (STANDARD GAMEPAD Vendor: 045e Product: 028e)`.
pub fn browser_style_id(name: &str, vendor: Option<u16>, product: Option<u16>) -> String {
    let name = name.trim();
    let name = if name.is_empty() { "Controller" } else { name };
    match (vendor, product) {
        (Some(vendor), Some(product)) => {
            format!("{name} (STANDARD GAMEPAD Vendor: {vendor:04x} Product: {product:04x})")
        }
        _ => format!("{name} (STANDARD GAMEPAD)"),
    }
}

/// The one window that may act on the pad right now.
///
/// The floating overlay wins while it is up, focused or not: it is drawn over
/// a game that may never give the focus away. The main window only reads the
/// pad while it has the focus, so playing a game never navigates Ludex.
pub fn frame_target(overlay_window_open: bool, main_focused: bool) -> &'static str {
    if overlay_window_open {
        OVERLAY_LABEL
    } else if main_focused {
        MAIN_LABEL
    } else {
        ""
    }
}

/* ------------------------------ window focus ------------------------------ */

const FOCUS_UNKNOWN: u8 = 0;
const FOCUS_YES: u8 = 1;
const FOCUS_NO: u8 = 2;

static MAIN_FOCUS: AtomicU8 = AtomicU8::new(FOCUS_UNKNOWN);

/// Called from the window event hook: a window gained or lost the focus.
///
/// Losing it is published at once instead of on the listener's next turn: the
/// thread may be asleep for most of a second, and for that long the main
/// window would still believe the pad is its own while a game is being played.
pub fn note_window_focus(app: &AppHandle, label: &str, focused: bool) {
    if label != MAIN_LABEL {
        return;
    }
    MAIN_FOCUS.store(
        if focused { FOCUS_YES } else { FOCUS_NO },
        Ordering::Relaxed,
    );
    if !focused {
        let _ = app.emit(PAD_STATE_EVENT, PadFrame::nobody());
    }
}

fn main_focused(app: &AppHandle) -> bool {
    match MAIN_FOCUS.load(Ordering::Relaxed) {
        FOCUS_YES => true,
        FOCUS_NO => false,
        _ => {
            // No focus event yet (the window was focused before the hook ran):
            // ask once, then trust the events.
            let focused = app
                .get_webview_window(MAIN_LABEL)
                .map(|window| window.is_focused().unwrap_or(false))
                .unwrap_or(false);
            MAIN_FOCUS.store(
                if focused { FOCUS_YES } else { FOCUS_NO },
                Ordering::Relaxed,
            );
            focused
        }
    }
}

/* -------------------------------- the feed -------------------------------- */

fn read_pads(gilrs: &Gilrs) -> Vec<PadSnapshot> {
    let mut pads: Vec<PadSnapshot> = gilrs
        .gamepads()
        .filter(|(_, gamepad)| gamepad.is_connected())
        .map(|(id, gamepad)| {
            let mut raw = RawPad::default();
            for (index, button) in STANDARD_SOURCE_BUTTONS.iter().enumerate() {
                let analog = gamepad
                    .button_data(*button)
                    .map(|data| data.value())
                    .unwrap_or(0.0);
                raw.buttons[index] = if gamepad.is_pressed(*button) {
                    analog.max(1.0)
                } else {
                    analog
                };
            }
            raw.left = (
                gamepad.value(Axis::LeftStickX),
                gamepad.value(Axis::LeftStickY),
            );
            raw.right = (
                gamepad.value(Axis::RightStickX),
                gamepad.value(Axis::RightStickY),
            );
            raw.dpad = (gamepad.value(Axis::DPadX), gamepad.value(Axis::DPadY));
            raw.trigger_axes = (gamepad.value(Axis::LeftZ), gamepad.value(Axis::RightZ));
            let (buttons, axes) = standard_layout(&raw);
            PadSnapshot {
                index: usize::from(id),
                id: browser_style_id(gamepad.name(), gamepad.vendor_id(), gamepad.product_id()),
                buttons,
                axes,
            }
        })
        .collect();
    pads.sort_by_key(|pad| pad.index);
    pads
}

/// Publishes pad frames from the listener thread, coalesced and de-duplicated.
pub struct PadFeed {
    last: Option<PadFrame>,
    last_emit: Instant,
    dirty: bool,
}

impl Default for PadFeed {
    fn default() -> Self {
        Self {
            last: None,
            last_emit: Instant::now() - MIN_FRAME_INTERVAL,
            dirty: true,
        }
    }
}

impl PadFeed {
    /// A controller event arrived: the next flush has something to say.
    pub fn mark_dirty(&mut self) {
        self.dirty = true;
    }

    /// How long the listener may block before a held-back frame is due.
    pub fn wait_hint(&self, idle: Duration) -> Duration {
        if !self.dirty {
            return idle;
        }
        MIN_FRAME_INTERVAL
            .saturating_sub(self.last_emit.elapsed())
            .max(Duration::from_millis(1))
            .min(idle)
    }

    /// Sends the current state when it changed and the interval allows it.
    pub fn flush(&mut self, app: &AppHandle, gilrs: &Gilrs) {
        if !self.dirty || self.last_emit.elapsed() < MIN_FRAME_INTERVAL {
            return;
        }
        self.dirty = false;
        let state = app.state::<AppState>();
        let overlay_window_open =
            state.overlay.is_open() && state.overlay.presentation() == OverlayPresentation::Window;
        let target = frame_target(overlay_window_open, main_focused(app));
        let frame = PadFrame {
            target: target.to_string(),
            // Nobody may act: do not even describe the pad.
            pads: if target.is_empty() {
                Vec::new()
            } else {
                read_pads(gilrs)
            },
        };
        if self.last.as_ref() == Some(&frame) {
            return;
        }
        self.last_emit = Instant::now();
        if let Err(error) = app.emit(PAD_STATE_EVENT, &frame) {
            tracing::debug!(error = %error, "could not publish the controller state");
        }
        self.last = Some(frame);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_source_buttons_follow_the_w3c_order() {
        let at = |button: Button| STANDARD_SOURCE_BUTTONS.iter().position(|b| *b == button);
        assert_eq!(at(Button::South), Some(0));
        assert_eq!(at(Button::East), Some(1));
        assert_eq!(at(Button::West), Some(2));
        assert_eq!(at(Button::North), Some(3));
        // Bumpers and analog triggers must not trade places: `gilrs` calls the
        // bumpers "triggers".
        assert_eq!(at(Button::LeftTrigger), Some(4));
        assert_eq!(at(Button::RightTrigger), Some(5));
        assert_eq!(at(Button::LeftTrigger2), Some(6));
        assert_eq!(at(Button::RightTrigger2), Some(7));
        assert_eq!(at(Button::Select), Some(8));
        assert_eq!(at(Button::Start), Some(9));
        assert_eq!(at(Button::DPadUp), Some(12));
        assert_eq!(at(Button::DPadDown), Some(13));
        assert_eq!(at(Button::DPadLeft), Some(14));
        assert_eq!(at(Button::DPadRight), Some(15));
        assert_eq!(at(Button::Mode), Some(16));
        // No button appears twice.
        for (index, button) in STANDARD_SOURCE_BUTTONS.iter().enumerate() {
            assert_eq!(at(*button), Some(index), "{button:?}");
        }
    }

    #[test]
    fn a_hat_reported_as_axes_is_a_dpad() {
        let mut raw = RawPad {
            dpad: (-1.0, 1.0),
            ..RawPad::default()
        };
        let (buttons, _) = standard_layout(&raw);
        assert_eq!(buttons[12], 1.0, "up");
        assert_eq!(buttons[13], 0.0, "down");
        assert_eq!(buttons[14], 1.0, "left");
        assert_eq!(buttons[15], 0.0, "right");

        raw.dpad = (1.0, -1.0);
        let (buttons, _) = standard_layout(&raw);
        assert_eq!(buttons[13], 1.0, "down");
        assert_eq!(buttons[15], 1.0, "right");
        assert_eq!(buttons[12], 0.0);
        assert_eq!(buttons[14], 0.0);
    }

    #[test]
    fn a_dpad_reported_as_buttons_stays_as_it_is() {
        let mut raw = RawPad::default();
        raw.buttons[13] = 1.0;
        let (buttons, _) = standard_layout(&raw);
        assert_eq!(buttons[13], 1.0);
        assert_eq!(buttons[12], 0.0);
    }

    #[test]
    fn triggers_keep_their_travel_and_an_axis_at_rest_is_not_a_pull() {
        let mut raw = RawPad::default();
        raw.buttons[6] = 0.42;
        raw.trigger_axes = (-1.0, 0.8);
        let (buttons, _) = standard_layout(&raw);
        assert_eq!(
            buttons[6], 0.42,
            "the button value wins over a resting axis"
        );
        assert_eq!(buttons[7], 0.8, "a trigger that only reports as an axis");
    }

    #[test]
    fn sticks_point_down_and_right_like_the_web() {
        let raw = RawPad {
            left: (0.5, 1.0),
            right: (-0.254, -0.5),
            ..RawPad::default()
        };
        let (_, axes) = standard_layout(&raw);
        assert_eq!(axes, [0.5, -1.0, -0.25, 0.5]);
    }

    #[test]
    fn nonsense_from_a_driver_never_reaches_the_web() {
        let raw = RawPad {
            buttons: [f32::NAN; STANDARD_BUTTONS],
            left: (f32::INFINITY, 4.0),
            ..RawPad::default()
        };
        let (buttons, axes) = standard_layout(&raw);
        assert!(buttons.iter().all(|value| *value == 0.0));
        assert_eq!(axes[0], 0.0);
        assert_eq!(axes[1], -1.0);
    }

    #[test]
    fn the_id_reads_like_a_browser_gamepad_id() {
        assert_eq!(
            browser_style_id("Xbox Wireless Controller", Some(0x045e), Some(0x0b13)),
            "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)"
        );
        assert_eq!(
            browser_style_id("  ", None, None),
            "Controller (STANDARD GAMEPAD)"
        );
    }

    #[test]
    fn only_one_window_may_act_on_the_pad() {
        // The overlay is drawn over a game that keeps the focus.
        assert_eq!(frame_target(true, false), OVERLAY_LABEL);
        assert_eq!(frame_target(true, true), OVERLAY_LABEL);
        assert_eq!(frame_target(false, true), MAIN_LABEL);
        // A game has the focus and no overlay is up: the pad is for playing.
        assert_eq!(frame_target(false, false), "");
    }

    #[test]
    fn a_held_back_frame_shortens_the_wait() {
        let idle = Duration::from_millis(750);
        let mut feed = PadFeed {
            dirty: false,
            ..PadFeed::default()
        };
        assert_eq!(feed.wait_hint(idle), idle);
        feed.mark_dirty();
        feed.last_emit = Instant::now();
        assert!(feed.wait_hint(idle) <= MIN_FRAME_INTERVAL);
        assert!(feed.wait_hint(idle) >= Duration::from_millis(1));
    }
}

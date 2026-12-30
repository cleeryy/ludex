# Controllers and launch order

A racing wheel can be enumerated as game controller 0. Anything that reads the
first controller — SDL, and therefore Wine/Proton's XInput — then binds to the
wheel, and the pad the player is holding never reaches the game. Nothing below
the game is broken: the kernel tags both devices, permissions are fine, and
`evtest` sees the pad. Only the order is wrong.

Ludex makes that order visible and gives each game a preferred controller
([#314](https://github.com/cleeryy/ludex/issues/314)), and can present a single
**virtual** pad to a game that opts in ([#315](https://github.com/cleeryy/ludex/issues/315)).
The virtual pad is Linux-only and needs `/dev/uinput`; the section below covers
the rule and its limits.

## What Ludex reads

The diagnostics are read-only and never open a device:

| Source | Used for |
| --- | --- |
| `/proc/bus/input/devices` | name, `Vendor`/`Product`, `Handlers=` (`eventN`, `jsN`, `mouseN`, `kbd`) |
| `/dev/input/js*` | whether the joystick node still exists (plugged in) |

Every device is classified from its name and handlers:

| Role | Rule |
| --- | --- |
| Mouse | a `mouseN` handler, or "mouse" / "touchpad" / "trackpad" / "pointer" in the name |
| Keyboard | a `kbd` handler, or "keyboard" / "keypad" in the name |
| Wheel | "wheel", "driving force", G27/G29/G920/G923, Fanatec, T150/T300/T500, TMX, "racing" or "pedals" in the name |
| Gamepad | Xbox/X-Box, gamepad, pad, controller, DualSense, DualShock, Joy-Con, 8BitDo, GameSir, Steam Deck, "virtual" |
| Joystick | "joystick", flight stick, HOTAS, throttle |
| Unknown | anything else (power button, video bus…) |

A device is a **joystick** when it has a `jsN` handler, or when it looks like a
wheel/pad/joystick and has an `eventN` handler (`joydev` is not always loaded,
and SDL's udev backend reads evdev). `connected` means the kernel node still
exists: an unplugged device can stay listed in `/proc` for a moment.

`Settings → Profiles → Controllers` lists the joysticks with their role, name,
`vendor:product`, node (`js2`) and connection state, in enumeration order. The
same list, with a selection control, is in a game's **Launch** tab.

## Per-game preferred controller

The game page → **Launch** → **Controllers** chooser offers:

- **Automatic (host order)** — the default, no variable is added;
- any connected joystick with a `vendor:product` pair.

Choosing a pad does **not** hide every other pad. At launch, Ludex re-reads the
device list and hides only the *other connected* joysticks, then names the
chosen one for legacy consumers. A missing preference changes nothing.

The preference is stored in the device settings (`settings.json`,
`gameControllers`, keyed by game id) and never synced to the server: the pair is
a property of this machine's hardware. The overlay and Console mode keep using
every pad — only the launched game's environment changes.

## Environment written at launch

| Variable | When | Value |
| --- | --- | --- |
| `SDL_GAMECONTROLLER_IGNORE_DEVICES` | another connected joystick exists | comma-separated `0xVID/0xPID` pairs (`0x046d/0xc260`) |
| `SDL_GAMEPAD_IGNORE_DEVICES` | same | the same list, for SDL3 runtimes |
| `SDL_JOYSTICK_DEVICE` | the chosen device has a `jsN` node | `/dev/input/js2` |
| `SDL_GAMECONTROLLERCONFIG` | never | left to the player; see *Limits* |

### SDL semantics

- `SDL_GAMECONTROLLER_IGNORE_DEVICES` exists since SDL 2.0.5 and takes a
  comma-separated list of hexadecimal vendor/product pairs in the form
  `0xVID/0xPID`, with no spaces. SDL's game-controller enumeration (and Wine's
  XInput mapping, which uses it) skips a matching device, so the next controller
  becomes index 0.
- `0x0000/0x0000` is SDL's "ignore every game controller" wildcard. Ludex
  never writes it, and refuses to store it as a preference. `0xffff` is a
  per-field wildcard in SDL's parser, so a device whose vendor or product is
  `0000`/`ffff` is shown but can neither be chosen nor listed in an ignore
  list.
- `SDL_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT` is deliberately **not** used: it
  hides everything that is not listed, so a pad plugged in after the choice
  would silently disappear.
- `SDL_GAMEPAD_IGNORE_DEVICES` is the SDL3 spelling of the same list. Ludex
  writes both names; each runtime reads the one it knows and ignores the other.
- `SDL_JOYSTICK_DEVICE` is the legacy SDL 1.2 / `js`-backend hint naming one
  device node. SDL2's udev backend and SDL3 ignore it; it is only there for
  older consumers that would otherwise open `js0` (the wheel).
- `SDL_GAMECONTROLLERCONFIG` is **not** generated. A mapping needs the SDL GUID
  plus a button/axis document, and guessing one could break a pad that already
  works. Xbox-compatible pads (including the common `045e:028e` clones) have
  built-in mappings in SDL and Proton. If a pad is enumerated as a plain
  joystick instead of a controller, add its mapping to the game's environment
  overrides (`SDL_GAMECONTROLLERCONFIG=…`) or use Steam Input.

### Wine and Proton

Ludex starts `umu-run`, the `proton` script or `wine` with the variables above
in the child environment; the game inherits them through the compatibility
layer. Wine's winebus/SDL backend and Proton's XInput path use SDL's game
controller list, so the ignored wheel no longer occupies index 0 and the pad
becomes the first controller the game sees. This is the same mechanism Steam
uses to hide a controller from a game.

It does not patch Wine, the prefix or the kernel: unplugging the wheel has the
same effect for one session, and nothing is written inside the prefix.

## Fallbacks and rules

| Situation | Result |
| --- | --- |
| No preference | environment untouched |
| Preferred device unplugged / node gone | environment untouched, warning in the launch log |
| `/proc/bus/input/devices` unreadable (non-Linux, sandbox) | environment untouched, warning |
| Only one joystick connected | no ignore list; `SDL_JOYSTICK_DEVICE` only |
| Two identical pads (same `vendor:product`) | both stay visible; SDL order decides |
| Another joystick without `vendor:product` | it stays visible; the summary says so |
| The player already set an `SDL_*` variable in the game's environment overrides | the per-game value wins |

In preferred-controller mode a launch can therefore never hide every pad: the
preferred device is excluded from its own ignore list, and the list is only
built from devices that are connected *now*. The virtual gamepad below is the
one exception, and only after its device exists.

The launch log (`{appDataDir}/logs/launch-<game>-<session>.log` for a
compatibility launch) records the decision:

```
controller: preferred Microsoft X-Box 360 pad (045e:028e, js2); ignoring Logitech G29 Driving Force Racing Wheel (046d:c260, js0)
controller env: SDL_GAMECONTROLLER_IGNORE_DEVICES=0x046d/0xc260
controller env: SDL_GAMEPAD_IGNORE_DEVICES=0x046d/0xc260
controller env: SDL_JOYSTICK_DEVICE=/dev/input/js2
```

or, when the pad is absent:

```
controller warning: The preferred controller Microsoft X-Box 360 pad (045e:028e) is not connected; the launch environment is untouched and the game follows the host order (1 joystick(s) available).
```

Native Linux launches receive the same variables; a native launch without a
Gamescope wrapper writes no log file, so the warning goes to the app log.

## Virtual gamepad (Linux, #315)

Hiding the other pads fixes the order, but the game still binds a *physical*
device — the one the player may not be holding. The per-game **Virtual gamepad**
switch (game page → Launch → Controllers, next to the preferred controller)
replaces that with one device Ludex feeds itself:

1. before the spawn, Ludex creates `Ludex Virtual Gamepad` through
   `/dev/uinput` with an Xbox-style capability set;
2. it opens the source pad's `/dev/input/eventN` node and copies button, axis
   and hat events onto the virtual device, rescaling the source's axis ranges to
   the virtual ranges — no deadzone, no curve;
3. the launch environment hides **every** connected physical joystick from SDL
   (the same two variables as the preferred controller, with no exception);
4. when the session ends, `UI_DEV_DESTROY` removes the device and the reader
   stops.

The source pad is the game's preferred controller when one is chosen, otherwise
the first connected gamepad, otherwise the first connected joystick. The choice
is stored per game in `settings.json` (`gameVirtualPads`, keyed by game id) and
never synced: it names hardware this machine has.

### Device shape

| Capability | Values |
| --- | --- |
| Buttons | `BTN_SOUTH`/`EAST`/`NORTH`/`WEST`, `BTN_TL`/`TR`, `BTN_SELECT`/`START`, `BTN_MODE`, `BTN_THUMBL`/`THUMBR` |
| Sticks | `ABS_X`, `ABS_Y`, `ABS_RX`, `ABS_RY`: `-32768..32767` |
| Triggers | `ABS_Z` (left), `ABS_RZ` (right): `0..255` |
| D-pad | `ABS_HAT0X` / `ABS_HAT0Y`: `-1..1` |

The vendor/product pair is `4c44:0001`, which no real pad uses, so the ignore
list built for the physical devices can never hide the virtual one. A source
pad that reports a d-pad as buttons (`BTN_DPAD_*`) is translated to the hat; a
source that already reports a hat is passed through and clamped.

### Requirement: `/dev/uinput`

The module must be loaded and the device writable by the account running Ludex:

```sh
sudo modprobe uinput
echo uinput | sudo tee /etc/modules-load.d/uinput.conf
sudo groupadd -f uinput
sudo usermod -aG uinput "$USER"          # log out and back in afterwards
```

```udev
# /etc/udev/rules.d/70-ludex-uinput.rules
KERNEL=="uinput", SUBSYSTEM=="misc", MODE="0660", GROUP="uinput", OPTIONS+="static_node=uinput"
```

Then `sudo udevadm control --reload-rules && sudo udevadm trigger`.

`Settings → Profiles → Controllers` shows the state as **Available**,
**Missing permission** (the node is absent or not writable, with the sentence
naming the fix) or **Unsupported platform** (not Linux). The same state gates
the switch in the game's launch options.

### When it cannot run

The option never fails a launch. If `/dev/uinput` is missing or not writable, no
connected pad has an `eventN` node, or the ioctl is refused, the launch keeps
the #314 environment — physical pads untouched — and the launch log records:

```
controller warning: The virtual gamepad is enabled for this game but unavailable: /dev/uinput exists but this account cannot write to it. … The launch continues with the physical pads untouched.
```

### Limits

- **evdev, not XInput.** A `uinput` device is a normal evdev gamepad. SDL —
  and therefore Wine/Proton's winebus path — sees it, but a game that only
  enumerates XInput devices may ignore it. A `uhid` backend with a real HID
  descriptor is the follow-up, not part of this pass.
- **The source pad is not grabbed.** Ludex's overlay and Console mode keep
  reading it while the game runs, and a bridge crash can never leave the pad
  dead until replug. The cost: a native game that opens `/dev/input/eventN`
  directly (not through SDL) still sees the physical pad. Masking remains
  reliable for SDL/Wine titles and best-effort for native ones.
- **No hotplug re-emit.** If the source pad is unplugged mid-session, the reader
  stops and the virtual pad stays silent until the game exits; relaunch after
  reconnecting the pad.
- **No rumble forwarding.** Force-feedback events from the game are not sent
  back to the source pad in this pass.
- Legacy `js` consumers keep the host order: the virtual pad's `jsN` node does
  not exist before the device is created, so `SDL_JOYSTICK_DEVICE` is not set.
- A launcher URI (`steam://…`) has no local executable to wrap; the switch only
  applies to games Ludex starts itself.

## Ludex's own interface: the pad is read twice

Everything above is about what the *game* sees. Ludex's own screens (the
library, Console mode, the in-game overlay) are web views, and a web view does
not always hand a pad over whole:

- WebKitGTK (Linux) forwards only the buttons and axes it can name. On a pad
  the system has no mapping for, the sticks and the face buttons arrive while
  the d-pad (a hat) and the analog triggers never do.
- A web view reports a pad only to a window it considers active. The floating
  overlay is drawn over a game that may never give the focus away.

So the desktop app also reads the pads itself, on the thread that already
listens for the overlay gesture (`gilrs`: evdev on Linux, XInput on Windows,
IOKit on macOS), and publishes them in the W3C standard layout as `pad://state`
(`src/overlay/pad_feed.rs`). Each frame names the one window that may act on
it: the overlay window while it is open, the main window while it has the
system focus, nobody while a game is being played. The web lays that reading
over its own (`apps/web/src/lib/native-pad.ts`):

- both are levels, never events, so a button both sides see is one press;
- a hat or a trigger that the driver reports as an axis becomes the d-pad
  buttons 12-15 and the trigger buttons 6/7;
- a pad the web view does not report at all is listed and usable;
- while another window is addressed, or the main window is out of focus, the
  pad loop stands down, and whatever is still held when the pad comes back is
  ignored until it is released.

Nothing is injected and nothing is grabbed: the game reads the pad exactly as
before.

## Limits

- The diagnostics read `/proc` and `/dev`; udev properties such as
  `ID_INPUT_JOYSTICK` are not queried. The classification is therefore
  name-based and can be wrong for an exotic device.
- Ordering shown is the `jsN`/`eventN` node order, which is what the kernel
  exposes. SDL's own enumeration can differ for identical models.
- A Flatpak/Snap game with its own device permissions sees the environment but
  may not see the host's device nodes; this does not change that.
- The preference is device-local and per game. Moving a game to another PC, or
  another user account, starts from **Automatic** again.
- The virtual gamepad is device-local too, Linux-only, and does not survive a
  pad unplugged mid-session (see above).

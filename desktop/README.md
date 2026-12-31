# Desktop widget

One of them in the bottom right corner of the screen, over your windows, with a
transparent background. It uses Electron, through XWayland so that it can place
itself. The holograms themselves are the files in [`../web`](../web), so keep
the two folders together.

## Install

Made for Linux with KDE Plasma (Wayland, with XWayland); the `--dgpu` switch is
for an NVIDIA card beside the one driving the screen. On Arch:

```bash
sudo pacman -S --needed git github-cli nodejs electron libpulse
gh auth login                                   # the repository is private
gh repo clone szynszyling/age-of-ultron
cd age-of-ultron
./desktop/install.sh                              # adds the `holo` command
holo start --dgpu                               # or plain: holo start
```

Nothing starts at login by itself. If you installed before the web and desktop
folders were split, run `./desktop/install.sh` again.

## Commands

```bash
holo start                 # put him in the corner
holo start --dgpu          # the same, drawn on the dedicated NVIDIA card
holo show ultron           # or jarvis
holo think                 # think off ends it
holo appear                # play his appearing again
holo thought               # one beat, for each chunk of reasoning
holo say reply.wav         # play speech; he speaks it, and stops thinking
holo stop | hide | show | status | quit
```

## Listening

He can move to sound that is playing: pick it under **Listen to** in the tray
menu, or from a terminal.

```bash
holo listen              # what there is to listen to
holo listen firefox      # one app, and nothing else
holo listen everything   # all the computer plays
holo listen mic          # the usual microphone
holo listen off
```

An app with several streams (two browser tabs) offers each one in the menu. The
choice is remembered, and an app is picked up again when it next plays. Sound is
analysed as it arrives, never stored or sent anywhere, and nothing is recorded
while he is hidden. Speech sent with `holo say` comes first. Needs `pactl` and
`parec` (PulseAudio's tools, which work with PipeWire).

## Tray, size and assistants

Each has his own size, as in the viewer: Ultron is much the larger. The
**Size** menu scales both together; Medium matches the viewer's window.

The tray icon has the same switches, plus size, 30 or 60 fps, a dark backdrop for
light wallpapers, and click-through: it is on, so clicks reach the windows
below; turn it off to drag him elsewhere. Choices are kept in
`~/.config/holo-widget/`, the log in `~/.cache/holo-widget.log`.

An assistant can post to the same commands on `http://127.0.0.1:8765`
(`/show?who=`, `/think?on=`, `/thought`, `/say` with the audio as the body,
`/stop`; `GET /state`). Local programs only: requests from web pages are refused.
For other sound on the computer, see **Listening** above.

## Open WebUI

The widget follows J.A.R.V.I.S. in Open WebUI: it turns to Jarvis, thinks while
the model reasons or uses a tool, and speaks with its voice.

```bash
python3 desktop/openwebui/install.py            # --remove takes it out again
```

That adds a small filter function to Open WebUI (its database is copied to
`~/.local/share/holo-widget/` first). You can instead import
`desktop/openwebui/holo_widget.py` under Admin Panel → Functions, switch it on
and make it global. Its two settings are the id of the model to follow
(`jarvis-assistant`) and the widget's address. The filter has to reach the
widget, so Open WebUI must run on the same computer, outside a container.

* **Thinking** comes from the filter. It ends when the answer starts, or when
  the reply is stopped.
* **Speaking** is heard: the widget listens to what plays under the title
  `Open WebUI`, as Firefox names that tab's sound, and to nothing else there.
  Other browsers name it differently and are not followed.
* While he thinks or speaks, whatever else you chose under *Listen to* waits.
* Hidden, he stays hidden. Untick *Follow J.A.R.V.I.S. in Open WebUI* in the tray
  menu to switch this off.

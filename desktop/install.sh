#!/usr/bin/env bash
# Puts the `holo` command in ~/.local/bin. The project stays where you cloned it,
# and needs its web/ folder: that is where the holograms are.
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")

missing=()
command -v node >/dev/null || missing+=(nodejs)
command -v "${ELECTRON:-electron}" >/dev/null || missing+=(electron)
if ((${#missing[@]})); then
  echo "Missing: ${missing[*]}"
  echo "On Arch: sudo pacman -S --needed ${missing[*]}"
  exit 1
fi

if ! command -v pactl >/dev/null || ! command -v parec >/dev/null; then
  echo "'holo listen' also needs pactl and parec. On Arch: sudo pacman -S --needed libpulse"
fi

mkdir -p "$HOME/.local/bin"
ln -sfn "$here/holo" "$HOME/.local/bin/holo"
echo "Installed. Start it with: holo start   (or: holo start --dgpu for the NVIDIA card)"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) echo "~/.local/bin is not on your PATH. In fish: fish_add_path ~/.local/bin" ;;
esac

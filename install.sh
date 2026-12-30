#!/usr/bin/env bash
# Puts the `holo` command in ~/.local/bin. The project stays where you cloned it.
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

mkdir -p "$HOME/.local/bin"
ln -sfn "$here/widget/holo" "$HOME/.local/bin/holo"
echo "Installed. Start it with: holo start   (or: holo start --dgpu for the NVIDIA card)"
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) echo "~/.local/bin is not on your PATH. In fish: fish_add_path ~/.local/bin" ;;
esac

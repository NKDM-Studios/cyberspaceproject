#!/bin/sh
# A per-user shortcut. The application and its icon stay beside this file.
set -eu
umask 077
here=$(CDPATH= cd -- "$(dirname -- "$(readlink -f -- "$0")")" && pwd -P)
if [ "${1-}" = run ]; then
  "$here/cyberspace" && exit 0
  printf '%s\n' 'Press Return to close / Zum Schließen Eingabe drücken.'
  if [ -t 0 ]; then read -r answer || :; fi
  exit 1
fi
case "${XDG_DATA_HOME-}" in
  /*) base=$XDG_DATA_HOME ;;
  *) base=${HOME:?}/.local/share ;;
esac
apps=$base/applications
entry=$apps/studio.nkdm.Cyberspace.desktop
marker=X-Cyberspace-Menu=1
if [ -L "$entry" ] || { [ -e "$entry" ] && { [ ! -f "$entry" ] || ! grep -Fxq "$marker" "$entry"; }; }; then
  printf '%s\n' 'Entry belongs to another application / Eintrag gehört einem anderen Programm.' >&2
  exit 1
fi
case "${1-add}" in
  remove)
    if [ -f "$entry" ]; then rm -- "$entry"; fi
    printf '%s\n' 'Menu entry removed / Menüeintrag entfernt.'
    exit 0 ;;
  add) ;;
  *) printf '%s\n' 'menu.sh [add|remove]' >&2; exit 2 ;;
esac
if [ ! -x "$here/cyberspace" ] || [ ! -x "$here/cyberspace.bin" ] || [ ! -r "$here/cyberspace.svg" ]; then
  printf '%s\n' 'Unpack the complete archive / Bitte das ganze Archiv entpacken.' >&2
  exit 1
fi
if printf '%s' "$here" | LC_ALL=C grep -q '[[:cntrl:]]' || [ "$(printf '%s' "$here" | wc -l)" -ne 0 ]; then
  printf '%s\n' 'Choose a simpler folder name / Wählen Sie einen einfacheren Ordnernamen.' >&2
  exit 1
fi
# Two layers of quoting in Exec. Icon is a plain string. Neither is evaluated by a shell.
cmd=$(printf '%s' "$here" | sed -e 's/\\/\\\\\\\\/g' -e 's/["$`]/\\\\&/g' -e 's/%/%%/g')
icon=$(printf '%s' "$here" | sed 's/\\/\\\\/g')
mkdir -p -- "$apps"
temp=$(mktemp "$apps/.cyberspace-XXXXXXXX")
trap 'rm -f -- "$temp"' EXIT
cat > "$temp" <<EOF
[Desktop Entry]
Type=Application
Name=Cyberspace Project
Exec="$cmd/menu.sh" run
Icon=$icon/cyberspace.svg
Terminal=true
Categories=Network;Graphics;
$marker
EOF
mv -T -- "$temp" "$entry"
trap - EXIT
printf '%s\n' 'Look for Cyberspace Project in the menu / Suchen Sie Cyberspace Project im Menü.'

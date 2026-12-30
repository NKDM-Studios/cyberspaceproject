#!/bin/sh
# Unpacks and starts the Linux archive as an ordinary user. Everything stays in one folder and on the loopback address.
#   sh tools/test-linux.sh <folder with cyberspace-linux-x64.tar.gz> [new working folder]
set -u
from=${1:?folder with the archive}; work=${2:-/tmp/cyberspace-check}; port=17950
[ -e "$work" ] && { echo "The working folder is already there: $work"; exit 1; }
mkdir -p "$work/home" && cd "$work" || exit 1
export NO_PROXY=localhost,127.0.0.1 HOME="$work/home" XDG_DATA_HOME="$work/share" TMPDIR="$work" N0_ONLY=loopback N0_CHANNEL=test-linux-check N0_TEST_UDP=17972
bad=0
ok() { if [ "$2" -eq 0 ]; then echo "PASS $1"; else echo "FAIL $1"; bad=1; fi; }
answers() { python3 -c "import socket;socket.create_connection(('127.0.0.1',$port),1)" 2>/dev/null; }
. /etc/os-release; echo "     $PRETTY_NAME"
ls /usr/lib/*/libatomic.so.1 >/dev/null 2>&1 && echo "     this system has libatomic itself" || echo "     this system lacks libatomic"
answers && { echo "Port $port is taken"; exit 1; }
tar -xzf "$from/cyberspace-linux-x64.tar.gz"; ok "unpack" $?
cd cyberspace-linux-x64 || exit 1
entry="$XDG_DATA_HOME/applications/studio.nkdm.Cyberspace.desktop"
./menu.sh add && grep -q '^Exec=' "$entry" && grep -q '^Icon=' "$entry"; ok "menu entry" $?
./menu.sh remove && [ ! -e "$entry" ]; ok "remove entry" $?
./cyberspace --version | grep -q '"program"'; ok "answers its version" $?
./cyberspace --licenses | grep -q 'GNU AFFERO'; ok "carries its license" $?
start=$(date +%s%N)
./cyberspace --name "Linux Probe" --test --no-open --no-lan --port $port >"$work/log" 2>&1 &
n=0
until answers; do n=$((n+1)); [ "$n" -gt 60 ] && break; sleep 0.2; done
echo "     open after $(( ($(date +%s%N) - start) / 1000000 )) ms"
python3 - $port <<'P'
import json, sys, time, urllib.request
base = 'http://localhost:' + sys.argv[1]
for _ in range(40):
    world = json.load(urllib.request.urlopen(base + '/world.json'))
    if (world.get('me') or {}).get('address'): break
    time.sleep(.25)
own = [n for n in world['nodes'] if n.get('own')]
assert own and own[0].get('title') == 'Linux Probe', own
page = urllib.request.urlopen(base + '/').read().decode()
assert 'src="launch.js"' in page
assert urllib.request.urlopen(base + '/launch.js').status == 200
print('     address', world['me']['address'])
P
ok "page and node are there" $?
./cyberspace --stop --test --port $port; ok "--stop" $?
sleep 2
answers; [ $? -ne 0 ]; ok "ended" $?
[ "$bad" -eq 0 ] || cat "$work/log"
exit "$bad"

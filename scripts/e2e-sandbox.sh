#!/usr/bin/env bash
# End to end, with your real agent sessions, read only: this plugin and the
# agents plugin linked into a sandboxed Kiosko (docs/sandbox.md of Kiosko), a
# virtual 1920×462 bar. The agents plugin reads the hook's folder and Claude
# Code's folders by absolute path (the sandbox has a home of its own), with
# `reap` off, so nothing is written there. Three phases, Kiosko restarted
# between them on the same sandbox folder:
#
#   1. room3d   the room in its 3D view, the camera every ten minutes or so, for [minutes] (default 12);
#   2. room     the room in its 2D view, the same time: what the 3D one costs next to it;
#   3. nothing  no widget, 3 min: what Kiosko costs without the plugin's work.
#
# It saves frames, the plugins' state and the CPU and memory of Kiosko in
# $E2E_OUT (or the sandbox's out/). They hold your real project names: keep
# them private.
#
#   scripts/e2e-sandbox.sh <kiosko checkout> <port> [agents plugin checkout] [minutes, default 12]
#
# PHASES="room3d" runs only those; KIOSKO_DEBUG=1 logs each animation played
# (a camera move: `animating cats/room camera`).
#
# Run it under a memory cap:
#   systemd-run --user --scope -q -p MemoryMax=6G -p MemorySwapMax=0 scripts/e2e-sandbox.sh …
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
kiosko="$(cd "$1" && pwd)"; port="$2"
plugin="$(cd "$(dirname "$0")/.." && pwd)"
agents="$(cd "${3:-$plugin/../kiosko-plugin-agents}" && pwd)"; minutes="${4:-12}"
dir="$(mktemp -d "${TMPDIR:-/tmp}/cats-e2e-XXXXXX")"
out="${E2E_OUT:-$dir/out}"; mkdir -p "$out"
cli=(node --conditions=source "$kiosko/packages/server/src/cli.ts")
home="$HOME"

config() { # $1: the room's view (2d, 3d), or none
  local tiles='[]'
  [ "$1" != none ] && tiles='[{ "id": "t1", "x": 0, "y": 0, "w": 1, "h": 1, "chrome": "bare", "widgets": [{ "id": "cats", "type": "cats/room", "options": { "view": "'"$1"'", "room": "estudio", "camera": "often" } }] }]'
  cat > "$dir/config.json" <<EOF
{
  "version": 1, "locale": "es", "theme": "midnight",
  "sources": {
    "agents/sessions": {
      "dir": "$home/.aimonitor/sessions", "reap": false, "zombieMs": 900000,
      "claudeDirs": ["$home/.claude-personal", "$home/.claude"],
      "agyDir": "$home/.gemini/antigravity-cli", "codexDir": "$home/.codex"
    }
  },
  "screens": [{
    "id": "bar", "name": "Bar", "enabled": true, "width": 1920, "height": 462, "device": { "driver": "virtual" }, "maxFps": 12,
    "pixelShift": { "enabled": false, "amplitude": 0, "periodMs": 480000 },
    "pages": [{ "id": "cats", "name": "Cats", "enabled": true, "grid": { "cols": 1, "rows": 1, "gap": 0, "padding": 0 }, "tiles": $tiles }]
  }]
}
EOF
}

tree() { local p; echo "$1"; for p in $(pgrep -P "$1" || true); do tree "$p"; done; }
cputicks() { local t=0 p; for p in $(tree "$1"); do t=$((t + $(awk '{ print $14 + $15 }' "/proc/$p/stat" 2>/dev/null || echo 0))); done; echo "$t"; }
rsskb() { local p; for p in $(tree "$1"); do printf '%s %s KB %s\n' "$p" "$(awk '/^VmRSS/ { print $2 }' "/proc/$p/status" 2>/dev/null || echo 0)" "$(tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | cut -c1-90)"; done; }

KIOSKO_SANDBOX="$dir" "${cli[@]}" plugins link "$plugin" >/dev/null
KIOSKO_SANDBOX="$dir" "${cli[@]}" plugins link "$agents" >/dev/null

phase() { # $1 name, $2 the room's view (2d, 3d) or none, $3 minutes, $4 frames every n×10 s (0: none)
  config "$2"
  /datos/tmp/kiosko-sandbox.sh "$kiosko" "$port" "$dir" -- --config "$dir/config.json" > "$dir/kiosko-$1.log" 2>&1 &
  local pid=$!
  for _ in $(seq 90); do curl -fsS "http://127.0.0.1:$port/api/version" >/dev/null 2>&1 && break; sleep 1; done
  echo "$1: sandbox $dir (Kiosko pid $pid)"
  sleep 30 # settle: the plugins load, the first reads, the first paint
  local t0 c0 t1 c1 end n=0 peak=0 kb
  t0=$(date +%s.%N); c0=$(cputicks "$pid")
  end=$(( $(date +%s) + $3 * 60 ))
  while [ "$(date +%s)" -lt "$end" ]; do
    n=$((n + 1))
    if [ "$4" -gt 0 ] && [ $((n % $4)) -eq 1 ]; then curl -fsS "http://127.0.0.1:$port/api/screens/bar/frame.png" -o "$out/$1-$n.png" || true; fi
    kb=$(rsskb "$pid" | awk '{ s += $2 } END { print s }'); [ "$kb" -gt "$peak" ] && peak=$kb
    sleep 10
  done
  t1=$(date +%s.%N); c1=$(cputicks "$pid")
  echo "$1: $(echo "($c1 - $c0) / $(getconf CLK_TCK) / ($t1 - $t0) * 100" | bc -l | xargs printf '%.2f')% of one core over $(echo "$t1 - $t0" | bc | xargs printf '%.0f') s, RSS peak $((peak / 1024)) MB" | tee -a "$out/cpu.txt"
  rsskb "$pid" | tee "$out/$1-rss.txt"
  [ "$4" -gt 0 ] && curl -fsS "http://127.0.0.1:$port/api/screens/bar/frame.png" -o "$out/$1-last.png" || true
  grep -E "animating|cats" "$dir/kiosko-$1.log" | tail -80 > "$out/$1-log.txt" || true
  kill "$pid"; wait "$pid" 2>/dev/null || true
  sleep 3
}

phases="${PHASES:-room3d room nothing}"
case " $phases " in *" room3d "*) phase room3d 3d "$minutes" 3;; esac
case " $phases " in *" room "*) phase room 2d "$minutes" 6;; esac
case " $phases " in *" nothing "*) phase nothing none 3 0;; esac
echo "frames, CPU and memory in $out; the sandbox folder $dir (rm -rf it when done)"

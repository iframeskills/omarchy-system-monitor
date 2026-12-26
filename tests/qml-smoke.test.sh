#!/usr/bin/env bash
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
shell_dir="${OMARCHY_SHELL_DIR:-/usr/share/omarchy/shell}"

closed_baseline=47
open_baseline=225
gpu_baseline=245
sensor_baseline=338
curve_baseline=405
expected_timers="10r,10r,10000o"
fade_limit_ms=200

if ! command -v quickshell >/dev/null 2>&1 || [[ ! -d "$shell_dir/Ui" ]]; then
  printf 'FAIL: the smoke test needs quickshell and the Omarchy shell in %s\n' "$shell_dir"
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/config/Ui" "$work/bin"
ln -s "$shell_dir/Commons" "$work/config/Commons"
ln -s "$shell_dir"/Ui/* "$work/config/Ui/"
cp --remove-destination "$root/tests/qml-smoke/KeyboardPanel.qml" "$work/config/Ui/KeyboardPanel.qml"
cp "$root/tests/qml-smoke/shell.qml" "$work/config/shell.qml"

plugin_dir="$work/home/.config/omarchy/plugins/harshith.system-monitor"
mkdir -p "$(dirname "$plugin_dir")"
ln -s "$root" "$plugin_dir"

hwmon="$work/hwmon/hwmon0"
mkdir -p "$hwmon"
printf 'macsmc_hwmon\n' >"$hwmon/name"
printf 'Heatpipe Power\n' >"$hwmon/power1_label"
printf '21500000\n' >"$hwmon/power1_input"
printf 'Fan 1\n' >"$hwmon/fan1_label"
printf '2417\n' >"$hwmon/fan1_input"
printf '1200\n' >"$hwmon/fan1_min"
printf '5779\n' >"$hwmon/fan1_max"
card="$work/drm/card0/device"
mkdir -p "$card/hwmon/hwmon0"
printf '37\n' >"$card/gpu_busy_percent"
printf '52000\n' >"$card/hwmon/hwmon0/temp1_input"

cat >"$work/bin/sudo" <<SUDO
#!/bin/sh
printf '%s\n' "\$*" >>"$work/sudo.log"
case "\$*" in *" status") printf '{"daemon":{"active":true}}\n' ;; esac
SUDO
chmod +x "$work/bin/sudo"

cat >"$work/bin/ssh" <<'SSH'
#!/bin/sh
case " $* " in
  *" -- fixture sh -s "*) ;;
  *) exit 1 ;;
esac
printf 'cpu 10 0 0 90\t1000\t540\t94\n'
printf 'capacity\t2097152\t1048576\tFilesystem Type 1024-blocks Used Available Capacity Mounted on\t/dev/vda2 btrfs 1000000 250000 750000 25%% /\ttmpfs tmpfs 4000 100 3900 3%% /tmp\t/dev/vda1 vfat 400000 40000 360000 10%% /boot\n'
printf 'capacity\t2097152\t524288\n'
printf 'cpu 28 0 0 172\t1000\t540\t94\n'
exec sleep 20
SSH
chmod +x "$work/bin/ssh"

run_shell() {
  rm -f "$work/sudo.log"
  HOME="$work/home" SMOKE_PLUGIN_DIR="$root" QT_QPA_PLATFORM=offscreen PATH="$work/bin:$PATH" \
    OMARCHY_SYSMON_HWMON_ROOT="$work/hwmon" OMARCHY_SYSMON_DRM_ROOT="$work/drm" \
    XDG_RUNTIME_DIR="$work/runtime" XDG_CACHE_HOME="$work/cache" XDG_STATE_HOME="$work/state" \
    timeout 30 quickshell -p "$work/config" >"$work/log.txt" 2>&1
}

result='^SMOKE clicked closedObjects=([0-9]+) openObjects=([0-9]+) gpuObjects=([0-9]+) sensorObjects=([0-9]+) curveObjects=([0-9]+) harnessTimers=([0-9ro,]*) fadeMs=([0-9]+)$'

run_shell
report="$(grep -o 'SMOKE .*' "$work/log.txt" | head -1)"

failures=0
fail() {
  printf 'FAIL: %s\n' "$1"
  failures=$((failures + 1))
}

check_objects() {
  local count=$1 baseline=$2 what=$3
  local limit=$(( baseline * 105 / 100 ))
  (( count <= limit )) || fail "$what has $count objects, the limit is $limit (5% above the baseline $baseline)"
  (( count * 100 >= baseline * 95 )) || fail "$what has $count objects, more than 5% below the baseline $baseline: lower the baseline to $count"
}

if [[ "$report" =~ $result ]]; then
  closed_objects="${BASH_REMATCH[1]}"
  open_objects="${BASH_REMATCH[2]}"
  gpu_objects="${BASH_REMATCH[3]}"
  sensor_objects="${BASH_REMATCH[4]}"
  curve_objects="${BASH_REMATCH[5]}"
  timers="${BASH_REMATCH[6]}"
  fade_ms="${BASH_REMATCH[7]}"
  check_objects "$closed_objects" "$closed_baseline" "the widget before the first open"
  check_objects "$open_objects" "$open_baseline" "the open widget without a GPU and platform sensors"
  check_objects "$gpu_objects" "$gpu_baseline" "the open widget with a GPU"
  check_objects "$sensor_objects" "$sensor_baseline" "the open widget with a platform sensor and a fan"
  check_objects "$curve_objects" "$curve_baseline" "the open widget with the fan curve editor"
  [[ "$timers" == "$expected_timers" ]] || fail "the test harness waits '$timers', expected '$expected_timers' (poll, paired-mode poll, then watchdog; interval in ms, r repeating, o once): both polls stay at 10 ms and the harness adds no fixed wait"
  (( fade_ms <= fade_limit_ms )) || fail "the theme fade lasts $fade_ms ms, the limit is $fade_limit_ms ms"
else
  fail "the popup did not reach the applied fan curve: $report"
fi
if grep -E "ReferenceError|TypeError|is not a type|unavailable|is not defined|module .* is not installed" "$work/log.txt"; then
  fail "the QML log has errors"
fi

expected="-n /usr/local/bin/asahi-fanctl curve 12 40 1500 4000 800"
actual="$(grep -v ' status$' "$work/sudo.log" 2>/dev/null || true)"
[[ "$actual" == "$expected" ]] || fail "Apply ran fanctl with '$actual', expected '$expected'"

if (( failures > 0 )); then
  sed 's/\x1b\[[0-9;]*m//g' "$work/log.txt" | tail -40
  exit 1
fi
printf 'ok: the popup shows the fixture sensors and Apply sends the custom fan curve (%s objects closed, %s open, %s with a GPU, %s with sensors, %s with the curve editor, harness waits %s, theme fade %s ms)\n' "$closed_objects" "$open_objects" "$gpu_objects" "$sensor_objects" "$curve_objects" "$timers" "$fade_ms"

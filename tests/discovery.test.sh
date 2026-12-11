#!/usr/bin/env bash
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
script="$root/discover-sensors.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

failures=0
runs=0
fixture=""
matches=()
declare -A outputs=()

card() {
  local dir="$work/$1/$2/device"
  mkdir -p "$dir"
  [[ -n "${3:-}" ]] && printf '%s\n' "$3" >"$dir/gpu_busy_percent"
  if [[ -n "${4:-}" ]]; then
    printf '%s\n' "$4" >"$dir/mem_info_vram_total"
    printf '%s\n' "1000" >"$dir/mem_info_vram_used"
  fi
  if [[ -n "${5:-}" ]]; then
    mkdir -p "$dir/hwmon/hwmon0"
    printf '%s\n' "$5" >"$dir/hwmon/hwmon0/temp1_input"
  fi
  return 0
}

discover() {
  fixture="$1/$2"
  [[ -v "outputs[$fixture]" ]] && return
  local hwmon_root="$work/no-hwmon" drm_root="$work/no-cards" block_root="$work/no-disks"
  [[ "$1" == "hwmon" ]] && hwmon_root="$work/$2"
  [[ "$1" == "drm" ]] && drm_root="$work/$2"
  [[ "$1" == "block" ]] && block_root="$work/$2"
  runs=$((runs+1))
  if ! outputs[$fixture]="$(OMARCHY_SYSMON_HWMON_ROOT="$hwmon_root" OMARCHY_SYSMON_DRM_ROOT="$drm_root" OMARCHY_SYSMON_BLOCK_ROOT="$block_root" bash "$script")"; then
    echo "  FAIL $fixture: the discovery script exited with an error"; failures=$((failures+1)); fi
}

block_devices() {
  local devices=("${@:2}")
  devices=("${devices[@]/#/$work/$1/}")
  mkdir -p "${devices[@]/%//device}"
}

expect_output() {
  discover "$2" "$3"
  if [[ "${outputs[$fixture]}" == "$4" ]]; then echo "  ok   $1"; else
    echo "  FAIL $1: expected '$4', got '${outputs[$fixture]}'"; failures=$((failures+1)); fi
}

lines_with_key() {
  local line
  matches=()
  while IFS= read -r line; do
    [[ "$line" == "$1"$'\t'* ]] && matches+=("$line")
  done <<<"${outputs[$fixture]}"
}

check() {
  local actual
  discover drm "$2"
  lines_with_key "$3"
  actual="${matches[*]}"
  actual="${actual#*$'\t'}"
  if [[ "$4" == "EMPTY" ]]; then
    if [[ -z "$actual" ]]; then echo "  ok   $1: $3 absent"; else
      echo "  FAIL $1: $3 expected absent, got '$actual'"; failures=$((failures+1)); fi
  elif [[ "$actual" == *"$4"* ]]; then
    echo "  ok   $1: $3 -> $actual"
  else
    echo "  FAIL $1: $3 expected '*$4*', got '$actual'"; failures=$((failures+1)); fi
}

hwmon_tree() {
  mkdir -p "$work/$1/$2"
  printf '%s\n' "$3" >"$work/$1/$2/name"
}

expect_line() {
  discover hwmon "$2"
  if [[ $'\n'"${outputs[$fixture]}"$'\n' == *$'\n'"$3"$'\n'* ]]; then echo "  ok   $1"; else
    echo "  FAIL $1: expected line '$3'"; failures=$((failures+1)); fi
}

expect_key_absent() {
  discover hwmon "$2"
  lines_with_key "$3"
  if (( ${#matches[@]} )); then
    echo "  FAIL $1: $3 unexpectedly emitted"; failures=$((failures+1)); else
    echo "  ok   $1: $3 absent"; fi
}

expect_count() {
  discover hwmon "$2"
  lines_with_key "$3"
  if (( ${#matches[@]} == $4 )); then echo "  ok   $1: $4 $3 line(s)"; else
    echo "  FAIL $1: expected $4 $3 line(s), got ${#matches[@]}"; failures=$((failures+1)); fi
}

expect_text_absent() {
  discover hwmon "$2"
  if [[ "${outputs[$fixture]}" == *"$3"* ]]; then
    echo "  FAIL $1: '$3' unexpectedly emitted"; failures=$((failures+1)); else
    echo "  ok   $1"; fi
}

echo "AMD hybrid (discrete + integrated) - picks the card with more VRAM"
card amd card0 "100" "536870912"   "35000"
card amd card1 "6"   "17095983104" "28000"
check "amd" amd gpu_busy  "card1"
check "amd" amd gpu_temp  "card1"
check "amd" amd gpu_vram_total "card1"
check "amd" amd gpu_vram_used "card1/device/mem_info_vram_used"

echo "Intel Arc (no busy counter anywhere) - still reports temperature"
card intel card0 "" "" "40000"
card intel card1 "" "" "52000"
check "intel" intel gpu_busy EMPTY
check "intel" intel gpu_temp "card"
check "intel" intel gpu_vram_total EMPTY

echo "Intel xe (package temp is temp2_input, there is no temp1) - still found"
mkdir -p "$work/xe/card0/device/hwmon/hwmon0"
printf '48000\n' >"$work/xe/card0/device/hwmon/hwmon0/temp2_input"
check "xe" xe gpu_busy EMPTY
check "xe" xe gpu_temp "temp2_input"

echo "Card with both temp1 and temp2 - temp1 wins (amdgpu edge sensor over the rest)"
mkdir -p "$work/temp-precedence/card0/device/hwmon/hwmon0"
printf '30000\n' >"$work/temp-precedence/card0/device/hwmon/hwmon0/temp1_input"
printf '55000\n' >"$work/temp-precedence/card0/device/hwmon/hwmon0/temp2_input"
check "temp-precedence" temp-precedence gpu_temp "temp1_input"

echo "NVIDIA proprietary (nothing readable) - reports nothing at all"
card nvidia card0 "" "" ""
check "nvidia" nvidia gpu_busy EMPTY
check "nvidia" nvidia gpu_temp EMPTY

echo "nouveau alongside AMD - utilisation outranks a temperature-only card"
card mixed card0 ""    ""            "60000"
card mixed card1 "12"  "8589934592"  "45000"
check "mixed" mixed gpu_busy "card1"
check "mixed" mixed gpu_temp "card1"

echo "AMD with less VRAM than a temperature-only card - utilisation still wins"
card rank card0 ""   "34359738368" "60000"
card rank card1 "3"  "8589934592"  "45000"
check "rank" rank gpu_busy "card1"

echo "coretemp - Package id 0 label wins over bare temp inputs"
hwmon_tree coretemp hwmon0 coretemp
printf 'Package id 0\n' >"$work/coretemp/hwmon0/temp1_label"
printf '45000\n' >"$work/coretemp/hwmon0/temp1_input"
printf '47000\n' >"$work/coretemp/hwmon0/temp2_input"
expect_line "coretemp package sensor" coretemp \
  "$(printf 'cpu_temp\t%s/hwmon0/temp1_input' "$work/coretemp")"
expect_key_absent "coretemp emits no platform sensors" coretemp platform_sensor

echo "macsmc_hwmon - labelled temps and power rails become platform sensors"
hwmon_tree macsmc hwmon2 macsmc_hwmon
printf 'NAND Flash Temperature  \n' >"$work/macsmc/hwmon2/temp1_label"
printf '38500\n' >"$work/macsmc/hwmon2/temp1_input"
printf '45000\n' >"$work/macsmc/hwmon2/temp2_input"
printf '29970000\n' >"$work/macsmc/hwmon2/power1_input"
printf 'Total System Power\n' >"$work/macsmc/hwmon2/power1_label"
printf 'Fan 1 \n' >"$work/macsmc/hwmon2/fan1_label"
printf '2417\n' >"$work/macsmc/hwmon2/fan1_input"
printf '1200\n' >"$work/macsmc/hwmon2/fan1_min"
printf '5779\n' >"$work/macsmc/hwmon2/fan1_max"
expect_line "macsmc labelled temp with trailing padding trimmed" macsmc \
  "$(printf 'platform_sensor\t%s/hwmon2/temp1_input\ttemp\tNAND Flash Temperature' "$work/macsmc")"
expect_line "macsmc unlabelled temp gets a numbered fallback" macsmc \
  "$(printf 'platform_sensor\t%s/hwmon2/temp2_input\ttemp\tTemperature 2' "$work/macsmc")"
expect_line "macsmc power rail keeps its label" macsmc \
  "$(printf 'platform_sensor\t%s/hwmon2/power1_input\tpower\tTotal System Power' "$work/macsmc")"
expect_line "macsmc fan record carries index, label and bounds" macsmc \
  "$(printf 'fan\t%s/hwmon2/fan1_input\t1\tFan 1\t1200\t5779' "$work/macsmc")"
expect_key_absent "macsmc emits no cpu_temp (there is no package sensor)" macsmc cpu_temp

echo "macsmc alongside coretemp - both are reported, neither masks the other"
hwmon_tree mixed-hwmon hwmon0 coretemp
printf 'Package id 0\n' >"$work/mixed-hwmon/hwmon0/temp1_label"
printf '52000\n' >"$work/mixed-hwmon/hwmon0/temp1_input"
hwmon_tree mixed-hwmon hwmon3 macsmc_hwmon
printf 'WiFi/BT Module Temp\n' >"$work/mixed-hwmon/hwmon3/temp1_label"
printf '45000\n' >"$work/mixed-hwmon/hwmon3/temp1_input"
expect_line "mixed coretemp still wins cpu_temp" mixed-hwmon \
  "$(printf 'cpu_temp\t%s/hwmon0/temp1_input' "$work/mixed-hwmon")"
expect_line "mixed macsmc still lists its sensors" mixed-hwmon \
  "$(printf 'platform_sensor\t%s/hwmon3/temp1_input\ttemp\tWiFi/BT Module Temp' "$work/mixed-hwmon")"

echo "AMD hybrid listed discrete first - the larger card stays chosen"
card amd-reverse card0 "6"   "17095983104" "28000"
card amd-reverse card1 "100" "536870912"   "35000"
check "amd-reverse" amd-reverse gpu_busy "card0"

echo "Two identical cards - the first one wins the tie"
card twins card0 "5" "8589934592" "40000"
card twins card1 "7" "8589934592" "41000"
check "twins" twins gpu_busy "card0"

echo "Busy card listed before a temperature-only card with more VRAM - utilisation still wins"
card rank-reverse card0 "3"  "8589934592"  "45000"
card rank-reverse card1 ""   "34359738368" "60000"
check "rank-reverse" rank-reverse gpu_busy "card0"
check "rank-reverse" rank-reverse gpu_temp "card0"

echo "Winning card without VRAM counters - no stale VRAM paths from the losing card"
card stale card0 "" "34359738368" "60000"
mkdir -p "$work/stale/card1/device"
printf '9\n' >"$work/stale/card1/device/gpu_busy_percent"
check "stale" stale gpu_busy "card1"
check "stale" stale gpu_vram_used EMPTY
check "stale" stale gpu_vram_total EMPTY

echo "Winning card with total VRAM only - no stale used-VRAM path"
card stale-used card0 "4" "1073741824" "50000"
mkdir -p "$work/stale-used/card1/device"
printf '8\n' >"$work/stale-used/card1/device/gpu_busy_percent"
printf '17179869184\n' >"$work/stale-used/card1/device/mem_info_vram_total"
check "stale-used" stale-used gpu_vram_total "card1"
check "stale-used" stale-used gpu_vram_used EMPTY

echo "Card with nothing readable but more VRAM - the temperature-only card stays chosen"
card unreadable card0 "" "" "52000"
mkdir -p "$work/unreadable/card1/device"
printf '17179869184\n' >"$work/unreadable/card1/device/mem_info_vram_total"
check "unreadable" unreadable gpu_temp "card0"

echo "Card reporting non-numeric VRAM - counts as zero VRAM, so a real card still wins"
card odd-vram card0 "11" "" ""
printf 'n/a\n' >"$work/odd-vram/card0/device/mem_info_vram_total"
card odd-vram card1 "12" "1073741824" ""
check "odd-vram" odd-vram gpu_busy "card1"

echo "Connector entry next to its card - only the cardN entry counts"
card connector card0 "2" "1073741824" ""
mkdir -p "$work/connector/card0-DP-1/device"
printf '99\n' >"$work/connector/card0-DP-1/device/gpu_busy_percent"
printf '68719476736\n' >"$work/connector/card0-DP-1/device/mem_info_vram_total"
check "connector" connector gpu_busy "card0/device"

echo "k10temp on Zen 1 - Tctl wins even when it is not the first input"
hwmon_tree zen1 hwmon0 k10temp
printf 'Tdie\n' >"$work/zen1/hwmon0/temp1_label"
printf '40000\n' >"$work/zen1/hwmon0/temp1_input"
printf 'Tctl\n' >"$work/zen1/hwmon0/temp2_label"
printf '50000\n' >"$work/zen1/hwmon0/temp2_input"
expect_line "k10temp Tctl sensor" zen1 \
  "$(printf 'cpu_temp\t%s/hwmon0/temp2_input' "$work/zen1")"

echo "zenpower - Tctl wins over Tdie"
hwmon_tree zenpower hwmon1 zenpower
printf 'Tdie\n' >"$work/zenpower/hwmon1/temp1_label"
printf '40000\n' >"$work/zenpower/hwmon1/temp1_input"
printf 'Tctl\n' >"$work/zenpower/hwmon1/temp2_label"
printf '50000\n' >"$work/zenpower/hwmon1/temp2_input"
expect_line "zenpower Tctl sensor" zenpower \
  "$(printf 'cpu_temp\t%s/hwmon1/temp2_input' "$work/zenpower")"

echo "coretemp - Package id 0 wins even when a core sensor comes first"
hwmon_tree package-late hwmon0 coretemp
printf 'Core 0\n' >"$work/package-late/hwmon0/temp1_label"
printf '41000\n' >"$work/package-late/hwmon0/temp1_input"
printf 'Package id 0\n' >"$work/package-late/hwmon0/temp2_label"
printf '44000\n' >"$work/package-late/hwmon0/temp2_input"
expect_line "coretemp late package sensor" package-late \
  "$(printf 'cpu_temp\t%s/hwmon0/temp2_input' "$work/package-late")"

echo "coretemp - package label without a readable input falls back to the first input"
hwmon_tree package-missing hwmon0 coretemp
printf 'Package id 0\n' >"$work/package-missing/hwmon0/temp1_label"
printf '43000\n' >"$work/package-missing/hwmon0/temp2_input"
printf '45000\n' >"$work/package-missing/hwmon0/temp3_input"
expect_line "coretemp fallback to first readable input" package-missing \
  "$(printf 'cpu_temp\t%s/hwmon0/temp2_input' "$work/package-missing")"

echo "Two coretemp chips - exactly one cpu_temp line"
hwmon_tree two-chips hwmon0 coretemp
printf '41000\n' >"$work/two-chips/hwmon0/temp1_input"
hwmon_tree two-chips hwmon1 coretemp
printf '42000\n' >"$work/two-chips/hwmon1/temp1_input"
expect_count "two coretemp chips" two-chips cpu_temp 1
expect_line "two coretemp chips pick the first" two-chips \
  "$(printf 'cpu_temp\t%s/hwmon0/temp1_input' "$work/two-chips")"

echo "macsmc_hwmon - padded and missing labels, missing fan bounds, second chip ignored"
hwmon_tree smc-edges hwmon2 macsmc_hwmon
printf '  Leading Temp\n' >"$work/smc-edges/hwmon2/temp1_label"
printf '30000\n' >"$work/smc-edges/hwmon2/temp1_input"
printf '  Heatpipe Power  \n' >"$work/smc-edges/hwmon2/power1_label"
printf '1000000\n' >"$work/smc-edges/hwmon2/power1_input"
printf '2000000\n' >"$work/smc-edges/hwmon2/power2_input"
printf '1800\n' >"$work/smc-edges/hwmon2/fan2_input"
hwmon_tree smc-edges hwmon3 macsmc_hwmon
printf '31000\n' >"$work/smc-edges/hwmon3/temp1_input"
expect_line "macsmc leading padding trimmed" smc-edges \
  "$(printf 'platform_sensor\t%s/hwmon2/temp1_input\ttemp\tLeading Temp' "$work/smc-edges")"
expect_line "macsmc power label padding trimmed" smc-edges \
  "$(printf 'platform_sensor\t%s/hwmon2/power1_input\tpower\tHeatpipe Power' "$work/smc-edges")"
expect_line "macsmc unlabelled power gets a numbered fallback" smc-edges \
  "$(printf 'platform_sensor\t%s/hwmon2/power2_input\tpower\tPower 2' "$work/smc-edges")"
expect_line "macsmc fan without label or bounds" smc-edges \
  "$(printf 'fan\t%s/hwmon2/fan2_input\t2\tFan 2\t0\t0' "$work/smc-edges")"
expect_text_absent "macsmc second chip ignored" smc-edges "hwmon3"

echo "Another chip before the CPU chip - it does not stop the search"
mkdir -p "$work/neighbours/hwmon0"
hwmon_tree neighbours hwmon1 nvme
printf '39000\n' >"$work/neighbours/hwmon1/temp1_input"
hwmon_tree neighbours hwmon2 k10temp
printf 'Tctl\n' >"$work/neighbours/hwmon2/temp1_label"
printf '50000\n' >"$work/neighbours/hwmon2/temp1_input"
expect_output "only the CPU chip gives a line" hwmon neighbours \
  "$(printf 'cpu_temp\t%s/hwmon2/temp1_input' "$work/neighbours")"

echo "macsmc_hwmon behind a chip without a name - unreadable inputs are skipped, fans keep their own values"
mkdir -p "$work/smc-gaps/hwmon0"
hwmon_tree smc-gaps hwmon1 macsmc_hwmon
smc="$work/smc-gaps/hwmon1"
ln -s missing "$smc/temp1_input"
ln -s missing "$smc/power1_input"
ln -s missing "$smc/fan1_input"
printf '30000\n' >"$smc/temp2_input"
printf '1000000\n' >"$smc/power2_input"
printf ' Left Fan \n' >"$smc/fan2_label"
printf '1800\n' >"$smc/fan2_input"
printf '1200\n' >"$smc/fan2_min"
printf '5779\n' >"$smc/fan2_max"
printf '1900\n' >"$smc/fan3_input"
expect_output "readable inputs only, no bounds from the fan before" hwmon smc-gaps \
  "$(printf 'platform_sensor\t%s\ttemp\tTemperature 2\nplatform_sensor\t%s\tpower\tPower 2\nfan\t%s\t2\tLeft Fan\t1200\t5779\nfan\t%s\t3\tFan 3\t0\t0' \
    "$smc/temp2_input" "$smc/power2_input" "$smc/fan2_input" "$smc/fan3_input")"

echo "Cards and connectors without readings before the real card - they do not stop the search"
mkdir -p "$work/late-card/card0" "$work/late-card"/{card0-DP-1,card1}/device "$work/late-card/card2/device/hwmon"/hwmon{0,1,2}
printf '7\n' >"$work/late-card/card2/device/gpu_busy_percent"
printf '47000\n' >"$work/late-card/card2/device/hwmon/hwmon1/temp1_input"
printf '99000\n' >"$work/late-card/card2/device/hwmon/hwmon2/temp1_input"
check "late-card" late-card gpu_busy "card2"
check "late-card" late-card gpu_temp "card2/device/hwmon/hwmon1/temp1_input"

echo "Winning card without a temperature - no stale temperature from the losing card"
card stale-temp card0 "" "" "60000"
card stale-temp card1 "9" "" ""
check "stale-temp" stale-temp gpu_busy "card1"
check "stale-temp" stale-temp gpu_temp EMPTY

echo "Block devices - whole disks only, in name order"
block_devices disks sda sdb nvme0n1 nvme0n1p1 mmcblk0 vda
mkdir "$work/disks/sda1" "$work/disks/dm-0" "$work/disks/md0"
printf '1\n' >"$work/disks/sda1/partition"
printf '1\n' >"$work/disks/nvme0n1p1/partition"
expect_output "partitions and virtual devices stay out" block disks \
  "$(printf 'disk\t%s\n' mmcblk0 nvme0n1 sda sdb vda)"

echo "Loop, ram, zram, floppy and optical devices - left out also when they have a device entry"
block_devices not-disks loop0 ram0 zram0 fd0 sr0 sda
expect_output "only the real disk next to devices that are not disks" block not-disks "$(printf 'disk\tsda')"

echo "Machine without any known hardware - no output and no error"
mkdir -p "$work/bare"
expect_output "bare machine" block bare ""

echo "Speed limit - the script runs at most once for each fixture"
fixtures=("$work"/*/)
if (( runs <= ${#fixtures[@]} )); then echo "  ok   $runs runs for ${#fixtures[@]} fixtures"; else
  echo "  FAIL $runs runs for ${#fixtures[@]} fixtures"; failures=$((failures+1)); fi

echo
if (( failures == 0 )); then echo "all discovery fixtures passed"; else
  echo "$failures failing check(s)"; exit 1; fi

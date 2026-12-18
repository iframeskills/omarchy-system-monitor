#!/bin/sh
exec ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no \
  -o ClearAllForwardings=yes -o ForwardAgent=no -o ControlPath=none \
  -o ConnectTimeout=5 -o ServerAliveInterval=15 -o ServerAliveCountMax=2 \
  -- "$1" sh -s <<'REMOTE'
export LC_ALL=C
gpu_file=
round=0
for candidate in /sys/bus/pci/drivers/amdgpu/*:*/gpu_busy_percent; do
  if [ -r "$candidate" ]; then gpu_file=$candidate; break; fi
done
while :; do
  gpu=-
  if [ -n "$gpu_file" ]; then read -r gpu < "$gpu_file" || gpu=-; fi
  awk -v gpu="$gpu" '
    $1 == "cpu" { cpu=$0; nextfile }
    $1 == "MemTotal:" { total=$2 }
    $1 == "MemAvailable:" { available=$2; exit }
    END { printf "%s\t%s\t%s\t%s\n", cpu, total, available, gpu }
  ' /proc/stat /proc/meminfo || exit 1
  if [ "$round" -eq 0 ]; then
    {
      awk '$1 == "SwapTotal:" { total=$2 } $1 == "SwapFree:" { free=$2 } END { printf "capacity\t%s\t%s", total, free }' /proc/meminfo
      timeout 5 df -P -k -l -T 2>/dev/null | awk '{ printf "\t%s", $0 }'
      printf '\n'
    } || exit 1
  fi
  round=$(( (round + 1) % 4 ))
  sleep 15
done
REMOTE

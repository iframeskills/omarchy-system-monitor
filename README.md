# System Monitor for Omarchy

[![Omarchy 4.0+](https://img.shields.io/badge/Omarchy-4.0%2B-c6aa75?style=flat-square)](https://omarchy.org/manual/shell-plugins/)
[![MIT License](https://img.shields.io/badge/license-MIT-6aa6b2?style=flat-square)](LICENSE)

A low-overhead dashboard for the Omarchy bar. System Monitor reads Linux
metrics directly from `/proc` and `/sys`, so it stays responsive without a
background daemon or telemetry service.

![System Monitor dashboard preview](preview.png)

<p align="center"><sub>Built from a live Omarchy capture; system identifiers anonymized.</sub></p>

## Highlights

- Bar widget that shows CPU, memory and GPU by default, or one of them at a time
- Expandable dashboard for CPU, RAM, temperature, load, and uptime
- Platform sensor section on Apple Silicon (Asahi): every labelled SMC
  temperature and power rail, since no SoC die sensor exists there
- Fan control on Apple Silicon (optional, via the `asahi-fanctl` helper):
  live RPMs, SMC/Auto plus Quiet, Boost, Full, and custom heatpipe-power
  curve presets
- Bar `Temp` mode: heatpipe watts on Asahi (`HEAT`), package °C elsewhere
  (`TEMP`); never selected by Adaptive
- GPU utilization, temperature, and VRAM, with per-sensor vendor fallbacks
- Two-minute CPU, memory, and GPU history with per-core utilization
- Mirrored network throughput history on a shared scale
- Automatic disk discovery with live read and write rates
- Root, swap, and every mounted local disk in one capacity section, discovered automatically
- Configurable refresh intervals and warning thresholds
- Native Omarchy styling with no bundled theme or hard-coded palette

<p align="center">
  <img src="docs/screenshots/system-monitor-panel.png" alt="System Monitor panel with CPU, memory, temperature, network, disk throughput, and a capacity section listing the root filesystem, swap, and an auto-discovered boot partition" width="485">
</p>

## Install

System Monitor requires Omarchy 4.0 or newer with shell plugin support.

```sh
omarchy plugin add https://github.com/Harshith292002/omarchy-system-monitor.git --enable
```

The shell usually detects the plugin immediately. If the widget does not
appear, restart it once:

```sh
omarchy restart shell
```

## Use

| Action | Result |
| --- | --- |
| Left-click | Open or close the dashboard |
| Right-click | Cycle the bar display. The cycle includes `GPU` when available and `Paired` when a remote host is configured. |
| Middle-click | Open `btop` |
| `R` while open | Refresh metrics now |
| `B` while open | Open `btop` |

Both mode, the default, shows CPU, memory, and the GPU utilization and VRAM
when the card publishes them. Adaptive mode displays whichever of CPU or memory is currently under more
pressure. Warning and critical colors follow the active Omarchy theme. In Both
mode each reading has its own color: the theme's yellow from the warning
threshold, and its red from the critical threshold.

## Metrics

| Area | Source |
| --- | --- |
| CPU, per-core load, and uptime | `/proc/stat`, `/proc/loadavg`, `/proc/uptime` |
| Memory and swap | `/proc/meminfo` |
| Network throughput | `/proc/net/route`, `/proc/net/dev` |
| Disk throughput | `/proc/diskstats` and `/sys/class/block` |
| CPU temperature | `/sys/class/hwmon` (`coretemp`, `k10temp`, or `zenpower`) |
| Platform sensors (Apple Silicon/Asahi) | `/sys/class/hwmon` (`macsmc_hwmon` labelled temps and power rails) |
| GPU load, temperature, and VRAM | `/sys/class/drm/card*/device` (`gpu_busy_percent`, `hwmon`, `mem_info_vram_*`) |
| Filesystem capacity | `df -P -k -l -T`, also on the Paired server |

Temperature is shown when a supported package sensor is available. Apple
Silicon Macs on Asahi have none — the SoC's die temperatures live in the PMU,
not sysfs — so the headline tile there shows heatpipe power (the SMC's
estimate of the watts the SoC is dissipating; it tracks the warmth you feel
and drives the fan curves), the SENSORS section lists every labelled
`macsmc_hwmon` reading, and the bar tint follows heatpipe watts and the
hottest platform temperature. Disk
activity aggregates physical devices and ignores loop, RAM, zram, floppy, and
optical devices.

The capacity section lists the root filesystem, swap, and every other local
disk `df` reports. Pseudo filesystems (tmpfs, overlay, squashfs, and so on)
and network mounts are excluded by an on-disk-type allowlist, and subvolumes
or bind mounts on one device are shown once. Removable drives appear and
disappear as they are mounted. Nothing to configure.

Each GPU tile is gated on its own sensor, because vendors expose different
subsets:

| Driver | Utilization | Temperature | VRAM |
| --- | --- | --- | --- |
| `amdgpu` | yes | yes (`temp1_input`) | yes |
| `i915` (Intel, pre-Arc) | no | yes, kernel 6.12+ (`temp1_input`) | no |
| `xe` (Intel, Arc/Meteor Lake/Lunar Lake+) | no | yes, kernel 6.15+ (`temp2_input` — `xe` has no `temp1`) | no |
| `nouveau` | no | yes (`temp1_input`) | no |
| NVIDIA proprietary | no | no | no |

Only `amdgpu` publishes a device-wide utilization counter in sysfs. Intel
exposes utilization through the PMU or per-client `fdinfo`, both of which need
either elevated capabilities or per-process accounting. The NVIDIA proprietary
driver doesn't register a `hwmon` device at all — not even for temperature —
so every reading, utilization included, requires NVML (`nvidia-smi`). Reading
any of these would mean spawning a helper process on every sample, which this
plugin deliberately avoids, so a card that cannot be read is left out rather
than reported as idle, and NVIDIA is unsupported outright.

A card with a temperature sensor but no utilization counter still gets a
section, showing just the tiles it can fill. When nothing is readable, the
panel keeps its original layout untouched.

Cards are ranked so one publishing utilization wins outright, then by video
memory, which picks the discrete adapter on hybrid systems without hard-coding
device identifiers. Two temperature-only cards in one machine — an Intel iGPU
next to an Arc card, for instance — cannot currently be told apart, and the
first is used.

[docs/internals.md](docs/internals.md) explains the design choices in the code.

## Fan control (Apple Silicon, optional)

On Asahi machines the panel grows a FANS section when the `asahi-fanctl`
helper and its `asahi-fand` systemd daemon are installed. Nothing is
required for the monitoring features — without the helper the section
simply explains that control is unavailable.

| Preset | Behavior |
| --- | --- |
| Auto | Fans are handed back to the SMC's automatic curve (Apple's firmware) |
| Quiet | Idles at the fan minimum, ramps from 6 W, capped at ~65% of range |
| Boost | Audible ~30% floor even at idle, 100% of range by 14 W |
| Full | Maximum RPM |
| Custom | Your own curve: RPM scales between two bounds as heatpipe power crosses a watt window, with an optional always-at-least floor |

The presets are deliberately far apart — Quiet and Boost differ by more
than 1200 RPM at idle. Live RPM rows show the effect of a preset change
immediately. The sensors section charts the thermal headline (heatpipe
watts on Asahi, package temperature elsewhere) over a two-minute window.

### Heatpipe power (definition)

On Apple Silicon under Asahi, **heatpipe power** is the SMC’s estimate of
how many watts the SoC is dumping through its heatpipes. It is **not** die
temperature (°C) and **not** chassis skin temperature — those die sensors
are not exposed in sysfs. The HEAT tile and optional bar `Temp` mode show
this value because it is the best available proxy for SoC thermal load and
the same input the fan curves follow.

Why heatpipe power and not CPU temperature: Asahi does not expose SoC die
temperatures — they live in the PMU. The SMC's heatpipe power reading is an
estimate of the heat the SoC is dissipating, which makes it the best
available proxy for how hard the chip is working.

Safety model, in order: any platform sensor at or above the critical
threshold (default 70°C, `CRITICAL_TEMP_C` in `/etc/asahi-fand.conf`)
forces maximum RPM and sends a notification; stopping or crashing the
daemon hands every fan back to the SMC (`ExecStopPost`); and a suspend hook
restores automatic control before sleep. While a preset other than Auto is
active the SMC does **not** manage the fans — the bar widget tints to say
so.

The helper is invoked through a targeted sudoers rule
(`NOPASSWD: /usr/local/bin/asahi-fanctl`); it validates every argument
(mode whitelist, per-fan RPM bounds) before touching sysfs.

## Paired meters

In **Setup → Plugins → System Monitor**, enter the server’s SSH alias in **Remote SSH host** and select **Paired** under **Bar display**.
The alias must already work with noninteractive SSH and a known host key.
Each host gets labeled CPU, memory, and GPU meters.
Without a valid Remote SSH host the bar shows only the local meters, so a shared setup can select Paired and leave the host to each machine.
**Local host label** replaces this machine's hostname as its label.
Click the widget for full-width bars, exact percentages, and the age of the server sample.

Paired mode opens one SSH session and reads Linux CPU and memory counters and the first readable AMD GPU busy counter every 15 seconds.
The same session sends the server's swap and `df -P -k -l -T` output once a minute, so the capacity section shows the root filesystem, swap and local disks of each host under its name.
The server's disk read stops after 5 seconds; its disk rows stay until 3 minutes after the last full reading, then the section says `No disk reading`, and swap goes 3 minutes after the last reading.
The server needs no installed agent.
The first CPU reading appears after two samples.
A dash marks a missing reading.
After a disconnect or 45 seconds without a valid sample, the widget clears the server meters and retries with backoff.
The dashboard then shows `Offline` or `Stale` with the age of the last sample, also in place of the server's capacity rows.

## Configure

Open **Setup → Plugins → System Monitor** to change these values:

| Setting | Default | Range or behavior |
| --- | ---: | --- |
| Bar display | Both | `Adaptive`, `CPU`, `Memory`, `GPU`, `Both`, `Paired`, or `Icon` (glyph only; still tints at warning/critical) |
| Remote SSH host | Empty | SSH alias used by the Paired display |
| Local host label | Empty | Label for this machine in the Paired display; empty uses the hostname |
| Closed refresh | 5 s | 2–60 seconds |
| Open refresh | 2 s | 1–10 seconds |
| Warning threshold | 70% | 50–95% |
| Critical threshold | 90% | 60–100% |
| Network interface | Automatic | Leave empty to follow the default route |

## Update

```sh
omarchy plugin update harshith.system-monitor --yes
```

## Remove

```sh
omarchy plugin remove harshith.system-monitor --yes
```

Removing the plugin removes its widget and checkout. It does not change system
packages or files outside Omarchy's plugin configuration.

## Dependencies and privacy

There are no third-party packages or services to install. The plugin uses
`bash` and `df`, which are part of a standard Omarchy installation. The
Paired display also uses `ssh`. `btop` is
optional and is only launched when you request it. See [Development](#development)
for test requirements.

Monitoring stays on-device, except in the Paired display, which reads the
configured server over your own SSH connection. The plugin does not write a
metrics database, collect credentials, or send telemetry. Its only persistent
state is the widget configuration managed by Omarchy in
`~/.config/omarchy/shell.json`.

## Development

Validate the manifest and run the tests from a checkout. `make test` runs the
manifest JSON, the model tests, the QML logic tests, the comment check, the
sensor discovery fixtures and a QML smoke test that loads the popup in an
offscreen shell. The steps run at the same time. It needs `make`, `jq`, Node
18.1 or later, `quickshell` and the Omarchy shell in `/usr/share/omarchy/shell`.

```sh
omarchy plugin validate .
make test
```

No check compares a measured time with a limit. A busy machine can still exhaust the 10-second watchdog of the
QML smoke test and the bounded polling in `tests/makefile.test.js`, and the
test then fails. The QML smoke
test keeps object-count baselines at the top of `tests/qml-smoke.test.sh`. A
count is the number of objects the walk visits in the popup, not all the work of
building it. The test fails when a count is more than 5% above its baseline. It
also fails when a count is more than 5% below its baseline, and the message
gives the new count: lower the baseline to that count. The smoke test also fails
when its two polls (the main one and the one in paired mode) are not 10 ms or its watchdog is not 10 s, and when the
configured theme fade lasts longer than 200 ms. It does not catch work that
takes longer without building more objects. The fade check on the colour path
accepts 25% progress, not the final colour.
`tests/instruction-size.test.sh` fails when the skills and any `AGENTS.md` or
`CLAUDE.md` grow past a byte limit, because an agent reads them. Raise a limit or
a baseline only with the approval of the project owner.

Changes inside an installed plugin directory normally hot-reload. Restart the
shell if a QML component remains cached:

```sh
omarchy restart shell
```

## License

[MIT](LICENSE) © 2026 Harshith Chennupati.

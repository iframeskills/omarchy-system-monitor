const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const Model = require("../Metrics.js")

const root = path.join(__dirname, "..")

const sampleStat = [
  "cpu  3357 0 4323 422382 0 0 0 0 0 0",
  "cpu0 1000 0 500 100000 0 0 0 0 0 0",
  "cpu1 800 0 400 90000 0 0 0 0 0 0"
].join("\n")

const previousStat = [
  "cpu  3000 0 4000 400000 0 0 0 0 0 0",
  "cpu0 900 0 450 95000 0 0 0 0 0 0",
  "cpu1 700 0 350 85000 0 0 0 0 0 0"
].join("\n")

test("remote snapshots distinguish initial CPU, idle GPU and missing readings", () => {
  const first = Model.parseRemoteSample("cpu  10 0 0 90\t1000\t400\t0", null)
  assert.deepEqual(first.values, [-1, 60, 0])
  const next = Model.parseRemoteSample("cpu  19 0 0 91\t1000\t0\t94", first.snapshot)
  assert.deepEqual(next.values, [90, 100, 94])
  assert.deepEqual(Model.parseRemoteSample("cpu  19 0 0 91\t1000\t\t-", next.snapshot).values, [-1, -1, -1])
  assert.equal(Model.parseRemoteSample("login banner", next.snapshot), null)
})

test("cpu parser derives overall and per-core usage from consecutive samples", () => {
  const parsed = Model.parseCpu(sampleStat, Model.parseCpu(previousStat, null).snapshot)
  assert.ok(parsed.overall >= 0 && parsed.overall <= 100)
  assert.equal(parsed.cores.length, 2)
  assert.equal(parsed.cores[0].name, "CPU0")
})

test("memory parser converts kilobyte meminfo fields into byte totals", () => {
  const raw = [
    "MemTotal:       16384000 kB",
    "MemAvailable:    8192000 kB",
    "SwapTotal:       4194304 kB",
    "SwapFree:        2097152 kB"
  ].join("\n")
  const parsed = Model.parseMemory(raw)
  assert.equal(parsed.total, 16384000 * 1024)
  assert.equal(parsed.used, 8192000 * 1024)
  assert.equal(parsed.percent, 50)
  assert.equal(parsed.swapPercent, 50)
})

test("network parser follows the selected interface counters", () => {
  const raw = [
    "Inter-|   Receive                                                |  Transmit",
    " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
    "  lo: 1000 10 0 0 0 0 0 0 1000 10 0 0 0 0 0 0",
    "wlan0: 5000 20 0 0 0 0 0 0 7000 30 0 0 0 0 0 0"
  ].join("\n")
  assert.deepEqual(Model.parseNetwork(raw, "wlan0"), { rx: 5000, tx: 7000 })
  assert.equal(Model.parseDefaultInterface("Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\nwlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\n"), "wlan0")
})

test("configuration-derived labels cannot become rich text", () => {
  const crafted = "<img src=\"https://example.invalid/pixel?x=1&y='2'\">"
  assert.equal(
    Model.escapeMarkup(crafted),
    "&lt;img src=&quot;https://example.invalid/pixel?x=1&amp;y=&#39;2&#39;&quot;&gt;"
  )

  const qml = fs.readFileSync(path.join(root, "Panel.qml"), "utf8")
  assert.match(qml, /Model\.escapeMarkup\(metrics\.activeInterface\)/)
  const popup = fs.readFileSync(path.join(root, "MonitorContent.qml"), "utf8")
  assert.match(popup, /id: headingText[\s\S]{0,160}textFormat: Text\.PlainText/)
  assert.doesNotMatch(qml, /" · " \+ metrics\.activeInterface/)
})

test("discovery parser maps sensor probe output into runtime paths", () => {
  const raw = [
    "cpu_temp\t/sys/class/hwmon/hwmon2/temp1_input",
    "disk\tnvme0n1",
    "disk\tsda"
  ].join("\n")
  assert.deepEqual(Model.parseDiscovery(raw), {
    cpuTempPath: "/sys/class/hwmon/hwmon2/temp1_input",
    gpuBusyPath: "",
    gpuTempPath: "",
    gpuVramUsedPath: "",
    gpuVramTotalPath: "",
    devices: ["nvme0n1", "sda"],
    platformSensors: [],
    fans: []
  })
})

test("discovery parser captures gpu sensor paths alongside cpu and disks", () => {
  const raw = [
    "cpu_temp\t/sys/class/hwmon/hwmon3/temp1_input",
    "disk\tnvme0n1",
    "gpu_busy\t/sys/class/drm/card1/device/gpu_busy_percent",
    "gpu_temp\t/sys/class/drm/card1/device/hwmon/hwmon1/temp1_input",
    "gpu_vram_used\t/sys/class/drm/card1/device/mem_info_vram_used",
    "gpu_vram_total\t/sys/class/drm/card1/device/mem_info_vram_total"
  ].join("\n")
  const parsed = Model.parseDiscovery(raw)
  assert.equal(parsed.gpuBusyPath, "/sys/class/drm/card1/device/gpu_busy_percent")
  assert.equal(parsed.gpuTempPath, "/sys/class/drm/card1/device/hwmon/hwmon1/temp1_input")
  assert.equal(parsed.gpuVramTotalPath, "/sys/class/drm/card1/device/mem_info_vram_total")
  assert.deepEqual(parsed.devices, ["nvme0n1"])
  assert.deepEqual(parsed.platformSensors, [])
  assert.deepEqual(parsed.fans, [])
})

test("discovery parser captures macsmc fan records with bounds", () => {
  const nonNumericBoundsDropWholeRecord = "fan\t/sys/class/hwmon/hwmon2/fan3_input\t3\tBroken\tNaN\t0"
  const tabInLabelKeepsBoundsAsLastTwoFields = "fan\t/sys/class/hwmon/hwmon2/fan4_input\t4\tLeft\tRight\t1200\t6241"
  const raw = [
    "fan\t/sys/class/hwmon/hwmon2/fan1_input\t1\tFan 1\t1200\t5779",
    "fan\t/sys/class/hwmon/hwmon2/fan2_input\t2\tFan 2\t1200\t6241",
    nonNumericBoundsDropWholeRecord,
    tabInLabelKeepsBoundsAsLastTwoFields
  ].join("\n")
  assert.deepEqual(Model.parseDiscovery(raw).fans, [
    { path: "/sys/class/hwmon/hwmon2/fan1_input", targetPath: "/sys/class/hwmon/hwmon2/fan1_target", index: 1, label: "Fan 1", min: 1200, max: 5779 },
    { path: "/sys/class/hwmon/hwmon2/fan2_input", targetPath: "/sys/class/hwmon/hwmon2/fan2_target", index: 2, label: "Fan 2", min: 1200, max: 6241 },
    { path: "/sys/class/hwmon/hwmon2/fan4_input", targetPath: "/sys/class/hwmon/hwmon2/fan4_target", index: 4, label: "Left\tRight", min: 1200, max: 6241 }
  ])
})

test("discovery parser captures macsmc platform sensors with kind and label", () => {
  const unknownKindIsDropped = "platform_sensor\t/sys/class/hwmon/hwmon2/curr1_input\tcurr\tCharger Current"
  const everythingPastKindIsLabel = "platform_sensor\t/sys/class/hwmon/hwmon2/power4_input\tpower\tHeatpipe\tPower"
  const lineWithoutLabelIsSkipped = "platform_sensor\t/sys/class/hwmon/hwmon2/temp9_input\ttemp"
  const raw = [
    "platform_sensor\t/sys/class/hwmon/hwmon2/temp1_input\ttemp\tNAND Flash Temperature",
    "platform_sensor\t/sys/class/hwmon/hwmon2/power1_input\tpower\tTotal System Power",
    "platform_sensor\t/sys/class/hwmon/hwmon2/temp2_input\ttemp\tBattery Hotspot",
    unknownKindIsDropped,
    everythingPastKindIsLabel,
    lineWithoutLabelIsSkipped
  ].join("\n")
  const parsed = Model.parseDiscovery(raw)
  assert.equal(parsed.cpuTempPath, "")
  assert.deepEqual(parsed.platformSensors, [
    { path: "/sys/class/hwmon/hwmon2/temp1_input", kind: "temp", label: "NAND Flash Temperature" },
    { path: "/sys/class/hwmon/hwmon2/power1_input", kind: "power", label: "Total System Power" },
    { path: "/sys/class/hwmon/hwmon2/temp2_input", kind: "temp", label: "Battery Hotspot" },
    { path: "/sys/class/hwmon/hwmon2/power4_input", kind: "power", label: "Heatpipe\tPower" }
  ])
})

test("platform sensor values follow the hwmon ABI scale and reject junk", () => {
  assert.equal(Model.parseSensorValue("38500", "temp"), 38.5)
  assert.equal(Model.parseSensorValue("29970000", "power"), 29.97)
  const railAtRestReadsZeroNotMissing = 0
  assert.equal(Model.parseSensorValue("0", "power"), railAtRestReadsZeroNotMissing)
  assert.equal(Model.parseSensorValue("", "temp"), -1)
  assert.equal(Model.parseSensorValue("   ", "temp"), -1)
  assert.equal(Model.parseSensorValue(null, "temp"), -1)
  assert.equal(Model.parseSensorValue("abc", "temp"), -1)
  const negativeReadingIsMissing = -1
  assert.equal(Model.parseSensorValue("-3", "temp"), negativeReadingIsMissing)
})

test("gpu percent parser clamps to the 0-100 band and rejects missing readings", () => {
  assert.equal(Model.parseGpuPercent("6"), 6)
  assert.equal(Model.parseGpuPercent("150"), 100)
  const blankReadIsMissingNotIdle = -1
  assert.equal(Model.parseGpuPercent(""), blankReadIsMissingNotIdle)
  assert.equal(Model.parseGpuPercent("   "), -1)
  assert.equal(Model.parseGpuPercent(null), -1)
  assert.equal(Model.parseGpuPercent("abc"), -1)
  assert.equal(Model.parseGpuPercent("-3"), -1)
})

test("byte counter parser distinguishes zero from unavailable", () => {
  assert.equal(Model.parseByteCount("17095983104"), 17095983104)
  assert.equal(Model.parseByteCount("0"), 0)
  assert.equal(Model.parseByteCount(""), -1)
  assert.equal(Model.parseByteCount("nope"), -1)
})

test("filesystem discovery lists real local disks and skips pseudo mounts", () => {
  const raw = [
    "Filesystem     Type   1024-blocks      Used  Available Capacity Mounted on",
    "/dev/nvme0n1p2 ext4     491252516 200000000  266000000      43% /",
    "/dev/nvme0n1p1 vfat        523248     55000     468248      11% /boot",
    "tmpfs          tmpfs      8143972       120    8143852       1% /run",
    "/dev/sda1      xfs     1952559104 500000000 1452559104      26% /mnt/data",
    "efivarfs       efivarfs       128        50         74      41% /sys/firmware/efi/efivars"
  ].join("\n")
  const result = Model.parseFilesystems(raw)
  assert.deepEqual(result.map((entry) => entry.mount), ["/", "/boot", "/mnt/data"])
  assert.equal(result[0].total, 491252516 * 1024)
  assert.equal(result[0].used, 200000000 * 1024)
  assert.ok(result[0].percent > 40 && result[0].percent < 42)
  assert.ok(!("device" in result[0]))
})

test("filesystem discovery collapses subvolumes on one device to a single row", () => {
  const raw = [
    "Filesystem Type  1024-blocks      Used Available Capacity Mounted on",
    "/dev/sda2  btrfs   976302080 400000000 574000000      42% /",
    "/dev/sda2  btrfs   976302080 400000000 574000000      42% /home",
    "/dev/sda2  btrfs   976302080 400000000 574000000      42% /.snapshots",
    "/dev/sdb1  ext4    488384000 100000000 363000000      22% /mnt/backup"
  ].join("\n")
  const result = Model.parseFilesystems(raw)
  assert.deepEqual(result.map((entry) => entry.mount), ["/", "/mnt/backup"])
})

test("filesystem discovery always keeps the root entry even with an unlisted type", () => {
  const raw = [
    "Filesystem Type    1024-blocks     Used Available Capacity Mounted on",
    "overlay    overlay   61202244 20000000  41202244      33% /",
    "tmpfs      tmpfs      8143972      100   8143872       1% /tmp"
  ].join("\n")
  const result = Model.parseFilesystems(raw)
  assert.deepEqual(result.map((entry) => entry.mount), ["/"])
  assert.equal(result[0].total, 61202244 * 1024)
})

test("filesystem discovery marks a zero-block filesystem unavailable", () => {
  const raw = [
    "Filesystem Type 1024-blocks Used Available Capacity Mounted on",
    "/dev/sdz1  ext4           0    0         0        - /mnt/pending"
  ].join("\n")
  const result = Model.parseFilesystems(raw)
  assert.equal(result.length, 1)
  assert.equal(result[0].total, 0)
  assert.equal(result[0].percent, -1)
})

test("filesystem discovery tolerates empty df output", () => {
  assert.deepEqual(Model.parseFilesystems(""), [])
  assert.deepEqual(
    Model.parseFilesystems("Filesystem Type 1024-blocks Used Available Capacity Mounted on"),
    []
  )
})

test("auto-discovered mount labels cannot become rich text", () => {
  const qml = fs.readFileSync(path.join(root, "MonitorContent.qml"), "utf8")
  assert.match(qml, /id: capacityLabel[\s\S]{0,320}textFormat: Text\.PlainText/)
})

test("manifest describes a public bar widget with configurable thresholds", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"))
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.id, "harshith.system-monitor")
  assert.equal(manifest.version, "1.5.3")
  assert.equal(manifest.license, "MIT")
  assert.equal(manifest.homepage, "https://github.com/Harshith292002/omarchy-system-monitor")
  assert.equal(manifest.barWidget.defaultSection, "right")
  assert.ok(manifest.barWidget.schema.some((entry) => entry.key === "warningPercent"))
  const barMode = manifest.barWidget.schema.find((entry) => entry.key === "barMode")
  assert.ok(barMode.options.includes("GPU"))
  assert.ok(barMode.options.includes("Temp"))
  assert.ok(barMode.options.includes("Icon"))
})

test("panel exposes bar cycling, btop launch, and live hostname title", () => {
  const qml = fs.readFileSync(path.join(root, "Panel.qml"), "utf8")
  assert.match(qml, /function cycleBarMode\(\)/)
  assert.match(qml, /function launchBtop\(\)/)
  const popup = fs.readFileSync(path.join(root, "MonitorContent.qml"), "utf8")
  assert.match(popup, /metrics\.hostname !== "" \? metrics\.hostname : "System Monitor"/)
  assert.doesNotMatch(qml, /\/home\//)
})

test("repository does not ship machine-specific paths or secrets", () => {
  const tracked = [
    "Panel.qml",
    "Metrics.qml",
    "Metrics.js",
    "Sparkline.qml",
    "discover-sensors.sh",
    "manifest.json",
    "README.md",
    "MonitorPopup.qml",
    "MonitorContent.qml",
    "ShownReadings.qml",
    "FanRow.qml",
    "BuiltWhenNeeded.qml",
    "ActionButton.qml"
  ]
  for (const file of tracked) {
    const text = fs.readFileSync(path.join(root, file), "utf8")
    assert.doesNotMatch(text, /\/home\/[^/\s]+/)
    assert.doesNotMatch(text, /(api[_-]?key|password|secret|token)\s*[:=]/i)
  }
})

test("repository ships marketplace and README preview images", () => {
  const images = [
    "preview.png",
    "docs/screenshots/system-monitor-panel.png"
  ]
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

  for (const file of images) {
    const contents = fs.readFileSync(path.join(root, file))
    assert.deepEqual([...contents.subarray(0, 8)], pngSignature)
    assert.ok(contents.length > 10_000, `${file} should contain a real preview`)
  }
})

test("theme color parser reads hex colors from colors.toml", () => {
  const raw = [
    'mode = "dark"',
    'accent = "#f38d70"',
    'yellow = "#f9cc6c"',
    '  red   =   "#FD6883"  # comment',
    'broken = "not-a-color"'
  ].join("\n")
  const colors = Model.parseThemeColors(raw)
  assert.equal(colors.yellow, "#f9cc6c")
  assert.equal(colors.red, "#FD6883")
  assert.equal(colors.accent, "#f38d70")
  assert.equal(colors.mode, undefined)
  assert.equal(colors.broken, undefined)
  assert.deepEqual(Model.parseThemeColors(""), {})
})

test("alarm thresholds fall back to the defaults when a setting is not a finite number", () => {
  assert.deepEqual(Model.alarmThresholds("abc", "abc"), { warning: 70, critical: 90 })
  assert.deepEqual(Model.alarmThresholds(70, undefined), { warning: 70, critical: 90 })
  assert.deepEqual(Model.alarmThresholds(null, Infinity), { warning: 70, critical: 90 })
  assert.deepEqual(Model.alarmThresholds(80, 50), { warning: 60, critical: 61 })
  assert.deepEqual(Model.alarmThresholds(95, 90), { warning: 89, critical: 90 })
})

test("cpu parser reports exact usage, counting iowait as idle and steal as busy", () => {
  const before = [
    "cpu  1000 0 0 8000 0 0 0 0 0 0",
    "intr 500 1 2 3",
    "ctxt 900",
    "cpu2 100 0 0 800 100 0 0 0 0 0",
    "cpu10 100 0 0 800 100 0 0 0 0 0",
    "cpu1 100 0 0 800 100 0 0 0 0 0"
  ].join("\n")
  const after = [
    "cpu  1100 100 100 8300 200 0 0 100 50 50",
    "intr 900 1 2 3",
    "ctxt 1800",
    "cpu2 100 0 0 900 100 0 0 0 0 0",
    "cpu10 200 0 0 800 100 0 0 0 0 0",
    "cpu1 150 0 0 850 100 0 0 0 0 0"
  ].join("\n")
  const first = Model.parseCpu(before, null)
  assert.equal(first.overall, -1)
  assert.deepEqual(first.cores, [])
  const parsed = Model.parseCpu(after, first.snapshot)
  const busyIsUserNiceSystemAndSteal = 100 + 100 + 100 + 100
  const idleIsIdleAndIowait = 300 + 200
  assert.equal(parsed.overall, busyIsUserNiceSystemAndSteal * 100 / (busyIsUserNiceSystemAndSteal + idleIsIdleAndIowait))
  assert.deepEqual(parsed.cores, [
    { name: "CPU1", percent: 50 },
    { name: "CPU2", percent: 0 },
    { name: "CPU10", percent: 100 }
  ])
})

test("cpu parser skips a core whose counters did not move or went backwards", () => {
  const before = Model.parseCpu([
    "cpu  1000 0 0 9000 0 0 0 0 0 0",
    "cpu0 500 0 0 4500 0 0 0 0 0 0",
    "cpu1 500 0 0 4500 0 0 0 0 0 0"
  ].join("\n"), null).snapshot
  const unchangedCountersWouldDivideByZero = "cpu  1000 0 0 9000 0 0 0 0 0 0"
  const idleWentBackwards = "cpu0 900 0 0 4400 0 0 0 0 0 0"
  const counterReset = "cpu1 10 0 0 90 0 0 0 0 0 0"
  const parsed = Model.parseCpu([unchangedCountersWouldDivideByZero, idleWentBackwards, counterReset].join("\n"), before)
  assert.equal(parsed.overall, -1)
  assert.deepEqual(parsed.cores, [])
})

test("memory parser marks missing totals unavailable and never reports negative use", () => {
  assert.deepEqual(Model.parseMemory(""), {
    total: 0, used: 0, percent: -1, swapTotal: 0, swapUsed: 0, swapPercent: -1
  })
  const raw = [
    "MemTotal:        1000 kB",
    "MemAvailable:    1000 kB",
    "Active(anon):     200 kB",
    "SwapTotal:          0 kB",
    "SwapFree:           0 kB",
    "HugePages_Total:    0",
    ""
  ].join("\n")
  const parsed = Model.parseMemory(raw)
  assert.equal(parsed.used, 0)
  assert.equal(parsed.percent, 0)
  assert.equal(parsed.swapPercent, -1)
  const availableAboveTotal = Model.parseMemory("MemTotal: 1000 kB\nMemAvailable: 1500 kB\nSwapTotal: 100 kB\nSwapFree: 100 kB")
  assert.equal(availableAboveTotal.used, 0)
  assert.equal(availableAboveTotal.percent, -1)
  assert.equal(availableAboveTotal.swapUsed, 0)
  assert.equal(availableAboveTotal.swapPercent, 0)
})

test("default interface is the first default route through a gateway", () => {
  const header = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT"
  const route = (iface, destination, flags) => [iface, destination, "0101A8C0", flags, "0", "0", "100", "00000000", "0", "0", "0"].join("\t")
  const staticRouteViaGatewayIsNotDefault = route("eth1", "0000000A", "0003")
  const defaultWithoutGatewayFlag = route("wg0", "00000000", "0001")
  const gatewayFlagInHexWithDynamic = route("wlan0", "00000000", "0013")
  assert.equal(Model.parseDefaultInterface([header, staticRouteViaGatewayIsNotDefault, defaultWithoutGatewayFlag, gatewayFlagInHexWithDynamic, route("eno1", "00000000", "0003")].join("\n")), "wlan0")
  assert.equal(Model.parseDefaultInterface([header, route("docker0", "000011AC", "0001")].join("\n")), "")
  assert.equal(Model.parseDefaultInterface(""), "")
})

test("network parser reads counters glued to the colon and matches the whole name", () => {
  const raw = [
    "Inter-|   Receive                                                |  Transmit",
    " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
    "wlan0.5: 1 1 0 0 0 0 0 0 2 2 0 0 0 0 0 0",
    "  eth0:123456789012 99 0 0 0 0 0 0 987654321098 77 0 0 0 0 0 0",
    "  wlan0: 300 3 0 0 0 0 0 0 400 4 0 0 0 0 0 0",
    "  trunc: 1 2 3 4",
    "  notx8: 1 2 3 4 5 6 7 8",
    "  tx9: 1 2 3 4 5 6 7 8 9"
  ].join("\n")
  assert.deepEqual(Model.parseNetwork(raw, "eth0"), { rx: 123456789012, tx: 987654321098 })
  assert.deepEqual(Model.parseNetwork(raw, "wlan0"), { rx: 300, tx: 400 })
  assert.equal(Model.parseNetwork(raw, "trunc"), null)
  assert.equal(Model.parseNetwork(raw, "notx8"), null)
  assert.deepEqual(Model.parseNetwork(raw, "tx9"), { rx: 1, tx: 9 })
  assert.equal(Model.parseNetwork(raw, "missing"), null)
  assert.equal(Model.parseNetwork(raw, ""), null)
})

test("disk parser sums sectors of the watched whole disks as bytes", () => {
  const raw = [
    "   8       0 sda 328003 12168 1000 6862471 0 0 3000 0 0 543922 6862471 0 0 0 0 0 0",
    "   8       1 sda1 327929 12168 900 6862167 0 0 2000 0 0 543697 6862167 0 0 0 0 0 0",
    " 259       0 nvme0n1 2222770 42068 20 1165377 4134914 755189 40 6541015 1 2025742 8142601 0 0 0 0 195487 436208",
    "   7       0 loop0 10 0 5555 0 0 0 0 0 0 0 0 0 0 0 0 0 0",
    "   8      16 sdb 1 2 3 4"
  ].join("\n")
  assert.deepEqual(Model.parseDisk(raw, ["sda", "nvme0n1"]), { readBytes: 1020 * 512, writeBytes: 3040 * 512 })
  assert.deepEqual(Model.parseDisk(raw, ["nvme0n1"]), { readBytes: 20 * 512, writeBytes: 40 * 512 })
  const oldKernelShortLineIsIgnored = ["sdb"]
  assert.equal(Model.parseDisk(raw, oldKernelShortLineIsIgnored), null)
  assert.equal(Model.parseDisk(raw, []), null)
  assert.equal(Model.parseDisk("", ["sda"]), null)
})

test("load parser marks empty reads unavailable while preserving zero", () => {
  for (const raw of ["", "   ", "\n"]) {
    assert.deepEqual(Model.parseLoad(raw), { one: -1, five: -1, fifteen: -1 })
  }
  assert.deepEqual(Model.parseLoad("0 0 0\n"), { one: 0, five: 0, fifteen: 0 })
})

function seededRandom(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomWhitespace(random, minLength, maxLength) {
  const chars = [" ", "\t", "\n"]
  const length = minLength + Math.floor(random() * (maxLength - minLength + 1))
  let text = ""
  for (let i = 0; i < length; i++) text += chars[Math.floor(random() * chars.length)]
  return text
}

test("load parser property: any whitespace-only read is unavailable", () => {
  const random = seededRandom(20261209)
  for (let run = 0; run < 500; run++) {
    const raw = randomWhitespace(random, 0, 12)
    assert.deepEqual(Model.parseLoad(raw), { one: -1, five: -1, fifteen: -1 }, JSON.stringify(raw))
  }
})

test("load parser property: whitespace-separated non-negative triples round-trip", () => {
  const random = seededRandom(424242)
  for (let run = 0; run < 500; run++) {
    const hundredths = [0, 1, 2].map(() => Math.floor(random() * 100000))
    const raw = randomWhitespace(random, 0, 3)
      + hundredths.map(h => (h / 100).toFixed(2)).reduce((text, field) => text + randomWhitespace(random, 1, 3) + field)
      + randomWhitespace(random, 0, 3)
    const [one, five, fifteen] = hundredths.map(h => h / 100)
    assert.deepEqual(Model.parseLoad(raw), { one, five, fifteen }, JSON.stringify(raw))
  }
})

function randomCpuLine(random, base) {
  const counters = base.map(value => value + Math.floor(random() * 5000))
  return { counters, line: "cpu" + counters.map(value => " ".repeat(1 + Math.floor(random() * 2)) + value).join("") }
}

function randomCounters(random) {
  const count = 4 + Math.floor(random() * 7)
  return Array.from({ length: count }, () => Math.floor(random() * 1000000))
}

test("remote sample parser property: valid lines give bounded readings and exact memory", () => {
  const random = seededRandom(20261214)
  for (let run = 0; run < 500; run++) {
    const first = randomCpuLine(random, randomCounters(random))
    const second = randomCpuLine(random, first.counters)
    const total = 1 + Math.floor(random() * 64000000)
    const available = Math.floor(random() * (total + 1))
    const gpu = Math.floor(random() * 101)
    const previous = random() < 0.5 ? null : Model.parseRemoteSample(first.line + "\t1\t0\t0", null).snapshot
    const line = [second.line, total, available, gpu].join("\t")
    const record = Model.parseRemoteSample(line, previous)
    assert.ok(record, JSON.stringify(line))
    const [cpu, memory, shownGpu] = record.values
    assert.ok(cpu === -1 || (cpu >= 0 && cpu <= 100), JSON.stringify([line, cpu]))
    if (previous) assert.notEqual(cpu, -1, JSON.stringify(line))
    assert.equal(memory, 100 * (total - available) / total, JSON.stringify(line))
    assert.equal(shownGpu, gpu, JSON.stringify(line))
  }
})

test("remote sample parser property: lines without four tab fields or a cpu first field are rejected", () => {
  const random = seededRandom(1214)
  const badFirstFields = ["", "login banner", "cpu0 1 2 3 4", "cpux 1 2 3 4", "cpu 1 2 3", "Welcome to remote", "cpu 1 2 x 4"]
  for (let run = 0; run < 500; run++) {
    const valid = randomCpuLine(random, randomCounters(random)).line
    let fields
    if (random() < 0.5) {
      const count = [0, 1, 2, 3, 5, 6, 7][Math.floor(random() * 7)]
      fields = Array.from({ length: count }, (_, i) => i === 0 ? valid : String(Math.floor(random() * 1000)))
    } else {
      fields = [badFirstFields[Math.floor(random() * badFirstFields.length)], "1000", "400", "50"]
    }
    const line = fields.join("\t")
    assert.equal(Model.parseRemoteSample(line, null), null, JSON.stringify(line))
  }
})

test("remote sample parser property: a GPU field that is not 0 to 100 in digits is unavailable", () => {
  const random = seededRandom(424243)
  const junk = ["", "-", "abc", "1.5", "-3", " 50", "50 ", "0x10", "+7", "1e2"]
  for (let run = 0; run < 500; run++) {
    const gpu = random() < 0.5
      ? junk[Math.floor(random() * junk.length)]
      : String(101 + Math.floor(random() * 100000))
    const line = [randomCpuLine(random, randomCounters(random)).line, "1000", "400", gpu].join("\t")
    const record = Model.parseRemoteSample(line, null)
    assert.ok(record, JSON.stringify(line))
    assert.equal(record.values[2], -1, JSON.stringify(line))
  }
})

test("load and uptime parsers read the first fields and mark junk unavailable", () => {
  assert.deepEqual(Model.parseLoad("0.52 1.58 2.59 1/1234 5678\n"), { one: 0.52, five: 1.58, fifteen: 2.59 })
  assert.deepEqual(Model.parseLoad("x y z"), { one: -1, five: -1, fifteen: -1 })
  assert.deepEqual(Model.parseLoad("0.10 x"), { one: 0.1, five: -1, fifteen: -1 })
  assert.equal(Model.parseUptime("12345.67 54321.00\n"), 12345.67)
  assert.equal(Model.parseUptime(""), 0)
  assert.equal(Model.parseUptime("garbage"), 0)
  assert.equal(Model.parseUptime("-5 0"), 0)
})

test("history peak ignores junk points and never drops below zero", () => {
  assert.equal(Model.peakValue([{ value: 1 }, { value: 5 }, { value: NaN }, { value: 3 }]), 5)
  assert.equal(Model.peakValue([{ value: 0.5 }, { value: 0.25 }]), 0.5)
  assert.equal(Model.peakValue([{ value: -4 }]), 0)
  assert.equal(Model.peakValue([]), 0)
  assert.equal(Model.peakValue(null), 0)
})

test("busiest core is the highest finite core percent, or -1 without cores", () => {
  assert.equal(Model.maximumPercent([{ percent: 20 }, { percent: 75 }, { percent: "x" }, { percent: 40 }]), 75)
  assert.equal(Model.maximumPercent([{ percent: 90 }, { percent: 10 }]), 90)
  assert.equal(Model.maximumPercent([{ percent: 0 }]), 0)
  assert.equal(Model.maximumPercent([]), -1)
  assert.equal(Model.maximumPercent(undefined), -1)
})

test("sysfs readers treat a bare newline as unavailable and zero as a real reading", () => {
  assert.equal(Model.parseByteCount("\n"), -1)
  assert.equal(Model.parseByteCount("-5"), -1)
  assert.equal(Model.parseGpuPercent("0\n"), 0)
  assert.equal(Model.parseGpuPercent("0.5"), 0.5)
})

test("alarm thresholds treat blank settings as unset", () => {
  assert.deepEqual(Model.alarmThresholds("   ", ""), { warning: 70, critical: 90 })
  assert.deepEqual(Model.alarmThresholds(null, null), { warning: 70, critical: 90 })
  assert.deepEqual(Model.alarmThresholds("75", "95"), { warning: 75, critical: 95 })
})

test("markup escaping turns a missing value into empty text", () => {
  assert.equal(Model.escapeMarkup(undefined), "")
  assert.equal(Model.escapeMarkup(null), "")
  assert.equal(Model.escapeMarkup(0), "0")
})

test("theme parser reads the first line and ignores commented-out colors", () => {
  const raw = [
    'foreground = "#cdd6f4"',
    'red = "#f38ba8"',
    '# red = "#000000"',
    'background = "#1e1e2eff"'
  ].join("\n")
  assert.deepEqual(Model.parseThemeColors(raw), { foreground: "#cdd6f4", red: "#f38ba8", background: "#1e1e2eff" })
})

test("discovery parser keeps the vram used path and drops malformed fan records", () => {
  const raw = [
    "gpu_vram_used\t/sys/class/drm/card1/device/mem_info_vram_used",
    "fan\t/sys/class/hwmon/hwmon2/fan1_input\t1\t5779",
    "fan\t/sys/class/hwmon/hwmon2/fan0_input\t0\tFan 0\t1200\t5779",
    "fan\t/sys/class/hwmon/hwmon2/fan2_input\t2\t\t0\t0"
  ].join("\n")
  const parsed = Model.parseDiscovery(raw)
  assert.equal(parsed.gpuVramUsedPath, "/sys/class/drm/card1/device/mem_info_vram_used")
  assert.deepEqual(parsed.fans, [
    { path: "/sys/class/hwmon/hwmon2/fan2_input", targetPath: "/sys/class/hwmon/hwmon2/fan2_target", index: 2, label: "Fan 2", min: 0, max: 0 }
  ])
})

test("filesystem discovery keeps separate devices of one type and the shortest mount per device", () => {
  const raw = [
    "Filesystem Type 1024-blocks Used Available Capacity Mounted on",
    "/dev/sda2  btrfs  1000 0 1000 0% /home",
    "/dev/sda2  btrfs  1000 0 1000 0% /",
    "/dev/sdb1  ext4   2000 2500 0 100% /mnt/a",
    "/dev/sdb1  ext4   2000 2500 0 100% /mnt/b",
    "/dev/sdc1  ext4   4000 1000 3000 25% /mnt/c"
  ].join("\n")
  const result = Model.parseFilesystems(raw)
  assert.deepEqual(result.map((entry) => entry.mount), ["/", "/mnt/a", "/mnt/c"])
  assert.equal(result[0].percent, 0)
  const usedAboveTotalCapsAtFull = 100
  assert.equal(result[1].percent, usedAboveTotalCapsAtFull)
  assert.equal(result[2].percent, 25)
})

function parsingWork(context, parse) {
  const split = String.prototype.split
  const exec = RegExp.prototype.exec
  const work = { pieces: 0, regexRuns: 0 }
  const splitSpy = context.mock.method(String.prototype, "split", function(...args) {
    const pieces = split.apply(this, args)
    work.pieces += pieces.length
    return pieces
  })
  const execSpy = context.mock.method(RegExp.prototype, "exec", function(...args) {
    work.regexRuns++
    return exec.apply(this, args)
  })
  try {
    work.result = parse()
  } finally {
    splitSpy.mock.restore()
    execSpy.mock.restore()
  }
  return work
}

function assertWithinFivePercent(actual, baseline, what) {
  const limit = Math.floor(baseline * 1.05)
  assert.ok(actual <= limit, `${what}: ${actual}, the limit is ${limit} (5% above the baseline ${baseline})`)
}

test("cpu parser splits only the cpu lines and not the long interrupt line", context => {
  const cpuLines = busy => ["cpu ", ...Array.from({ length: 16 }, (_, core) => "cpu" + core)]
    .map(label => `${label} ${busy} 0 0 900 0 0 0 0 0 0`)
  const otherLines = ["intr 1096 " + Array(1096).fill("1").join(" "), "ctxt 1", "btime 1", "processes 1",
    "procs_running 1", "procs_blocked 0", "softirq 1 2 3 4 5 6 7 8 9 10 11", "cpufreq 9 9 9 9", ""]
  const before = Model.parseCpu(cpuLines(100).join("\n"), null).snapshot
  const after = cpuLines(200).concat(otherLines).join("\n")
  const work = parsingWork(context, () => Model.parseCpu(after, before))
  assert.equal(work.result.overall, 100)
  assert.equal(work.result.cores.length, 16)
  assert.equal(Object.keys(work.result.snapshot).length, 17)
  const lines = 17 + otherLines.length
  const fieldsInCpuLines = 17 * 11
  assertWithinFivePercent(work.pieces, lines + fieldsInCpuLines, "pieces of text")
})

test("memory parser stops after the last field that it needs", context => {
  const otherFields = (count, name) => Array.from({ length: count }, (_, index) => `${name}${index}: 7 kB`)
  const raw = ["MemTotal: 1000 kB", "MemFree: 100 kB", "MemAvailable: 400 kB", ...otherFields(11, "Active"),
    "SwapTotal: 200 kB", "SwapFree: 50 kB", ...otherFields(44, "Other")].join("\n")
  const work = parsingWork(context, () => Model.parseMemory(raw))
  assert.equal(work.result.percent, 60)
  assert.equal(work.result.swapPercent, 75)
  assertWithinFivePercent(work.regexRuns, 16, "lines read")
  assert.deepEqual(Model.parseMemory(raw.split("\n").reverse().join("\n")), work.result)
})

test("disk parser splits only the lines of the watched disks", context => {
  const diskLine = name => `   8       0 ${name} 1 2 3000 4 5 6 7000 8 0 9 10 0 0 0 0 0 0`
  const raw = ["sda", "sda1", "sda2", "dm-0", "loop0", "loop1", "zram0", "nvme0n1", "nvme0n1p1"].map(diskLine).join("\n")
  const work = parsingWork(context, () => Model.parseDisk(raw, ["nvme0n1"]))
  assert.deepEqual(work.result, { readBytes: 3000 * 512, writeBytes: 7000 * 512 })
  assertWithinFivePercent(work.pieces, 9 + 20, "pieces of text")
})

const serverDf = [
  "Filesystem       Type     1024-blocks      Used Available Capacity Mounted on",
  "dev              devtmpfs     7949248         0   7949248       0% /dev",
  "run              tmpfs        8110312     13256   8097056       1% /run",
  "efivarfs         efivarfs         128        78        46      63% /sys/firmware/efi/efivars",
  "/dev/mapper/root btrfs      247943168 183965216  61429568      75% /",
  "tmpfs            tmpfs        8110312      1056   8109256       1% /dev/shm",
  "/dev/mapper/root btrfs      247943168 183965216  61429568      75% /var/log",
  "/dev/mapper/root btrfs      247943168 183965216  61429568      75% /home",
  "tmpfs            tmpfs        8110312    321036   7789276       4% /tmp",
  "/dev/sda1        vfat         2093040    304652   1788388      15% /boot",
  "tmpfs            tmpfs        1622060     51652   1570408       4% /run/user/1000"
]

function capacityLine(swapTotal, swapFree, dfLines) {
  return ["capacity", swapTotal, swapFree].concat(dfLines).join("\t")
}

test("a capacity line from the paired host gives its root, swap and other local disks", () => {
  const capacity = Model.parseRemoteCapacity(capacityLine("24334600", "23988844", serverDf))
  assert.deepEqual(capacity.root, { mount: "/", total: 247943168 * 1024, used: 183965216 * 1024, percent: 100 * 183965216 / 247943168 })
  assert.deepEqual(capacity.extras.map(entry => entry.mount), ["/boot"])
  assert.equal(capacity.extras[0].used, 304652 * 1024)
  assert.deepEqual(capacity.swap, { total: 24334600 * 1024, used: (24334600 - 23988844) * 1024, percent: 100 * (24334600 - 23988844) / 24334600 })
})

test("a capacity line without swap or df rows shows no swap and no disks", () => {
  assert.deepEqual(Model.parseRemoteCapacity("capacity\t0\t0"), { root: null, extras: [], swap: { total: 0, used: 0, percent: -1 } })
  assert.deepEqual(Model.parseRemoteCapacity(capacityLine("", "", [serverDf[0]])).swap, { total: 0, used: 0, percent: -1 })
})

function randomDfRow(random) {
  const types = ["btrfs", "ext4", "vfat", "xfs", "tmpfs", "devtmpfs", "efivarfs", "overlay", "fuse.sshfs"]
  const mounts = ["/", "/home", "/boot", "/mnt/data", "/mnt/My Disk", "/run", "/tmp", "/var/log"]
  const total = Math.floor(random() * 4000000000)
  const used = Math.floor(random() * (total + 1))
  const device = random() < 0.3 ? "tmpfs" : "/dev/sd" + "abc"[Math.floor(random() * 3)] + (1 + Math.floor(random() * 2))
  return [device, types[Math.floor(random() * types.length)], total, used, total - used, "1%", mounts[Math.floor(random() * mounts.length)]].join(" ")
}

test("remote line property: each line is read as either a load sample or a capacity reading, never both", () => {
  const random = seededRandom(20261218)
  for (let run = 0; run < 500; run++) {
    const rows = [serverDf[0]].concat(Array.from({ length: Math.floor(random() * 8) }, () => randomDfRow(random)))
    const capacity = capacityLine(String(Math.floor(random() * 64000000)), String(Math.floor(random() * 64000000)), rows)
    const sample = [randomCpuLine(random, randomCounters(random)).line, "1000", "400", "50"].join("\t")
    assert.equal(Model.parseRemoteSample(capacity, null), null, JSON.stringify(capacity))
    assert.ok(Model.parseRemoteCapacity(capacity), JSON.stringify(capacity))
    assert.equal(Model.parseRemoteCapacity(sample), null, JSON.stringify(sample))
    assert.ok(Model.parseRemoteSample(sample, null), JSON.stringify(sample))
  }
})

test("remote line property: capacity swap reads back the sent total and used, or none when the fields are not valid", () => {
  const random = seededRandom(1218)
  const junk = ["", "-", "abc", "1.5", "-3", " 50", "0x10", "1e2"]
  for (let run = 0; run < 500; run++) {
    const total = Math.floor(random() * 64000000)
    const free = Math.floor(random() * 64000000)
    const totalField = random() < 0.2 ? junk[Math.floor(random() * junk.length)] : String(total)
    const freeField = random() < 0.2 ? junk[Math.floor(random() * junk.length)] : String(free)
    const swap = Model.parseRemoteCapacity(capacityLine(totalField, freeField, [serverDf[0]])).swap
    const valid = totalField === String(total) && freeField === String(free) && total > 0 && free <= total
    const expected = valid
      ? { total: total * 1024, used: (total - free) * 1024, percent: 100 * (total - free) / total }
      : { total: 0, used: 0, percent: -1 }
    assert.deepEqual(swap, expected, JSON.stringify([totalField, freeField]))
  }
})

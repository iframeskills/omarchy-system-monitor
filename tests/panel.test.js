const test = require("node:test")
const assert = require("node:assert/strict")
const { loadQmlFunctions } = require("./qml-functions.js")

const GiB = 1024 * 1024 * 1024

const FUNCTIONS = [
  "percent", "padPercent", "padThermalBarValue", "thermalBarName", "formatBytes", "formatPair",
  "formatRate", "formatUptime", "loadText", "thermalTileIsWatts", "thermalTileValue",
  "thermalTileDetail", "thermalTileMeter", "thermalTileMeterColor", "thermalTileAlarming",
  "headlineTempText", "temperatureSourceLabel", "temperatureBandMeter", "fanRpmText",
  "fansSummaryText", "gpuVramPercent", "shortDiskName", "diskLabelText", "mountBasename",
  "mountLabel", "levelColor", "stressColor", "barSegments", "barLabel", "cycleBarMode",
  "isPrimaryPlatformSensor", "visiblePlatformSensors", "hiddenPlatformSensorCount",
  "gpuTemperatureText", "gpuVramDetail", "tooltipText", "hoverTooltipText"
]

const BINDINGS = ["remoteHost", "alarmThresholds", "warningThreshold", "criticalThreshold", "hasGpuUsage", "hasGpuTemperature", "hasGpuVram", "hasGpu"]

const STRESS_COLORS = { normal: "foreground", warning: "stress-warning", critical: "stress-critical" }

function panel(metrics, overrides) {
  const state = Object.assign({
    root: { muted: "muted", urgent: "urgent", warningColor: "warning", accent: "accent", foreground: "foreground", showAllPlatformSensors: false },
    metrics: Object.assign({
      cpuPercent: -1, memoryPercent: -1, gpuPercent: -1, cpuTemperature: -1, gpuTemperature: -1, heatpipeWatts: -1,
      hottestPlatformTemp: -1, hottestPlatformSensor: null, gpuVramTotal: 0, gpuVramUsed: -1,
      loadOne: -1, loadFive: -1, loadFifteen: -1, fansManual: false, fanMode: "auto",
      fanCtlAvailable: true, fanControlUnlocked: true, fanStatus: null, diskDevices: [],
      extraFilesystems: [], platformSensors: [], hasPlatformSensors: false, fans: [], activeInterface: "",
      networkDownBps: -1, networkUpBps: -1, diskReadBps: -1, diskWriteBps: -1
    }, metrics),
    button: { vertical: false },
    barMode: "Adaptive",
    setting: (key, fallback) => fallback,
    settings: { barMode: "Adaptive" },
    bar: null,
    moduleName: "harshith.system-monitor"
  }, overrides)
  const loaded = loadQmlFunctions("Panel.qml", FUNCTIONS, state, BINDINGS)
  Object.assign(loaded.scope.root, loaded.fns)
  return loaded
}

test("byte sizes step up at exactly 1024 and keep one decimal for small or huge values", () => {
  const { fns } = panel()
  assert.equal(fns.formatBytes(0), "0.0 B")
  assert.equal(fns.formatBytes(1023), "1023 B")
  assert.equal(fns.formatBytes(1024), "1.0 KiB")
  assert.equal(fns.formatBytes(1536), "1.5 KiB")
  assert.equal(fns.formatBytes(150 * 1024), "150 KiB")
  assert.equal(fns.formatBytes(5.5 * GiB), "5.5 GiB")
  assert.equal(fns.formatBytes(2048 * 1024 * GiB), "2048.0 TiB")
  assert.equal(fns.formatBytes(-1), "—")
  assert.equal(fns.formatBytes("junk"), "—")
  assert.equal(fns.formatRate(2048), "2.0 KiB/s")
  assert.equal(fns.formatRate(-1), "—")
})

test("used and total sizes share the unit of the total", () => {
  const { fns } = panel()
  assert.equal(fns.formatPair(8 * GiB, 16 * GiB), "8.0 / 16.0 GiB")
  assert.equal(fns.formatPair(512 * 1024 * 1024, 1000 * 1024 * 1024), "512 / 1000 MiB")
  assert.equal(fns.formatPair(1, 0), "—")
})

test("uptime shows days and hours, then hours and minutes, then minutes", () => {
  const { fns } = panel()
  assert.equal(fns.formatUptime(59), "0m")
  assert.equal(fns.formatUptime(3599), "59m")
  assert.equal(fns.formatUptime(3600), "1h 0m")
  assert.equal(fns.formatUptime(86400), "1d 0h")
  assert.equal(fns.formatUptime(90061), "1d 1h")
  assert.equal(fns.formatUptime(-60), "—")
  assert.equal(fns.formatUptime("junk"), "—")
})

test("percent text rounds, pads to the bar width and marks missing values", () => {
  const { fns } = panel()
  assert.equal(fns.percent(42.4), "42%")
  assert.equal(fns.percent(0), "0%")
  assert.equal(fns.percent(-1), "—")
  assert.equal(fns.padPercent(5), "  5%")
  assert.equal(fns.padPercent(100), "100%")
  assert.equal(fns.padPercent(-1), "  —")
  assert.equal(panel({ loadOne: 0.5, loadFive: 1.25, loadFifteen: -1 }).fns.loadText(), "0.50 / 1.25 / —")
})

test("meter colors switch at the warning and critical values themselves, 70 and 90 percent by default", () => {
  const { fns } = panel()
  assert.equal(fns.levelColor(84.9, 85, 95), "accent")
  assert.equal(fns.levelColor(85, 85, 95), "warning")
  assert.equal(fns.levelColor(95, 85, 95), "urgent")
  assert.equal(fns.levelColor(-1, 85, 95), "muted")
  assert.equal(fns.stressColor(69.9, STRESS_COLORS), "foreground")
  assert.equal(fns.stressColor(70, STRESS_COLORS), "stress-warning")
  assert.equal(fns.stressColor(89.9, STRESS_COLORS), "stress-warning")
  assert.equal(fns.stressColor(90, STRESS_COLORS), "stress-critical")
  assert.equal(fns.stressColor(NaN, STRESS_COLORS), "foreground")
})

test("adaptive bar shows the busier of cpu and memory, cpu on a tie", () => {
  assert.equal(panel({ cpuPercent: 30, memoryPercent: 60 }).fns.barLabel(), "RAM  60%")
  assert.equal(panel({ cpuPercent: 60, memoryPercent: 30 }).fns.barLabel(), "CPU  60%")
  assert.equal(panel({ cpuPercent: 50, memoryPercent: 50 }).fns.barLabel(), "CPU  50%")
})

test("fixed bar modes show their own metric", () => {
  const metrics = { cpuPercent: 7, memoryPercent: 61, gpuPercent: 12, gpuVramTotal: 8 * GiB, gpuVramUsed: 2 * GiB, cpuTemperature: 64.6 }
  assert.equal(panel(metrics, { barMode: "CPU" }).fns.barLabel(), "CPU   7%")
  assert.equal(panel(metrics, { barMode: "Memory" }).fns.barLabel(), "RAM  61%")
  assert.equal(panel(metrics, { barMode: "GPU" }).fns.barLabel(), "GPU  12%")
  assert.equal(panel(metrics, { barMode: "Temp" }).fns.barLabel(), "TEMP  65°")
  assert.equal(panel(metrics, { barMode: "Both" }).fns.barLabel(), "CPU 7% | MEM 61% | GPU 12% | VRAM 25%")
  assert.equal(panel({ cpuPercent: 7, memoryPercent: 61, gpuVramTotal: 8 * GiB }, { barMode: "Both" }).fns.barLabel(), "CPU 7% | MEM 61%")
})

test("vertical bar shows a bare number for the selected metric", () => {
  const vertical = { button: { vertical: true } }
  assert.equal(panel({ cpuPercent: 30.4, memoryPercent: 60.6 }, vertical).fns.barLabel(), "61")
  assert.equal(panel({ cpuPercent: 30.4 }, Object.assign({ barMode: "CPU" }, vertical)).fns.barLabel(), "30")
  assert.equal(panel({ hottestPlatformTemp: 49.6 }, Object.assign({ barMode: "Temp" }, vertical)).fns.barLabel(), "50")
  assert.equal(panel({ heatpipeWatts: 12.4 }, Object.assign({ barMode: "Temp" }, vertical)).fns.barLabel(), "12")
  assert.equal(panel({}, Object.assign({ barMode: "GPU" }, vertical)).fns.barLabel(), "—")
})

test("right-click cycles through every mode in order and skips GPU without a GPU", () => {
  const withGpu = ["Adaptive", "CPU", "Memory", "GPU", "Temp", "Both", "Icon", "Adaptive"]
  for (let i = 0; i < withGpu.length - 1; i++) {
    const { fns, scope } = panel({ gpuPercent: 0 }, { barMode: withGpu[i] })
    fns.cycleBarMode()
    assert.equal(scope.settings.barMode, withGpu[i + 1])
  }
  const withoutGpu = panel({}, { barMode: "Memory" })
  withoutGpu.fns.cycleBarMode()
  assert.equal(withoutGpu.scope.settings.barMode, "Temp")
  const unknown = panel({}, { barMode: "Legacy" })
  unknown.fns.cycleBarMode()
  assert.equal(unknown.scope.settings.barMode, "Adaptive")
})

test("the configured remote adds Paired after Both", () => {
  const { fns, scope } = panel({}, { barMode: "Both", setting: (key, fallback) => key === "remoteHost" ? "server" : fallback })
  fns.cycleBarMode()
  assert.equal(scope.settings.barMode, "Paired")
})

test("right-click saves the next mode through the shell", () => {
  const saved = []
  const shell = { updateEntryInline: (name, settings) => saved.push([name, settings.barMode]) }
  const { fns } = panel({}, { barMode: "Icon", bar: { shell } })
  fns.cycleBarMode()
  assert.deepEqual(saved, [["harshith.system-monitor", "Adaptive"]])
})

test("thermal tile alarms at 95 degrees or 25 watts and falls back to the warmest sensor", () => {
  assert.equal(panel({ cpuTemperature: 94.9 }).fns.thermalTileAlarming(), false)
  assert.equal(panel({ cpuTemperature: 95 }).fns.thermalTileAlarming(), true)
  assert.equal(panel({ hottestPlatformTemp: 95 }).fns.thermalTileAlarming(), true)
  assert.equal(panel({ heatpipeWatts: 24.9 }).fns.thermalTileAlarming(), false)
  assert.equal(panel({ heatpipeWatts: 25 }).fns.thermalTileAlarming(), true)
  assert.equal(panel({ cpuTemperature: 85 }).fns.thermalTileDetail(), "Warm")
  assert.equal(panel({ cpuTemperature: 84 }).fns.thermalTileDetail(), "Normal")
  assert.equal(panel({ cpuTemperature: 85 }).fns.thermalTileMeterColor(), "warning")
  assert.equal(panel({ heatpipeWatts: 15 }).fns.thermalTileMeterColor(), "warning")
  assert.equal(panel({ heatpipeWatts: 15 }).fns.thermalTileValue(), "15.0 W")
  assert.equal(panel({ heatpipeWatts: 15 }).fns.thermalTileMeter(), 50)
  assert.equal(panel({ heatpipeWatts: 45 }).fns.thermalTileMeter(), 100)
  assert.equal(panel({ heatpipeWatts: 15 }).fns.padThermalBarValue(), "15.0W")
  assert.equal(panel({ heatpipeWatts: 15 }).fns.thermalBarName(), "HEAT")
  const sensor = { label: "NAND Flash Temperature", value: 51 }
  const warmest = panel({ hottestPlatformTemp: 51, hottestPlatformSensor: sensor })
  assert.equal(warmest.fns.thermalTileValue(), "51°C")
  assert.equal(warmest.fns.thermalTileDetail(), "warmest: NAND Flash")
  assert.equal(panel({ hasPlatformSensors: true }).fns.thermalTileDetail(), "No SoC sensor")
  assert.equal(panel().fns.thermalTileDetail(), "Unavailable")
  assert.equal(panel().fns.padThermalBarValue(), "  —")
})

test("temperature meter maps 30 to 100 degrees onto 0 to 100 percent", () => {
  const { fns } = panel()
  assert.equal(fns.temperatureBandMeter(65), 50)
  assert.equal(fns.temperatureBandMeter(20), 0)
  assert.equal(fns.temperatureBandMeter(120), 100)
  assert.equal(fns.temperatureBandMeter(-1), -1)
})

test("tooltip temperature prefers the cpu, then heatpipe watts, then the warmest sensor", () => {
  assert.equal(panel({ cpuTemperature: 61.5, heatpipeWatts: 9 }).fns.headlineTempText(), "62°C")
  assert.equal(panel({ heatpipeWatts: 9, hottestPlatformTemp: 40 }).fns.headlineTempText(), "heat 9.0 W")
  assert.equal(panel({ hottestPlatformTemp: 40 }).fns.headlineTempText(), "warmest 40°C")
  assert.equal(panel().fns.headlineTempText(), "—")
})

const TOOLTIP_HINT = "Right-click cycles display · Middle-click opens btop"

test("tooltip lists every reading and escapes the interface name", () => {
  const { fns } = panel({
    cpuPercent: 12, memoryPercent: 34, cpuTemperature: 56, gpuPercent: 7, gpuTemperature: 48,
    gpuVramTotal: 8 * GiB, gpuVramUsed: 2 * GiB, fans: [{ rpm: 2417.4 }, { rpm: -1 }],
    loadOne: 1, loadFive: 2, loadFifteen: 3, activeInterface: "<b>eth0</b>",
    networkDownBps: 2048, networkUpBps: 1024, diskReadBps: 0, diskWriteBps: 4096
  })
  assert.deepEqual(fns.tooltipText().split("\n"), [
    "CPU 12% · RAM 34% · 56°C",
    "GPU 7% · 48°C · VRAM 2.0 / 8.0 GiB",
    "Fans 2417 RPM / — · SMC",
    "Load 1.00 / 2.00 / 3.00 · &lt;b&gt;eth0&lt;/b&gt;",
    "Net ↓ 2.0 KiB/s ↑ 1.0 KiB/s",
    "Disk R 0.0 B/s · W 4.0 KiB/s",
    TOOLTIP_HINT
  ])
})

test("tooltip leaves out the gpu, fan and interface parts that have no reading", () => {
  assert.deepEqual(panel().fns.tooltipText().split("\n"), [
    "CPU — · RAM — · —", "Load — / — / —", "Net ↓ — ↑ —", "Disk R — · W —", TOOLTIP_HINT
  ])
  assert.equal(panel({ gpuTemperature: 48 }).fns.tooltipText().split("\n")[1], "GPU 48°C")
  assert.equal(panel({ fans: [{ rpm: 900 }], fansManual: true, fanMode: "boost" }).fns.tooltipText().split("\n")[1], "Fans 900 RPM · boost")
})

test("tooltip text exists only under the pointer, or always when the shell does not report hover", () => {
  const { fns } = panel({ cpuPercent: 12 })
  assert.equal(fns.hoverTooltipText({ tooltipHovered: false }), "")
  assert.equal(fns.hoverTooltipText({ tooltipHovered: true }), fns.tooltipText())
  assert.equal(fns.hoverTooltipText({}), fns.tooltipText())
})

test("fan text shows the target only under manual control", () => {
  assert.equal(panel().fns.fanRpmText({ rpm: 2417.4, target: 3000 }), "2417 RPM")
  assert.equal(panel({ fansManual: true }).fns.fanRpmText({ rpm: 2417, target: 3000 }), "2417 RPM · tgt 3000")
  assert.equal(panel({ fansManual: true }).fns.fanRpmText({ rpm: 2417, target: 0 }), "2417 RPM")
  assert.equal(panel().fns.fanRpmText({ rpm: -1 }), "—")
  assert.equal(panel({ fanCtlAvailable: false }).fns.fansSummaryText(), "monitor only")
  assert.equal(panel({ fanControlUnlocked: false }).fns.fansSummaryText(), "locked · SMC auto")
  assert.equal(panel({ fanStatus: { daemon: { active: false } } }).fns.fansSummaryText(), "daemon down")
  assert.equal(panel({ fanMode: "" }).fns.fansSummaryText(), "SMC auto")
  assert.equal(panel({ fanMode: "custom" }).fns.fansSummaryText(), "manual · custom")
})

test("platform sensor list shows the primary sensors, or all when none is primary", () => {
  const sensors = [
    { label: "Heatpipe Power" }, { label: "NAND Flash Temperature" }, { label: "Battery Hotspot" },
    { label: "Charger Current" }, { label: "Total System Power" }
  ]
  const primary = panel({ platformSensors: sensors })
  assert.deepEqual(primary.fns.visiblePlatformSensors().map((s) => s.label), ["Heatpipe Power", "Battery Hotspot", "Charger Current", "Total System Power"])
  assert.equal(primary.fns.hiddenPlatformSensorCount(), 1)
  const none = panel({ platformSensors: [{ label: "Fan Inlet" }, { label: "SoC Die" }] })
  assert.equal(none.fns.visiblePlatformSensors().length, 2)
  assert.equal(none.fns.hiddenPlatformSensorCount(), 0)
  const all = panel({ platformSensors: sensors })
  all.scope.root.showAllPlatformSensors = true
  assert.equal(all.fns.visiblePlatformSensors().length, 5)
  assert.equal(all.fns.hiddenPlatformSensorCount(), 0)
})

test("disk and mount labels stay short unless two mounts share a name", () => {
  assert.equal(panel().fns.diskLabelText(), "DISK")
  assert.equal(panel({ diskDevices: ["nvme0n1"] }).fns.diskLabelText(), "DISK · nvme0")
  assert.equal(panel({ diskDevices: ["mmcblk1", "sda", "sdb"] }).fns.diskLabelText(), "DISK · mmc1 +2")
  assert.equal(panel().fns.shortDiskName("nvme0n1p2"), "nvme0n1p2")
  const mounts = panel({ extraFilesystems: [{ mount: "/mnt/a/data" }, { mount: "/mnt/b/data" }, { mount: "/srv/media" }] })
  assert.equal(mounts.fns.mountLabel("/mnt/a/data"), "/mnt/a/data")
  assert.equal(mounts.fns.mountLabel("/srv/media"), "media")
  assert.equal(mounts.fns.mountLabel("/"), "/")
  assert.equal(mounts.fns.mountLabel("/mnt/a/data", [{ mount: "/mnt/a/data" }, { mount: "/boot" }]), "data")
  assert.equal(mounts.fns.mountLabel("/srv/media", [{ mount: "/srv/media" }, { mount: "/mnt/media" }]), "/srv/media")
})

test("vram percent needs a total and a used reading", () => {
  assert.equal(panel({ gpuVramTotal: 8 * GiB, gpuVramUsed: 2 * GiB }).fns.gpuVramPercent(), 25)
  assert.equal(panel({ gpuVramTotal: 0, gpuVramUsed: 2 * GiB }).fns.gpuVramPercent(), -1)
  assert.equal(panel({ gpuVramTotal: 8 * GiB, gpuVramUsed: -1 }).fns.gpuVramPercent(), -1)
})

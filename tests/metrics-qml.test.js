const test = require("node:test")
const assert = require("node:assert/strict")
const { loadQmlFunctions } = require("./qml-functions.js")

const FUNCTIONS = ["appendHistory", "recordThermal", "updateFanValue", "parseFanConfig", "handleCpu", "handleMemory", "handleLoad", "handleNetwork", "handleDisk"]

function metrics(overrides) {
  const clock = { now: 1000000 }
  const state = Object.assign({
    Date: { now: () => clock.now },
    thermalHistory: [],
    lastThermalUnit: "",
    lastThermalRecordMs: 0,
    thermalHeadline: -1,
    thermalHeadlineUnit: "°C",
    fanSpecs: [{ path: "/sys/class/hwmon/hwmon2/fan1_input" }],
    fanValues: [-1],
    fanTargets: [-1],
    fanMode: "auto",
    fanCurveLoW: 4,
    fanCurveHiW: 18,
    fanCurveRpmMin: 1300,
    fanCurveRpmMax: 5700,
    fanCurveFloorRpm: 0,
    cpuSnapshot: {},
    perCore: [],
    cpuPercent: -1,
    cpuHistory: [],
    lastSampleMs: 0,
    memoryHistory: [],
    activeInterface: "eth0",
    networkSnapshot: null,
    networkDownBps: -1,
    networkUpBps: -1,
    networkDownHistory: [],
    networkUpHistory: [],
    diskDevices: ["sda"],
    diskSnapshot: null,
    diskReadBps: -1,
    diskWriteBps: -1
  }, overrides)
  const loaded = loadQmlFunctions("Metrics.qml", FUNCTIONS, state)
  return Object.assign(loaded, { clock })
}

test("history keeps finite non-negative points inside the window, at most 130", () => {
  const { fns } = metrics()
  let history = []
  for (let i = 0; i < 140; i++) history = fns.appendHistory(history, i * 100, i)
  assert.equal(history.length, 130)
  assert.equal(history[0].value, 10)
  assert.equal(history[129].value, 139)
  assert.equal(fns.appendHistory(history, 14000, -1), history)
  assert.equal(fns.appendHistory(history, 14000, NaN), history)
  const afterGap = fns.appendHistory(history, 13900 + 120000, 5)
  assert.deepEqual(afterGap.map((point) => point.value), [139, 5])
})

test("thermal history records at most one point per 900 ms and restarts when the unit changes", () => {
  const { fns, scope, clock } = metrics({ thermalHeadline: 55, thermalHeadlineUnit: "°C" })
  fns.recordThermal()
  clock.now += 899
  fns.recordThermal()
  assert.equal(scope.thermalHistory.length, 1)
  clock.now += 1
  fns.recordThermal()
  assert.equal(scope.thermalHistory.length, 2)
  scope.thermalHeadline = 12
  scope.thermalHeadlineUnit = "W"
  clock.now += 1000
  fns.recordThermal()
  assert.deepEqual(scope.thermalHistory.map((point) => point.value), [12])
  assert.equal(scope.lastThermalUnit, "W")
  scope.thermalHeadline = -1
  clock.now += 1000
  fns.recordThermal()
  assert.equal(scope.thermalHistory.length, 1)
})

test("fan readings accept whole numbers only and ignore unknown fans", () => {
  const { fns, scope } = metrics()
  fns.updateFanValue(0, "rpm", "2417\n")
  assert.deepEqual(scope.fanValues, [2417])
  fns.updateFanValue(0, "rpm", "12abc")
  assert.deepEqual(scope.fanValues, [-1])
  fns.updateFanValue(0, "target", "3000")
  assert.deepEqual(scope.fanTargets, [3000])
  fns.updateFanValue(0, "target", null)
  assert.deepEqual(scope.fanTargets, [-1])
  fns.updateFanValue(3, "rpm", "1000")
  assert.deepEqual(scope.fanValues, [-1])
})

test("fan config keeps the defaults for missing, junk or out-of-range values", () => {
  const { fns, scope } = metrics()
  fns.parseFanConfig("# asahi-fanctl\nCURVE_LO_W = 6\nCURVE_HI_W=20\nCURVE_RPM_MIN=1500\nCURVE_RPM_MAX=4000\nCURVE_FLOOR_RPM=800\n")
  assert.equal(scope.fanMode, "auto")
  assert.deepEqual([scope.fanCurveLoW, scope.fanCurveHiW, scope.fanCurveRpmMin, scope.fanCurveRpmMax, scope.fanCurveFloorRpm], [6, 20, 1500, 4000, 800])
  fns.parseFanConfig("MODE=custom\nCURVE_LO_W=0\nCURVE_HI_W=-3\nCURVE_RPM_MIN=abc\nCURVE_RPM_MAX=-1\nCURVE_FLOOR_RPM=0")
  assert.equal(scope.fanMode, "custom")
  assert.deepEqual([scope.fanCurveLoW, scope.fanCurveHiW, scope.fanCurveRpmMin, scope.fanCurveRpmMax, scope.fanCurveFloorRpm], [6, 20, 1500, 4000, 0])
  fns.parseFanConfig("MODE=")
  assert.equal(scope.fanMode, "")
})

test("cpu handler shows usage only once two samples exist", () => {
  const { fns, scope, clock } = metrics()
  fns.handleCpu("cpu  100 0 0 900 0 0 0 0 0 0\ncpu0 100 0 0 900 0 0 0 0 0 0")
  assert.equal(scope.cpuPercent, -1)
  assert.deepEqual(scope.cpuHistory, [])
  assert.equal(scope.lastSampleMs, 0)
  clock.now += 1000
  fns.handleCpu("cpu  150 0 0 950 0 0 0 0 0 0\ncpu0 150 0 0 950 0 0 0 0 0 0")
  assert.equal(scope.cpuPercent, 50)
  assert.deepEqual(scope.perCore, [{ name: "CPU0", percent: 50 }])
  assert.deepEqual(scope.cpuHistory, [{ time: clock.now, value: 50 }])
  assert.equal(scope.lastSampleMs, clock.now)
})

test("memory and load handlers copy the parsed values", () => {
  const { fns, scope, clock } = metrics()
  fns.handleMemory("MemTotal: 1000 kB\nMemAvailable: 250 kB\nSwapTotal: 100 kB\nSwapFree: 50 kB")
  assert.equal(scope.memoryPercent, 75)
  assert.equal(scope.memoryUsed, 750 * 1024)
  assert.equal(scope.memoryTotal, 1000 * 1024)
  assert.equal(scope.swapPercent, 50)
  assert.equal(scope.swapUsed, 50 * 1024)
  assert.equal(scope.swapTotal, 100 * 1024)
  assert.deepEqual(scope.memoryHistory, [{ time: clock.now, value: 75 }])
  fns.handleLoad("0.25 0.50 0.75 1/100 42")
  assert.deepEqual([scope.loadOne, scope.loadFive, scope.loadFifteen], [0.25, 0.5, 0.75])
})

function netDev(rx, tx) {
  return "Inter-|   Receive\n face |bytes\n  eth0: " + rx + " 0 0 0 0 0 0 0 " + tx + " 0 0 0 0 0 0 0\n"
}

function diskStats(readSectors, writeSectors) {
  return "   8       0 sda 10 0 " + readSectors + " 0 10 0 " + writeSectors + " 0 0 0 0\n"
}

test("a counter reset on one side of the network keeps the previous rates", () => {
  const { fns, scope, clock } = metrics()
  fns.handleNetwork(netDev(1000, 1000))
  clock.now += 1000
  fns.handleNetwork(netDev(3000, 1500))
  assert.deepEqual([scope.networkDownBps, scope.networkUpBps], [2000, 500])
  clock.now += 1000
  fns.handleNetwork(netDev(100, 2500))
  assert.deepEqual([scope.networkDownBps, scope.networkUpBps], [2000, 500])
  clock.now += 1000
  fns.handleNetwork(netDev(1100, 0))
  assert.deepEqual([scope.networkDownBps, scope.networkUpBps], [2000, 500])
  assert.equal(scope.networkDownHistory.length, 1)
  assert.equal(scope.networkUpHistory.length, 1)
})

test("a counter reset on one side of the disk keeps the previous rates", () => {
  const { fns, scope, clock } = metrics()
  fns.handleDisk(diskStats(10, 10))
  clock.now += 1000
  fns.handleDisk(diskStats(20, 12))
  assert.deepEqual([scope.diskReadBps, scope.diskWriteBps], [5120, 1024])
  clock.now += 1000
  fns.handleDisk(diskStats(5, 20))
  assert.deepEqual([scope.diskReadBps, scope.diskWriteBps], [5120, 1024])
  clock.now += 1000
  fns.handleDisk(diskStats(15, 0))
  assert.deepEqual([scope.diskReadBps, scope.diskWriteBps], [5120, 1024])
})

test("missing readings: incomplete CPU samples clear usage until a fresh pair arrives", () => {
  const counters = "200 0 0 1000 0 0 0 0".split(" ")
  const gaps = ["", ...counters.flatMap((_, i) => [
    "cpu " + counters.slice(0, i).join(" "),
    "cpu " + counters.map((value, index) => index === i ? "?" : value).join(" ")
  ])]
  for (const gap of gaps) {
    const { fns, scope, clock } = metrics()
    fns.handleCpu("cpu 100 0 0 900 0 0 0 0")
    fns.handleCpu("cpu 150 0 0 950 0 0 0 0")
    const last = clock.now
    clock.now += 1000
    fns.handleCpu(gap)
    assert.equal(scope.cpuPercent, -1, gap)
    fns.handleCpu("cpu 250 0 0 1050 0 0 0 0")
    assert.equal(scope.cpuPercent, -1, gap)
    assert.equal(scope.lastSampleMs, last)
    assert.deepEqual(scope.cpuHistory, [{ time: last, value: 50 }])
    clock.now += 1000
    fns.handleCpu("cpu 275 0 0 1125 0 0 0 0")
    assert.equal(scope.cpuPercent, 25)
    assert.deepEqual(scope.cpuHistory.map(point => point.value), [50, 25])
  }
})

test("missing readings: RAM and swap recover independently and zero free means full", () => {
  const pairs = [
    ["8388608", "2097152", 75], ["8388608", "0", 100], ["8388608", "8388608", 0],
    ["8388608", "", -1], ["", "0", -1], ["", "", -1], ["0", "0", -1],
    ["8388608", "0x10", -1], ["8388608", "8388609", -1]
  ]
  const line = (name, value) => value === "" ? "" : `${name}: ${value} kB\n`
  const complete = "MemTotal: 8388608 kB\nMemAvailable: 2097152 kB\nSwapTotal: 2097152 kB\nSwapFree: 1048576 kB"
  const { fns, scope } = metrics()
  for (const [total, available, ram] of pairs) {
    for (const [swapTotal, free, swap] of pairs) {
      scope.memoryHistory = []
      fns.handleMemory(complete)
      fns.handleMemory(line("MemTotal", total) + line("MemAvailable", available)
        + line("SwapTotal", swapTotal) + line("SwapFree", free))
      assert.equal(scope.memoryPercent, ram)
      assert.equal(scope.swapPercent, swap)
      assert.equal(scope.memoryTotal, ram < 0 ? 0 : Number(total) * 1024)
      assert.equal(scope.swapTotal, swap < 0 ? 0 : Number(swapTotal) * 1024)
      assert.equal(scope.Model.parseRemoteSample(`cpu 100 0 0 900\t${total}\t${available}\t-`).values[1], ram)
      assert.equal(scope.Model.parseRemoteCapacity(`capacity\t${swapTotal}\t${free}`).swap.percent, swap)
      fns.handleMemory(complete)
      assert.deepEqual([scope.memoryPercent, scope.swapPercent], [75, 50])
      assert.deepEqual(scope.memoryHistory.map(point => point.value), ram < 0 ? [75, 75] : [75, ram, 75])
    }
  }
})

test("missing readings: an impossible CPU delta is not an idle interval", () => {
  const { fns, scope } = metrics()
  fns.handleCpu("cpu 100 0 0 900 0 0 0 0")
  fns.handleCpu("cpu 110 0 0 990 0 0 0 0")
  fns.handleCpu("cpu 100 0 0 1050 0 0 0 0")
  assert.equal(scope.cpuPercent, -1)
  assert.deepEqual(scope.cpuHistory.map(point => point.value), [10])
})

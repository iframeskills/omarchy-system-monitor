function finiteNumber(value, fallback) {
  var number = Number(value)
  return isFinite(number) ? number : fallback
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value))
}

var DEFAULT_WARNING_PERCENT = 70
var DEFAULT_CRITICAL_PERCENT = 90
var MINIMUM_CRITICAL_PERCENT = 61

function percentSetting(value, fallback) {
  if (value === null || value === undefined || String(value).trim() === "") return fallback
  return finiteNumber(value, fallback)
}

function alarmThresholds(warningSetting, criticalSetting) {
  var critical = Math.max(percentSetting(criticalSetting, DEFAULT_CRITICAL_PERCENT), MINIMUM_CRITICAL_PERCENT)
  var warning = Math.min(percentSetting(warningSetting, DEFAULT_WARNING_PERCENT), critical - 1)
  return { warning: warning, critical: critical }
}

function escapeMarkup(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

var CPU_LINE = /^\s*cpu\d*(?:\s|$)/
var DISK_LINE_NAME = /^\s*\S+\s+\S+\s+(\S+)/
var MEMORY_FIELD_COUNT = 4
var MEMORY_LINE = /^(MemTotal|MemAvailable|SwapTotal|SwapFree):\s+(\d+)(?:\s+kB)?\s*$/

function unsignedCounter(field) {
  return /^\d+$/.test(field) ? Number(field) : NaN
}

function parseCpu(raw, previous, minimumCounters) {
  var lines = String(raw || "").split("\n")
  var snapshots = ({})
  var usages = ({})

  for (var i = 0; i < lines.length; i++) {
    if (!CPU_LINE.test(lines[i])) continue
    var fields = lines[i].trim().split(/\s+/)

    if (fields.length <= (minimumCounters || 8)) continue
    var total = 0
    var idle = 0
    for (var field = 1; field <= 8 && field < fields.length; field++) {
      var counter = unsignedCounter(fields[field])
      total += counter
      if (field === 4 || field === 5) idle += counter
    }
    if (!Number.isSafeInteger(total)) continue
    snapshots[fields[0]] = { total: total, idle: idle }

    var before = previous ? previous[fields[0]] : null
    if (!before) continue
    var totalDelta = total - before.total
    var idleDelta = idle - before.idle
    if (totalDelta <= 0 || idleDelta < 0 || idleDelta > totalDelta) continue
    usages[fields[0]] = (totalDelta - idleDelta) * 100 / totalDelta
  }

  var cores = []
  var labels = Object.keys(usages).filter(function(label) { return label !== "cpu" })
  labels.sort(function(a, b) { return Number(a.slice(3)) - Number(b.slice(3)) })
  for (var core = 0; core < labels.length; core++) {
    cores.push({ name: labels[core].toUpperCase(), percent: usages[labels[core]] })
  }

  return {
    snapshot: snapshots,
    overall: usages.cpu === undefined ? -1 : usages.cpu,
    cores: cores
  }
}

function memoryUsage(totalKiB, freeKiB) {
  var total = totalKiB * 1024
  var free = freeKiB * 1024
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(free) || free < 0 || free > total) {
    return { total: 0, used: 0, percent: -1 }
  }
  var used = total - free
  return { total: total, used: used, percent: 100 * used / total }
}

function remoteMemoryUsage(total, free) {
  return memoryUsage(unsignedCounter(total), unsignedCounter(free))
}

function parseMemory(raw) {
  var values = ({})
  var lines = String(raw || "").split("\n")
  for (var i = 0, found = 0; i < lines.length && found < MEMORY_FIELD_COUNT; i++) {
    var match = MEMORY_LINE.exec(lines[i])
    if (!match) continue
    values[match[1]] = Number(match[2])
    found++
  }

  var memory = memoryUsage(values.MemTotal, values.MemAvailable)
  var swap = memoryUsage(values.SwapTotal, values.SwapFree)
  return {
    total: memory.total,
    used: memory.used,
    percent: memory.percent,
    swapTotal: swap.total,
    swapUsed: swap.used,
    swapPercent: swap.percent
  }
}

function parseRemoteSample(line, previous) {
  var fields = String(line).split("\t")
  if (fields.length !== 4 || !/^cpu(?:\s+\d+){4,}\s*$/.test(fields[0])) return null
  var cpu = parseCpu(fields[0], previous, 4)
  var memory = remoteMemoryUsage(fields[1], fields[2])
  var gpu = /^\d+$/.test(fields[3]) && Number(fields[3]) <= 100 ? Number(fields[3]) : -1
  return { snapshot: cpu.snapshot, values: [cpu.overall, memory.percent, gpu] }
}

function parseLoad(raw) {
  var text = String(raw || "").trim()
  var fields = text === "" ? [] : text.split(/\s+/)
  return {
    one: finiteNumber(fields[0], -1),
    five: finiteNumber(fields[1], -1),
    fifteen: finiteNumber(fields[2], -1)
  }
}

function parseUptime(raw) {
  return Math.max(0, finiteNumber(String(raw || "").trim().split(/\s+/)[0], 0))
}

function parseDefaultInterface(raw) {
  var lines = String(raw || "").split("\n")
  for (var i = 1; i < lines.length; i++) {
    var fields = lines[i].trim().split(/\s+/)
    if (fields.length < 4 || fields[1] !== "00000000") continue
    var flags = parseInt(fields[3], 16)
    if (isFinite(flags) && (flags & 2) !== 0) return fields[0]
  }
  return ""
}

function parseNetwork(raw, interfaceName) {
  if (!interfaceName) return null
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var separator = lines[i].indexOf(":")
    if (separator < 0) continue
    var name = lines[i].slice(0, separator).trim()
    if (name !== interfaceName) continue
    var fields = lines[i].slice(separator + 1).trim().split(/\s+/)
    if (fields.length < 9) return null
    return { rx: finiteNumber(fields[0], 0), tx: finiteNumber(fields[8], 0) }
  }
  return null
}

function parseDisk(raw, devices) {
  var wanted = ({})
  for (var i = 0; i < devices.length; i++) wanted[String(devices[i])] = true
  var readSectors = 0
  var writeSectors = 0
  var found = false
  var lines = String(raw || "").split("\n")

  for (var line = 0; line < lines.length; line++) {
    var name = DISK_LINE_NAME.exec(lines[line])
    if (!name || !wanted[name[1]]) continue
    var fields = lines[line].trim().split(/\s+/)
    if (fields.length < 10) continue
    readSectors += finiteNumber(fields[5], 0)
    writeSectors += finiteNumber(fields[9], 0)
    found = true
  }

  return found ? { readBytes: readSectors * 512, writeBytes: writeSectors * 512 } : null
}

function parseDiscovery(raw) {
  var result = {
    cpuTempPath: "",
    gpuBusyPath: "",
    gpuTempPath: "",
    gpuVramUsedPath: "",
    gpuVramTotalPath: "",
    devices: [],
    platformSensors: [],
    fans: []
  }
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var separator = lines[i].indexOf("\t")
    if (separator < 0) continue
    var key = lines[i].slice(0, separator)
    var value = lines[i].slice(separator + 1).trim()
    if (key === "cpu_temp") result.cpuTempPath = value
    else if (key === "gpu_busy") result.gpuBusyPath = value
    else if (key === "gpu_temp") result.gpuTempPath = value
    else if (key === "gpu_vram_used") result.gpuVramUsedPath = value
    else if (key === "gpu_vram_total") result.gpuVramTotalPath = value
    else if (key === "disk" && value !== "") result.devices.push(value)
    else if (key === "platform_sensor" && value !== "") {
      var fields = value.split("\t")
      if (fields.length >= 3 && (fields[1] === "temp" || fields[1] === "power")) {
        result.platformSensors.push({
          path: fields[0],
          kind: fields[1],
          label: fields.slice(2).join("\t")
        })
      }
    } else if (key === "fan" && value !== "") {
      var parts = value.split("\t")
      var fanIndex = Number(parts[1])
      var fanMin = Number(parts[parts.length - 2])
      var fanMax = Number(parts[parts.length - 1])
      if (parts.length >= 5 && isFinite(fanIndex) && fanIndex > 0
        && isFinite(fanMin) && isFinite(fanMax)) {
        result.fans.push({
          path: parts[0],
          targetPath: parts[0].replace(/_input$/, "_target"),
          index: fanIndex,
          label: parts.slice(2, parts.length - 2).join("\t") || ("Fan " + fanIndex),
          min: fanMin,
          max: fanMax
        })
      }
    }
  }
  return result
}

function parseGpuPercent(raw) {
  var text = String(raw === undefined || raw === null ? "" : raw).trim()
  if (text === "") return -1
  var value = Number(text)
  return isFinite(value) && value >= 0 ? clamp(value, 0, 100) : -1
}

function parseByteCount(raw) {
  var text = String(raw === undefined || raw === null ? "" : raw).trim()
  if (text === "") return -1
  var value = Number(text)
  return isFinite(value) && value >= 0 ? value : -1
}

function parseSensorValue(raw, kind) {
  var text = String(raw === undefined || raw === null ? "" : raw).trim()
  if (text === "") return -1
  var value = Number(text)
  if (!isFinite(value) || value < 0) return -1
  return kind === "power" ? value / 1000000 : value / 1000
}

var ON_DISK_FILESYSTEM_ALLOWLIST = {
  ext2: true, ext3: true, ext4: true, btrfs: true, xfs: true, f2fs: true,
  zfs: true, jfs: true, reiserfs: true, nilfs2: true, bcachefs: true,
  vfat: true, exfat: true, ntfs: true, ntfs3: true, hfsplus: true, ufs: true
}

function parseFilesystems(raw) {
  var lines = String(raw || "").trim().split("\n")
  var byDevice = ({})
  var order = []

  for (var i = 1; i < lines.length; i++) {
    var fields = lines[i].trim().split(/\s+/)
    if (fields.length < 7) continue
    var device = fields[0]
    var type = fields[1]
    var mount = fields.slice(6).join(" ")
    var isRootMount = mount === "/"
    if (!isRootMount && !ON_DISK_FILESYSTEM_ALLOWLIST[type]) continue

    var total = finiteNumber(fields[2], 0) * 1024
    var used = finiteNumber(fields[3], 0) * 1024
    var entry = {
      mount: mount,
      total: total,
      used: used,
      percent: total > 0 ? clamp(used * 100 / total, 0, 100) : -1
    }

    var sameDeviceEntry = byDevice[device]
    if (!sameDeviceEntry) {
      byDevice[device] = entry
      order.push(device)
    } else if (mount.length < sameDeviceEntry.mount.length) {
      byDevice[device] = entry
    }
  }

  var result = []
  for (var d = 0; d < order.length; d++) result.push(byDevice[order[d]])
  return result
}

function splitRootFilesystem(filesystems) {
  var result = { root: null, extras: [] }
  for (var i = 0; i < filesystems.length; i++) {
    if (filesystems[i].mount === "/") result.root = filesystems[i]
    else result.extras.push(filesystems[i])
  }
  return result
}

function parseRemoteCapacity(line) {
  var fields = String(line).split("\t")
  if (fields.length < 3 || fields[0] !== "capacity") return null
  var capacity = splitRootFilesystem(parseFilesystems(fields.slice(3).join("\n")))
  capacity.swap = remoteMemoryUsage(fields[1], fields[2])
  return capacity
}

function peakValue(history) {
  var peak = 0
  if (!history) return peak
  for (var i = 0; i < history.length; i++) {
    var value = Number(history[i].value)
    if (isFinite(value) && value > peak) peak = value
  }
  return peak
}

function maximumPercent(cores) {
  var peak = -1
  if (!cores) return peak
  for (var i = 0; i < cores.length; i++) {
    var value = Number(cores[i].percent)
    if (isFinite(value) && value > peak) peak = value
  }
  return peak
}

function parseThemeColors(raw) {
  var colors = {}
  var lines = String(raw || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var match = lines[i].match(/^\s*([A-Za-z0-9_]+)\s*=\s*"(#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?)"/)
    if (match) colors[match[1]] = match[2]
  }
  return colors
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    parseCpu: parseCpu,
    parseRemoteSample: parseRemoteSample,
    parseMemory: parseMemory,
    parseLoad: parseLoad,
    parseUptime: parseUptime,
    parseDefaultInterface: parseDefaultInterface,
    parseNetwork: parseNetwork,
    parseDisk: parseDisk,
    parseDiscovery: parseDiscovery,
    parseGpuPercent: parseGpuPercent,
    parseByteCount: parseByteCount,
    parseSensorValue: parseSensorValue,
    parseFilesystems: parseFilesystems,
    splitRootFilesystem: splitRootFilesystem,
    parseRemoteCapacity: parseRemoteCapacity,
    peakValue: peakValue,
    maximumPercent: maximumPercent,
    escapeMarkup: escapeMarkup,
    parseThemeColors: parseThemeColors,
    alarmThresholds: alarmThresholds
  }
}

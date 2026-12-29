import QtQuick
import QtTest
import Quickshell
import Quickshell.Io

ShellRoot {
  id: shell

  readonly property var curveInputs: ({ "Low W": 12, "High W": 40, "Min RPM": 1500, "Max RPM": 4000, "Floor RPM": 800 })
  readonly property var fixtureTexts: ["Heatpipe Power", "21.5 W", "Fan 1", "2417 RPM", "37%", "52°C"]
  readonly property var firstPalette: ({ yellow: "#0000ff", red: "#ff0000" })
  readonly property var themePalette: ({ yellow: "#ffcc00", red: "#ff0000" })
  readonly property real provenFade: 0.25
  property var metrics: null
  property bool opened: false
  property bool applied: false
  property int visits: 0
  property int closedObjects: 0
  property int openObjects: 0
  property int gpuObjects: 0
  property int sensorObjects: 0
  property int curveObjects: 0

  function findAll(start, matches) {
    var seen = new Set([start])
    var queue = [start]
    var found = []
    for (var next = 0; next < queue.length; next++) {
      var node = queue[next]
      visits++
      if (matches(node)) found.push(node)
      var lists = [node.data, node.contentItem ? [node.contentItem] : []]
      for (var l = 0; l < lists.length; l++) {
        var list = lists[l]
        if (!list) continue
        for (var i = 0; i < list.length; i++) {
          if (!list[i] || seen.has(list[i])) continue
          seen.add(list[i])
          queue.push(list[i])
        }
      }
    }
    return found
  }

  function report(line) {
    poll.stop()
    console.log("SMOKE " + line)
    Qt.quit()
  }

  function liveDataArrived() {
    if (metrics.perCore.length === 0) {
      metrics.sample()
      return false
    }
    return metrics.memoryPercent >= 0 && metrics.hostname !== "" && metrics.gpuPercent >= 0
      && metrics.gpuTemperature >= 0 && metrics.heatpipeWatts >= 0
      && metrics.fans.length === 1 && metrics.fans[0].rpm >= 0 && metrics.fanStatus !== null
  }

  function countObjects() {
    visits = 0
    findAll(loader.item, function(node) { return false })
    return visits
  }

  function openPanel() {
    closedObjects = countObjects()
    var sensorSpecs = metrics.platformSensorSpecs
    var gpuReadings = [metrics.gpuPercent, metrics.gpuTemperature]
    metrics.platformSensorSpecs = []
    setGpu(-1, -1)
    metrics.perCore = coresAt(50, 16)
    loader.item.open()
    opened = true
    openObjects = countObjects()
    if (popupContents().length !== 1) report("popup-contents " + popupContents().length)
    setGpu(gpuReadings[0], gpuReadings[1])
    gpuObjects = countObjects()
    metrics.platformSensorSpecs = sensorSpecs
    sensorObjects = countObjects()
    metrics.fanMode = "custom"
    curveObjects = countObjects()
  }

  function setGpu(percent, temperature) {
    metrics.gpuPercent = percent
    metrics.gpuTemperature = temperature
  }

  function sectionFault() {
    var marks = {}
    findAll(loader.item, function(node) {
      if (node.field && node.label === "Low W") marks.curve = node
      else if (node.text === "FANS" || node.text === "SENSORS") marks[node.text] = node
      return false
    })
    var shown = function() { return ["SENSORS", "FANS", "curve"].filter(function(name) { return marks[name].visible }).join() }
    if (shown() !== "SENSORS,FANS,curve") return "sections-in-custom-mode " + shown()
    metrics.fanMode = "auto"
    if (shown() !== "SENSORS,FANS") return "sections-in-auto-mode " + shown()
    metrics.fanMode = "custom"
    if (!marks.curve || !marks.curve.visible || marks.curve.field.value !== curveInputs["Low W"]) return "unsaved-curve-lost-after-a-mode-change"
    var sensorSpecs = metrics.platformSensorSpecs
    metrics.platformSensorSpecs = []
    if (shown() !== "") return "sections-without-sensors " + shown()
    metrics.platformSensorSpecs = sensorSpecs
    return shown() === "SENSORS,FANS,curve" ? "" : "sections-after-the-sensors-return " + shown()
  }

  function gpuFault() {
    var marks = {}
    findAll(loader.item, function(node) {
      if (node.alarming !== undefined && (node.title === "GPU" || node.title === "GPU TEMP")) marks[node.title] = node
      else if (node.gridLevels !== undefined && node.points === metrics.gpuHistory) marks.chart = node
      return false
    })
    var readings = [metrics.gpuPercent, metrics.gpuTemperature]
    var cases = [[37, 52, "GPU,GPU TEMP,chart"], [-1, 52, "GPU TEMP"], [37, -1, "GPU,chart"], [-1, -1, ""], [37, 52, "GPU,GPU TEMP,chart"]]
    for (var i = 0; i < cases.length; i++) {
      setGpu(cases[i][0], cases[i][1])
      var shown = ["GPU", "GPU TEMP", "chart"].filter(function(name) { return marks[name] && marks[name].visible }).join()
      if (shown !== cases[i][2]) return "gpu-parts-at-" + cases[i][0] + "%-and-" + cases[i][1] + "°C '" + shown + "'"
    }
    if (marks.chart.width <= 0 || marks.chart.width !== marks.chart.parent.parent.width) return "gpu-chart-width " + marks.chart.width
    setGpu(readings[0], readings[1])
    return ""
  }

  function coreValuesFault() {
    var content = popupContents()[0]
    var values = function() { return findAll(content, function(node) { return node.text === "63%" && node.visible }) }
    var cells = function() { return findAll(content, function(node) { return node.percent === 63 && node.load !== undefined }) }
    metrics.perCore = coresAt(63, 16)
    if (cells().length !== 16 || values().length !== 0) return "narrow-core-cells " + cells().length + " with-values " + values().length
    metrics.perCore = coresAt(63, 4)
    var wide = cells()
    var shown = values()
    if (wide.length !== 4 || shown.length !== 4) return "wide-core-cells " + wide.length + " with-values " + shown.length
    wide[0].parent.forceLayout()
    shown[0].parent.parent.forceLayout()
    for (var i = 0; i < 4; i++) {
      var offset = shown[i].mapToItem(wide[i], shown[i].width / 2, shown[i].height / 2)
      if (Math.abs(offset.x - wide[i].width / 2) > 1 || Math.abs(offset.y - wide[i].height / 2) > 1) return "core-value-off-center " + offset.x + "," + offset.y
    }
    metrics.perCore = coresAt(63, 16)
    return values().length === 0 ? "" : "core-values-kept-in-narrow-cells " + values().length
  }

  function popupContents() {
    return findAll(loader.item, function(node) { return typeof node.applyFanCurve === "function" })
  }

  function coresAt(percent, count) {
    return Array.from({ length: count }, function(_, index) { return { name: "cpu" + index, percent: percent } })
  }

  function barText(text) {
    return findAll(loader.item, function(node) { return node.text === text && node.font !== undefined })[0]
  }

  function segmentColors() {
    return findAll(loader.item, function(node) { return node.critical !== undefined && node.normal !== undefined })[0]
  }

  function startThemeFade() {
    loader.item.themePalette = themePalette
    return String(segmentColors().warning) === firstPalette.yellow ? "" : "theme-change-did-not-fade-after-load " + segmentColors().warning
  }

  function fadeState() {
    var from = Qt.color(firstPalette.yellow)
    var to = Qt.color(themePalette.yellow)
    var now = segmentColors().warning
    var progress = (now.r - from.r) / (to.r - from.r)
    var onTheWay = ["g", "b"].every(function(part) {
      return Math.abs(now[part] - from[part] - progress * (to[part] - from[part])) < 0.02
    })
    return { progress: progress, fault: onTheWay ? "" : "theme-fade-to-a-wrong-color " + now }
  }

  function probeMeterFill() {
    var row = findAll(loader.item, function(node) { return node.label === "Battery Probe" && node.meter !== undefined })[0]
    var meter = findAll(row, function(node) { return node.fillColor !== undefined && node.maximum !== undefined })[0]
    return meter.children[0].width / meter.width
  }

  function near(actual, expected) { return Math.abs(actual - expected) < 0.001 }

  function newReadingsFault() {
    metrics.platformSensorSpecs = metrics.platformSensorSpecs.concat([{ index: 1, path: "", kind: "temp", label: "Battery Probe" }])
    metrics.updateSensorValue(1, "44000")
    metrics.perCore = coresAt(10, 4)
    metrics.cpuPercent = 10
    if (!near(probeMeterFill(), 0.2)) return "sensor-meter-start " + probeMeterFill()
    var normalColor = String(barText("CPU 10%").color)

    var rebuilt = 0
    var repeaters = findAll(loader.item, function(node) { return typeof node.itemAt === "function" && node.model !== undefined })
    var filled = repeaters.filter(function(repeater) { return repeater.count > 0 })
    if (filled.length < 4) return "repeaters-with-items " + filled.length
    repeaters.forEach(function(repeater) { repeater.itemAdded.connect(function() { rebuilt++ }) })

    metrics.perCore = coresAt(96, 4)
    metrics.cpuPercent = 95
    metrics.memoryPercent = 33
    metrics.gpuPercent = 44
    metrics.updateSensorValue(0, "23500000")
    metrics.updateSensorValue(1, "86000")
    metrics.updateFanValue(0, "rpm", "3111")

    if (rebuilt > 0) return "items-rebuilt-by-a-sample " + rebuilt
    var texts = new Set(findAll(loader.item, function(node) { return typeof node.text === "string" }).map(function(node) { return node.text }))
    var missing = ["CPU 95%", "MEM 33%", "GPU 44%", "96%", "23.5 W", "86°C", "3111 RPM"].filter(function(text) { return !texts.has(text) })
    if (missing.length > 0) return "stale-texts " + missing.join(", ")
    if (!near(probeMeterFill(), 0.8)) return "sensor-meter-did-not-jump " + probeMeterFill()
    if (String(barText("CPU 95%").color) !== themePalette.red) return "bar-color-did-not-jump " + barText("CPU 95%").color
    if (String(barText("MEM 33%").color) !== normalColor) return "bar-color-normal " + barText("MEM 33%").color
    loader.item.themePalette = { yellow: themePalette.yellow, red: "#0000ff" }
    if (String(barText("CPU 95%").color) !== themePalette.red) return "theme-change-did-not-fade " + barText("CPU 95%").color
    return ""
  }

  function closedPopupFault() {
    var content = popupContents()[0]
    var charts = findAll(content, function(node) { return node.points !== undefined && node.gridLevels !== undefined })
    var texts = findAll(content, function(node) { return typeof node.text === "string" && node.textChanged !== undefined })
    var histories = ["cpuHistory", "memoryHistory", "gpuHistory", "thermalHistory", "networkDownHistory", "networkUpHistory"]
    if (charts.length !== 5) return "charts-in-popup " + charts.length
    var updates = 0
    function count() { updates++ }
    charts.forEach(function(chart) {
      chart.pointsChanged.connect(count)
      chart.mirrorPointsChanged.connect(count)
      chart.fixedMaximumChanged.connect(count)
    })
    texts.forEach(function(text) { text.textChanged.connect(count) })

    metrics.lastThermalRecordMs = Date.now()
    loader.item.close()
    if (updates > 0) return "popup-changed-on-close " + updates
    var now = Date.now()
    histories.forEach(function(name, index) {
      metrics[name] = [{ time: now - 1000, value: 1024 }, { time: now, value: 1024 * (index + 4) }]
    })
    metrics.perCore = coresAt(77, 4).concat([{ name: "cpu-probe", percent: 78 }])
    metrics.uptimeSeconds = 90061
    metrics.memoryUsed = 3 * Math.pow(1024, 3)
    metrics.memoryTotal = 8 * Math.pow(1024, 3)
    metrics.networkDownBps = 2048
    metrics.networkUpBps = 3072
    metrics.diskReadBps = 5120
    metrics.diskWriteBps = 6144
    if (updates > 0) return "closed-popup-updates " + updates

    loader.item.open()
    var shown = findAll(content, function(node) { return typeof node.text === "string" }).map(function(node) { return node.text }).join("\n")
    var missing = ["77%", "78%", "peak 78%", "3.0 / 8.0 GiB", "2.0 KiB/s", "3.0 KiB/s", "5.0 KiB/s", "6.0 KiB/s", "±9.0 KiB/s", "peak 7168 "]
      .filter(function(text) { return shown.indexOf(text) < 0 })
    if (missing.length > 0) return "stale-texts-after-reopen " + missing.join(", ")
    if (!/up 1d 1h/i.test(shown)) return "stale-uptime-after-reopen"
    var stale = histories.filter(function(name) {
      return !charts.some(function(chart) { return chart.points === metrics[name] || chart.mirrorPoints === metrics[name] })
    })
    return stale.length > 0 ? "stale-charts-after-reopen " + stale.join(", ") : ""
  }

  function buttonsWithTooltip() {
    return findAll(loader.item, function(node) { return node.tooltipHovered !== undefined && node.visible })
  }

  function hoverFault(mode) {
    loader.item.settings = { barMode: mode }
    var buttons = buttonsWithTooltip()
    if (buttons.length !== 1) return "hover-buttons-" + mode + " " + buttons.length
    var button = buttons[0]
    metrics.cpuPercent = 51
    if (button.tooltipText !== "") return "tooltip-built-without-hover-" + mode + " " + button.tooltipText
    fakeBar.shownTooltip = ""
    pointer.mouseMove(button, button.width / 2, button.height / 2, 0, Qt.NoButton, Qt.NoModifier)
    if (fakeBar.shownTooltip.indexOf("CPU 51% · RAM ") !== 0) return "hover-tooltip-" + mode + " '" + fakeBar.shownTooltip + "'"
    if (fakeBar.shownTooltip.indexOf("Right-click cycles display") < 0) return "hover-tooltip-end-" + mode + " '" + fakeBar.shownTooltip + "'"
    metrics.cpuPercent = 52
    if (button.tooltipText.indexOf("CPU 52% · RAM ") !== 0) return "hover-tooltip-stale-" + mode + " '" + button.tooltipText + "'"
    pointer.mouseMove(hoverWindow.contentItem, hoverWindow.width - 1, hoverWindow.height - 1, 0, Qt.NoButton, Qt.NoModifier)
    if (button.tooltipText !== "") return "tooltip-kept-after-hover-" + mode + " " + button.tooltipText
    return ""
  }

  function iconModeFault() {
    var icon = buttonsWithTooltip()[0]
    var popup = findAll(loader.item, function(node) { return node.anchorItem !== undefined && node.owner === loader.item })[0]
    var anchorFault = function(name, button) {
      var anchor = popup.anchorItem
      if (!anchor || !anchor.visible) return "popup-anchor-hidden-" + name
      var offset = anchor.mapToItem(button, 0, 0)
      return offset.x === 0 && offset.y === 0 && anchor.width === button.width && anchor.height === button.height ? "" : "popup-anchor-" + name
    }
    if (icon.text !== loader.item.heroGlyph) return "icon-mode-button '" + icon.text + "'"
    if (loader.item.implicitWidth !== loader.item.separatorSpace + icon.implicitWidth) return "icon-mode-width " + loader.item.implicitWidth
    if (anchorFault("icon", icon) !== "") return anchorFault("icon", icon)
    pointer.mouseClick(icon, icon.width / 2, icon.height / 2, Qt.LeftButton, Qt.NoModifier, -1)
    if (!loader.item.opened) return "icon-click-did-not-open"
    loader.item.close()
    pointer.mouseClick(icon, icon.width / 2, icon.height / 2, Qt.RightButton, Qt.NoModifier, -1)
    var shown = buttonsWithTooltip()
    if (loader.item.barMode !== "Adaptive" || shown.length !== 1 || shown[0] === icon) return "icon-right-click-mode " + loader.item.barMode + " " + shown.length
    if (shown[0].text.indexOf("CPU ") !== 0) return "text-button-after-icon '" + shown[0].text + "'"
    if (loader.item.implicitWidth !== loader.item.separatorSpace + shown[0].implicitWidth) return "text-mode-width " + loader.item.implicitWidth
    return anchorFault("text", shown[0])
  }

  function finish() {
    var content = popupContents()[0]
    loader.item.close()
    loader.item.open()
    if (popupContents()[0] !== content) { report("popup-rebuilt-on-reopen"); return }
    var section = sectionFault() || gpuFault() || coreValuesFault()
    if (section !== "") { report(section); return }
    var sampleFault = newReadingsFault()
    if (sampleFault !== "") { report(sampleFault); return }
    var closedFault = closedPopupFault()
    if (closedFault !== "") { report(closedFault); return }
    loader.item.close()
    loader.item.bar = fakeBar
    loader.item.parent = hoverWindow.contentItem
    loader.item.width = 300
    loader.item.height = 30
    var tooltipFault = hoverFault("Both") || hoverFault("Icon") || iconModeFault()
    if (tooltipFault !== "") { report(tooltipFault); return }
    poll.stop()
    var hostlessFault = hostlessPairFault()
    if (hostlessFault !== "") { report(hostlessFault); return }
    loader.item.settings = { barMode: "Paired", remoteHost: "fixture", localHostLabel: "Desk" }
    loader.item.open()
    pairedCheck.start()
  }

  Timer {
    id: pairedCheck
    interval: 10
    repeat: true
    property var killedSampler: null
    onTriggered: {
      var pair = loader.item.paired
      if (killedSampler) {
        if (killedSampler.running) return
        var killed = killedSampler
        killedSampler = null
        if (!pair.remoteDetail.startsWith("Stale")) { stop(); shell.report("watchdog exit dropped stale"); return }
        killed.exited(255, 0)
        if (pair.remoteDetail.split(" · ")[0] !== "Offline") { stop(); shell.report("failed reconnect still stale"); return }
        loader.item.settings = { barMode: "Paired", remoteHost: "disconnected" }
        if (pair.remoteValues[2] !== -1 || pair.remoteDetail.includes("ago")) {
          stop(); shell.report("old host readings survived"); return
        }
        return
      }
      if (pair && pair.host === "disconnected") {
        if (pair.remoteDetail !== "Offline") return
        stop()
        loader.item.settings = { barMode: "Both" }
        if (loader.item.paired) { shell.report("remote sampler survived mode change"); return }
        shell.reportSuccess()
        return
      }
      if (!pair || pair.remoteValues[0] !== 18) return
      stop()
      var groups = shell.findAll(loader.item, function(node) {
        return node.remote === true && node.hostname === "fixture" && node.visible
      })
      if (groups.length !== 2 || !groups.some(function(node) { return node.expanded })) {
        shell.report("missing paired bar or popup"); return
      }
      for (var group of groups) {
        var meter = shell.findAll(group, function(node) { return node.modelData === "GPU" && node.value === 94 })[0]
        if (!meter || group.width <= 0) { shell.report("missing remote GPU meter"); return }
        var track = meter.children[1]
        if (!(track.width > 0) || !shell.near(track.children[0].width / track.width, 0.94)) {
          shell.report("wrong remote GPU fill"); return
        }
      }
      if (pair.remoteValues[1] !== 46) { shell.report("wrong remote memory"); return }
      if (pair.localName !== "Desk") { shell.report("local host label ignored '" + pair.localName + "'"); return }
      var capacityFault = remoteCapacityFault(["Root filesystem 25", "Swap 75", "boot 10"])
      if (capacityFault !== "") { shell.report(capacityFault); return }
      var popup = shell.findAll(loader.item, function(node) { return node.anchorItem !== undefined && node.owner === loader.item })[0]
      var shownContent = shell.popupContents()[0]
      var sensorSpecs = shell.metrics.platformSensorSpecs
      shell.metrics.platformSensorSpecs = []
      if (popup.height < Math.round(shownContent.columnHeight)) {
        shell.report("popup cuts off its content " + popup.height + " < " + shownContent.columnHeight); return
      }
      shell.metrics.platformSensorSpecs = sensorSpecs
      var expiry = shell.findAll(pair.stream, function(node) { return node.interval === 15000 && node.repeat })[0]
      pair.stream.diskAt -= 130000
      pair.stream.accept("capacity\t2097152\t1048576")
      expiry.triggered()
      var keptFault = remoteCapacityFault(["Root filesystem 25", "Swap 50", "boot 10"])
      if (keptFault !== "") { shell.report("kept " + keptFault); return }
      pair.stream.diskAt -= 50000
      expiry.triggered()
      var agedFault = remoteCapacityFault(["Swap 50"], "No disk reading")
      if (agedFault !== "") { shell.report("aged " + agedFault); return }
      pair.stream.swapAt -= 180000
      expiry.triggered()
      var silentFault = remoteCapacityFault([], "No disk reading")
      if (silentFault !== "") { shell.report("silent " + silentFault); return }
      var watchdog = shell.findAll(pair.stream, function(node) { return node.interval === 45000 })[0]
      watchdog.triggered()
      if (pair.remoteValues[2] !== -1 || !pair.remoteDetail.startsWith("Stale")) {
        shell.report("stale GPU still displayed"); return
      }
      var staleFault = remoteCapacityFault([], "Stale")
      if (staleFault !== "") { shell.report("stale " + staleFault); return }
      killedSampler = shell.findAll(pair.stream, function(node) { return node.stdout !== undefined })[0]
      restart()
    }
  }

  function hostlessPairFault() {
    loader.item.settings = { barMode: "Paired", remoteHost: "", localHostLabel: " Desk " }
    var pair = loader.item.paired
    if (!pair) return "no paired meters without a remote host"
    var meters = findAll(pair, function(node) { return node.hostname !== undefined && node.values !== undefined })
    var shown = meters.filter(function(node) { return node.visible })
    if (meters.length !== 2 || shown.length !== 1 || shown[0].remote) return "bar meters without a remote host " + shown.length + " of " + meters.length
    if (shown[0].hostname !== "Desk") return "local host label on the bar '" + shown[0].hostname + "'"
    if (pair.columns !== 1 || pair.implicitWidth !== shown[0].implicitWidth) return "bar width without a remote host " + pair.implicitWidth + " for a meter of " + shown[0].implicitWidth
    loader.item.settings = { barMode: "Paired", remoteHost: "" }
    if (shown[0].hostname !== metrics.hostname) return "empty local host label shows '" + shown[0].hostname + "'"
    return ""
  }

  function remoteCapacityFault(expected, status) {
    var pair = loader.item.paired
    var group = findAll(loader.item, function(node) { return node.capacity !== undefined && node.extras !== undefined })[0]
    if (!group || !group.visible) return "missing remote capacity group"
    var shown = function(start, text) {
      return findAll(start, function(node) { return node.font !== undefined && node.visible && String(node.text).startsWith(text) }).length > 0
    }
    if (!shown(group.parent.parent, pair.localName) || !shown(group, pair.remoteName)) return "missing capacity host names"
    if (status && !shown(group, status)) return "missing remote capacity status " + status
    var rows = findAll(group, function(node) { return node.percentValue !== undefined && node.visible }).map(function(node) {
      return node.label + " " + Math.round(node.percentValue)
    })
    if (JSON.stringify(rows) !== JSON.stringify(expected)) return "remote capacity rows " + JSON.stringify(rows)
    return ""
  }

  function harnessWaits() {
    return [poll, pairedCheck, watchdog].map(function(timer) { return timer.interval + (timer.repeat ? "r" : "o") }).join(",")
  }

  function reportSuccess() {
    report("clicked closedObjects=" + closedObjects + " openObjects=" + openObjects
      + " gpuObjects=" + gpuObjects + " sensorObjects=" + sensorObjects + " curveObjects=" + curveObjects + " harnessTimers=" + harnessWaits() + " fadeMs=" + loader.item.themeFadeMs)
  }

  function applyCurve() {
    var apply = null
    var filled = 0
    var texts = new Set()
    findAll(loader.item, function(node) {
      if (typeof node.text === "string") texts.add(node.text)
      if (node.text === "Apply" && typeof node.clicked === "function") apply = node
      if (node.field && curveInputs[node.label] !== undefined && node.field.value !== curveInputs[node.label]) {
        node.field.value = curveInputs[node.label]
        filled++
      }
      return false
    })
    var missing = fixtureTexts.filter(function(text) { return !texts.has(text) })
    if (missing.length > 0) { report("missing-texts " + missing.join(", ")); return }
    if (!apply) { report("no-apply-button"); return }
    if (filled !== 5) { report("curve-fields " + filled); return }
    applied = true
    metrics.fanStatus = null
    apply.clicked()
  }

  QtObject {
    id: fakeBar
    property string shownTooltip: ""
    property color barForeground: "white"
    property color urgent: "red"
    property string fontFamily: "monospace"
    property bool vertical: false
    property int barSize: 30
    property bool foregroundAnimationEnabled: true
    function showTooltip(target, text) { shownTooltip = text }
    function hideTooltip(target) { shownTooltip = "" }
  }

  Window {
    id: hoverWindow
    width: 400
    height: 200
    visible: true
  }

  TestEvent { id: pointer }

  Loader {
    id: loader
    onStatusChanged: if (status === Loader.Error) shell.report("load-error")
    onLoaded: {
      var found = shell.findAll(item, function(node) { return typeof node.runFanctl === "function" })
      if (found.length !== 1) { shell.report("metrics-objects " + found.length); return }
      shell.metrics = found[0]
      var fadeFault = shell.startThemeFade()
      if (fadeFault !== "") { shell.report(fadeFault); return }
      poll.start()
    }
  }

  Component.onCompleted: {
    loader.setSource("file://" + Quickshell.env("SMOKE_PLUGIN_DIR") + "/Panel.qml", { themePalette: firstPalette })
  }

  Timer {
    id: poll
    interval: 10
    repeat: true
    onTriggered: {
      if (!shell.opened) {
        if (shell.liveDataArrived()) shell.openPanel()
      } else if (!shell.applied) {
        shell.applyCurve()
      } else if (shell.metrics.fanStatus !== null) {
        var fade = shell.fadeState()
        if (fade.fault !== "") { shell.report(fade.fault); return }
        if (fade.progress < shell.provenFade) return
        shell.finish()
      }
    }
  }

  Timer {
    id: watchdog
    interval: 10000
    running: true
    onTriggered: shell.report(shell.applied ? "no-daemon-state-or-theme-fade-after-apply" : "no-live-data")
  }
}

import QtQuick
import Quickshell

ShellRoot {
  id: shell

  readonly property var curveInputs: ({ "Low W": 12, "High W": 40, "Min RPM": 1500, "Max RPM": 4000, "Floor RPM": 800 })
  readonly property var fixtureTexts: ["Heatpipe Power", "21.5 W", "Fan 1", "2417 RPM", "37%", "52°C"]
  property var metrics: null
  property bool opened: false
  property bool applied: false
  property int visits: 0
  property int closedObjects: 0
  property int openObjects: 0
  property double openMs: 0
  property double readyMs: 0
  property double loadStartMs: 0
  readonly property int objectsPerCoreCell: 3

  function findAll(start, matches) {
    var seen = new Set([start])
    var queue = [start]
    var found = []
    for (var next = 0; next < queue.length; next++) {
      var node = queue[next]
      visits++
      if (matches(node)) found.push(node)
      var lists = [node.children, node.data, node.resources, node.contentItem ? [node.contentItem] : []]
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
    return visits - metrics.perCore.length * (opened ? objectsPerCoreCell : 0)
  }

  function openPanel() {
    closedObjects = countObjects()
    var openStartMs = Date.now()
    loader.item.open()
    openMs = Date.now() - openStartMs
    opened = true
    openObjects = countObjects()
    if (popupContents().length !== 1) report("popup-contents " + popupContents().length)
  }

  function popupContents() {
    return findAll(loader.item, function(node) { return typeof node.applyFanCurve === "function" })
  }

  function finish() {
    var content = popupContents()[0]
    loader.item.close()
    loader.item.open()
    if (popupContents()[0] !== content) { report("popup-rebuilt-on-reopen"); return }
    report("clicked closedObjects=" + closedObjects + " openObjects=" + openObjects
      + " openMs=" + openMs + " readyMs=" + readyMs)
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

  Loader {
    id: loader
    onStatusChanged: if (status === Loader.Error) shell.report("load-error")
    onLoaded: {
      var found = shell.findAll(item, function(node) { return typeof node.runFanctl === "function" })
      if (found.length !== 1) { shell.report("metrics-objects " + found.length); return }
      shell.metrics = found[0]
      poll.start()
    }
  }

  Component.onCompleted: {
    loadStartMs = Date.now()
    loader.source = "file://" + Quickshell.env("SMOKE_PLUGIN_DIR") + "/Panel.qml"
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
        shell.readyMs = Date.now() - shell.loadStartMs
        shell.finish()
      }
    }
  }

  Timer {
    interval: 10000
    running: true
    onTriggered: shell.report(shell.applied ? "no-daemon-state-after-apply" : "no-live-data")
  }
}

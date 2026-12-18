import QtQuick
import Quickshell.Io
import "Metrics.js" as Model

Item {
  id: stream
  required property string modelData
  required property string pluginPath
  required property bool showAge
  property var snapshot: null
  property var sample: [-1, -1, -1]
  property var capacity: null
  property double diskAt: 0
  property double swapAt: 0
  property string status: "Waiting"
  property bool stalled: false
  property double receivedAt: 0
  property double now: 0
  property int retryMs: 2000
  readonly property string age: receivedAt ? Math.max(0, Math.floor((now - receivedAt) / 1000)) + " s ago" : ""
  readonly property string detail: [status, age].filter(Boolean).join(" · ")

  function accept(line) {
    var disks = Model.parseRemoteCapacity(line)
    if (disks) {
      swapAt = Date.now()
      if (disks.root || disks.extras.length > 0) diskAt = swapAt
      else if (capacity) {
        disks.root = capacity.root
        disks.extras = capacity.extras
      }
      capacity = disks
      return
    }
    var record = Model.parseRemoteSample(line, snapshot)
    if (!record) return
    snapshot = record.snapshot
    sample = record.values
    receivedAt = now = Date.now()
    status = ""
    retryMs = 2000
    timeout.restart()
  }

  Timer {
    running: stream.showAge && stream.receivedAt > 0
    triggeredOnStart: true
    interval: 1000
    repeat: true
    onTriggered: stream.now = Date.now()
  }

  Timer {
    id: retry
    onTriggered: {
      stream.retryMs = Math.min(60000, stream.retryMs * 2)
      process.running = true
    }
  }

  Timer {
    running: stream.capacity !== null
    interval: 15000
    repeat: true
    onTriggered: {
      var at = Date.now()
      var disks = at - stream.diskAt < 180000
      var swap = at - stream.swapAt < 180000
      if (disks && swap) return
      stream.capacity = {
        root: disks ? stream.capacity.root : null,
        extras: disks ? stream.capacity.extras : [],
        swap: swap ? stream.capacity.swap : { total: 0, used: 0, percent: -1 }
      }
    }
  }

  Timer {
    id: timeout
    interval: 45000
    onTriggered: {
      stream.status = "Stale"
      stream.stalled = true
      stream.sample = [-1, -1, -1]
      stream.capacity = null
      process.running = false
    }
  }

  Process {
    id: process
    command: ["sh", stream.pluginPath + "/sample-remote.sh", stream.modelData]
    stdout: SplitParser { onRead: function(line) { stream.accept(line) } }
    onStarted: timeout.restart()
    onExited: {
      timeout.stop()
      if (!stream.stalled) stream.status = "Offline"
      stream.stalled = false
      stream.sample = [-1, -1, -1]
      stream.capacity = null
      stream.snapshot = null
      stream.now = Date.now()
      retry.interval = stream.retryMs
      retry.restart()
    }
  }

  Component.onCompleted: process.running = true
}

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
      var at = Date.now()
      if (disks.root || disks.extras.length > 0) diskAt = at
      else if (capacity && at - diskAt < 180000) {
        disks.root = capacity.root
        disks.extras = capacity.extras
      }
      capacity = disks
      capacityTimeout.restart()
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
    id: capacityTimeout
    interval: 180000
    onTriggered: stream.capacity = { root: null, extras: [], swap: { total: 0, used: 0, percent: -1 } }
  }

  Timer {
    id: timeout
    interval: 45000
    onTriggered: {
      stream.status = "Stale"
      stream.stalled = true
      stream.sample = [-1, -1, -1]
      stream.capacity = null
      capacityTimeout.stop()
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
      capacityTimeout.stop()
      stream.snapshot = null
      stream.now = Date.now()
      retry.interval = stream.retryMs
      retry.restart()
    }
  }

  Component.onCompleted: process.running = true
}

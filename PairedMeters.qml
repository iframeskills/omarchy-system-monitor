pragma ComponentBehavior: Bound

import QtQuick
import QtQml.Models
import qs.Commons

Grid {
  id: pair
  required property var panel
  required property var localReadings
  required property bool showAge
  required property bool vertical
  required property string host
  readonly property bool validHost: /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(host)
  readonly property string localName: String(panel.setting("localHostLabel", "")).trim() || localReadings.hostname || "Local"
  readonly property string remoteName: host || "Remote"
  readonly property var localValues: [localReadings.cpuPercent, localReadings.memoryPercent, localReadings.gpuPercent]
  readonly property var remoteValues: stream ? stream.sample : [-1, -1, -1]
  readonly property var remoteCapacity: stream ? stream.capacity : null
  readonly property string remoteDetail: stream ? stream.detail : (host ? "Invalid SSH host" : "Set a remote SSH host")
  property var stream: null
  columns: vertical || !validHost ? 1 : 2
  spacing: vertical ? Style.space(5) : 0

  Instantiator {
    model: pair.validHost ? [pair.host] : []
    delegate: RemoteMetrics {
      pluginPath: pair.localReadings.pluginPath
      showAge: pair.showAge
    }
    onObjectAdded: function(index, object) { pair.stream = object }
    onObjectRemoved: function(index, object) { if (pair.stream === object) pair.stream = null }
  }

  HostMeters {
    panel: pair.panel
    hostname: pair.localName
    values: pair.localValues
    vertical: pair.vertical
  }

  HostMeters {
    visible: pair.validHost
    panel: pair.panel
    hostname: pair.remoteName
    values: pair.remoteValues
    vertical: pair.vertical
    remote: true
  }
}

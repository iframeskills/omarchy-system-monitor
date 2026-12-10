import QtQuick
import "Metrics.js" as Model

QtObject {
  id: shown

  required property var metrics
  required property bool live

  property var perCore: []
  property var cpuHistory: []
  property var memoryHistory: []
  property var gpuHistory: []
  property var thermalHistory: []
  property var networkDownHistory: []
  property var networkUpHistory: []
  property double uptimeSeconds: 0
  property double memoryUsed: 0
  property double memoryTotal: 0
  property real networkDownBps: -1
  property real networkUpBps: -1
  property real diskReadBps: -1
  property real diskWriteBps: -1

  readonly property real networkPeak: Math.max(Model.peakValue(networkDownHistory), Model.peakValue(networkUpHistory))
  readonly property real thermalPeak: Model.peakValue(thermalHistory)
  readonly property real coreMaximum: Model.maximumPercent(perCore)

  component Held: Binding {
    when: shown.live
    restoreMode: Binding.RestoreNone
  }

  Held on perCore { value: shown.metrics.perCore }
  Held on cpuHistory { value: shown.metrics.cpuHistory }
  Held on memoryHistory { value: shown.metrics.memoryHistory }
  Held on gpuHistory { value: shown.metrics.gpuHistory }
  Held on thermalHistory { value: shown.metrics.thermalHistory }
  Held on networkDownHistory { value: shown.metrics.networkDownHistory }
  Held on networkUpHistory { value: shown.metrics.networkUpHistory }
  Held on uptimeSeconds { value: shown.metrics.uptimeSeconds }
  Held on memoryUsed { value: shown.metrics.memoryUsed }
  Held on memoryTotal { value: shown.metrics.memoryTotal }
  Held on networkDownBps { value: shown.metrics.networkDownBps }
  Held on networkUpBps { value: shown.metrics.networkUpBps }
  Held on diskReadBps { value: shown.metrics.diskReadBps }
  Held on diskWriteBps { value: shown.metrics.diskWriteBps }
}

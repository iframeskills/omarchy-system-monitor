import QtQuick
import qs.Commons
import qs.Ui

KeyboardPanel {
  id: panel
  required property var root
  required property var metrics
  readonly property Item keyCatcher: contentLoader.item
  readonly property Item scrollArea: contentLoader.item ? contentLoader.item.scrollArea : null
  owner: root
  bar: root.bar
  open: root.opened && contentLoader.item !== null
  focusTarget: keyCatcher
  contentWidth: panel.fittedContentWidth(Style.space(380))
  contentHeight: panel.fittedContentHeight(contentLoader.item ? contentLoader.item.columnHeight : 0, Style.space(600 + metrics.extraFilesystems.length * 40 + (root.paired?.remoteCapacity ? (root.paired.remoteCapacity.extras.length + 3) * 40 : 0) + (metrics.hasPlatformSensors ? metrics.platformSensors.length * 40 + (metrics.fanMode === "custom" ? 400 : 300) : 0)))

  function buildContent() {
    contentLoader.active = true
  }

  Loader {
    id: contentLoader
    anchors.fill: parent
    focus: true
    active: false
    sourceComponent: MonitorContent {
      root: panel.root
      metrics: panel.metrics
    }
  }
}

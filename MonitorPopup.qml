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
  contentHeight: panel.fittedContentHeight(contentLoader.item ? contentLoader.item.columnHeight : 0)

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

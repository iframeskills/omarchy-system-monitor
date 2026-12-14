pragma ComponentBehavior: Bound

import QtQuick
import qs.Commons

Rectangle {
  id: host
  required property var panel
  required property string hostname
  required property var values
  property bool remote: false
  property bool expanded: false
  property bool vertical: false
  property string detail: ""
  readonly property int gap: Style.space(4)
  readonly property int inset: Style.space(expanded ? 7 : 3)
  readonly property int meterWidth: Style.space(24)
  implicitWidth: layout.implicitWidth + inset * 2
  implicitHeight: layout.implicitHeight + (expanded ? inset * 2 : 0)
  color: remote ? Qt.rgba(panel.accent.r, panel.accent.g, panel.accent.b, 0.11) : "transparent"

  Grid {
    id: layout
    anchors.centerIn: parent
    verticalItemAlignment: Grid.AlignVCenter
    columns: host.expanded || host.vertical ? 1 : 2
    spacing: host.gap

    Text {
      text: host.hostname
      textFormat: Text.PlainText
      elide: Text.ElideRight
      width: host.expanded ? host.width - 2 * host.inset
        : Math.min(implicitWidth, host.vertical ? host.meterWidth : Style.space(65))
      color: host.remote ? host.panel.accent : host.panel.foreground
      font.family: host.panel.fontFamily
      font.pixelSize: Style.font.caption
      font.bold: true
    }

    Grid {
      columns: host.expanded || host.vertical ? 1 : 3
      spacing: host.gap

      Repeater {
        model: ["CPU", "MEM", "GPU"]
        delegate: Item {
          id: metric
          required property string modelData
          required property int index
          readonly property real value: host.values[index]
          width: host.expanded ? host.width - host.inset * 2 : host.meterWidth
          height: host.expanded ? Math.max(label.implicitHeight, result.implicitHeight)
            : label.implicitHeight + track.height + 1

          Text {
            id: label
            text: metric.modelData
            color: host.panel.foreground
            font.family: host.panel.fontFamily
            font.pixelSize: Style.font.caption
          }

          Rectangle {
            id: track
            anchors.left: parent.left
            anchors.leftMargin: host.expanded ? Style.space(45) : 0
            anchors.right: parent.right
            anchors.rightMargin: host.expanded ? result.width + host.gap : 0
            y: host.expanded ? (parent.height - height) / 2 : label.height + 1
            height: Style.space(host.expanded ? 9 : 3)
            color: host.panel.trackColor

            Rectangle {
              visible: metric.value >= 0
              width: parent.width * Math.max(0, Math.min(100, metric.value)) / 100
              height: parent.height
              color: metric.value >= host.panel.criticalThreshold ? host.panel.stressCriticalColor
                : metric.value >= host.panel.warningThreshold ? host.panel.stressWarningColor : host.panel.accent
            }

            Rectangle {
              visible: metric.value < 0
              anchors.centerIn: parent
              width: Math.min(parent.width, Style.space(6))
              height: 1
              color: host.panel.muted
            }
          }

          Text {
            id: result
            anchors.right: parent.right
            width: Style.space(38)
            visible: host.expanded
            horizontalAlignment: Text.AlignRight
            text: host.panel.percent(metric.value)
            color: host.panel.foreground
            font.family: host.panel.fontFamily
            font.pixelSize: Style.font.caption
          }
        }
      }
    }

    Text {
      visible: host.expanded && text !== ""
      width: host.expanded ? host.width - host.inset * 2 : 0
      text: host.detail
      textFormat: Text.PlainText
      wrapMode: Text.Wrap
      color: host.panel.muted
      font.family: host.panel.fontFamily
      font.pixelSize: Style.font.caption
    }
  }
}

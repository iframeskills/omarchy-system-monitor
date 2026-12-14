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
  readonly property int gap: Style.space(expanded ? 4 : 7)
  readonly property int inset: Style.space(expanded ? 7 : vertical ? 3 : 8)
  readonly property int meterWidth: Style.space(24)
  readonly property color meterColor: expanded ? panel.accent : (panel.themePalette.cyan || panel.accent)
  readonly property color hostnameColor: remote ? meterColor
    : expanded ? panel.foreground : (panel.themePalette.yellow || panel.foreground)
  implicitWidth: layout.implicitWidth + inset * 2
  implicitHeight: layout.implicitHeight + (expanded ? inset * 2 : Style.space(8))
  color: remote && (expanded || vertical) ? Qt.rgba(meterColor.r, meterColor.g, meterColor.b, 0.11) : "transparent"

  Rectangle {
    visible: host.remote && !host.expanded && !host.vertical
    anchors.left: parent.left
    anchors.verticalCenter: parent.verticalCenter
    width: 1
    height: Style.space(12)
    color: Qt.rgba(host.panel.foreground.r, host.panel.foreground.g, host.panel.foreground.b, 0.18)
  }

  Item {
    visible: host.remote && !host.expanded && host.vertical
    anchors.left: parent.left
    anchors.top: parent.top
    width: host.vertical ? host.width : Style.space(3)
    height: host.vertical ? Style.space(3) : host.height

    Repeater {
      model: 2
      Rectangle {
        required property int index
        x: host.vertical ? 0 : index * Style.space(2)
        y: host.vertical ? index * Style.space(2) : 0
        width: host.vertical ? host.width : Style.space(1)
        height: host.vertical ? Style.space(1) : host.height
        color: host.meterColor
      }
    }
  }

  Grid {
    id: layout
    anchors.centerIn: parent
    verticalItemAlignment: Grid.AlignVCenter
    columns: host.expanded || host.vertical ? 1 : 2
    spacing: host.expanded ? host.gap : Style.space(8)

    Item {
      width: host.expanded ? host.width - 2 * host.inset
        : Math.min(name.implicitWidth, host.vertical ? host.meterWidth : Style.space(65))
      height: host.expanded ? name.implicitHeight : Math.ceil(nameMetrics.tightBoundingRect.height)

      TextMetrics { id: nameMetrics; font: name.font; text: host.hostname }

      Text {
        id: name
        width: parent.width
        y: host.expanded ? 0 : -baselineOffset - nameMetrics.tightBoundingRect.y
        text: host.hostname
        textFormat: Text.PlainText
        elide: Text.ElideRight
        color: host.hostnameColor
        font.family: host.panel.fontFamily
        font.pixelSize: host.expanded || host.vertical ? Style.font.caption : Style.font.body
        font.bold: true
      }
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
          readonly property rect labelBounds: labelMetrics.tightBoundingRect
          width: host.expanded ? host.width - host.inset * 2 : host.meterWidth
          height: host.expanded ? Math.max(label.implicitHeight, result.implicitHeight)
            : Math.ceil(labelBounds.height) + track.height + Style.space(3)

          TextMetrics { id: labelMetrics; font: label.font; text: metric.modelData }

          Text {
            id: label
            y: host.expanded ? 0 : -baselineOffset - metric.labelBounds.y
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
            y: host.expanded ? (parent.height - height) / 2 : Math.ceil(metric.labelBounds.height) + Style.space(3)
            height: Style.space(host.expanded ? 9 : 4)
            color: host.expanded ? host.panel.trackColor
              : Qt.rgba(host.panel.foreground.r, host.panel.foreground.g, host.panel.foreground.b, 0.25)

            Rectangle {
              visible: metric.value >= 0
              width: parent.width * Math.max(0, Math.min(100, metric.value)) / 100
              height: parent.height
              color: metric.value >= host.panel.criticalThreshold ? host.panel.stressCriticalColor
                : metric.value >= host.panel.warningThreshold ? host.panel.stressWarningColor : host.meterColor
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

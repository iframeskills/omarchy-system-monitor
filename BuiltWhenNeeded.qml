import QtQuick

Loader {
  required property bool needed

  active: false
  visible: needed
  onNeededChanged: if (needed) active = true
}

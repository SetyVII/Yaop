import QtQuick
import QtQuick.Layouts
import "."

// Labeled password input (masked); same look as OnbField.
ColumnLayout {
    id: root
    property string label: ""
    property alias text: input.text
    spacing: 6

    Text {
        text: root.label
        color: Theme.muted
        font.family: Theme.mono
        font.pixelSize: 11
        font.letterSpacing: Theme.track(1.2)
    }
    Rectangle {
        Layout.fillWidth: true
        Layout.preferredHeight: 36
        radius: Theme.radius
        color: Theme.field
        border.width: 1
        border.color: input.activeFocus ? Theme.ice : Theme.fieldLine

        TextInput {
            id: input
            anchors.fill: parent
            anchors.margins: 10
            verticalAlignment: TextInput.AlignVCenter
            color: Theme.text
            font.family: Theme.mono
            font.pixelSize: 13
            echoMode: TextInput.Password
            clip: true
            selectByMouse: true
        }
    }
}

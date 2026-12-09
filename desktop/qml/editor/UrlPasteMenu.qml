import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../"

// Paste URL as… menu (HowTo.dc.html flow 6: Inline link | Chip | Bookmark card | Wide card)
Popup {
    id: urlPasteMenu
    required property ListView view
    property int currentIndex: 2
    readonly property var choices: [
        { mode: "link", icon: "text", label: qsTr("Inline link"), hint: "" },
        { mode: "chip", icon: "shape", label: qsTr("Chip"), hint: "" },
        { mode: "card", icon: "web", label: qsTr("Bookmark card"), hint: "ENTER" },
        { mode: "wide", icon: "web", label: qsTr("Wide card"), hint: "" }
    ]
    function accept(mode) {
        close()
        if (view.session && view.pasteUrlValue.length > 0)
            view.session.pasteUrlAs(view.pasteUrlRow, view.pasteUrlCaret,
                                          view.pasteUrlDoc, view.pasteUrlValue, mode)
    }
    x: Math.max(24, Math.min(view.width - width - 24, 96))
    y: Math.max(24, Math.min(view.height - height - 24, 140))
    width: 310
    padding: 0
    modal: false
    focus: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    background: Rectangle {
        color: Theme.sheet
        border.width: 1; border.color: Theme.line2
    }
    contentItem: ColumnLayout {
        spacing: 0
        Text {
            Layout.margins: 12; Layout.bottomMargin: 6
            text: Theme.caps(qsTr("PASTE AS"))
            color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
        }
        Repeater {
            model: urlPasteMenu.choices
            delegate: Rectangle {
                required property var modelData
                required property int index
                readonly property bool on: urlPasteMenu.currentIndex === index
                Layout.fillWidth: true; implicitHeight: 36
                color: on ? Theme.accent : upH.hovered ? Theme.panel2 : "transparent"
                RowLayout {
                    anchors.fill: parent; anchors.leftMargin: 12; anchors.rightMargin: 12; spacing: 10
                    TintedIcon {
                        name: modelData.icon; size: 15
                        color: on ? Theme.accentInk : (modelData.mode === "card" || modelData.mode === "wide" ? Theme.weblink : Theme.dim)
                    }
                    Text {
                        Layout.fillWidth: true
                        text: modelData.label
                        color: on ? Theme.accentInk : Theme.bodyText
                        font.family: Theme.body; font.pixelSize: 14
                    }
                    Text {
                        visible: modelData.hint.length > 0
                        text: modelData.hint
                        color: on ? Theme.accentInk : Theme.label
                        font.family: Theme.mono; font.pixelSize: 10
                    }
                }
                HoverHandler { id: upH; cursorShape: Qt.PointingHandCursor; onHoveredChanged: if (hovered) urlPasteMenu.currentIndex = index }
                TapHandler { onTapped: urlPasteMenu.accept(modelData.mode) }
            }
        }
        Rectangle { Layout.fillWidth: true; Layout.preferredHeight: 1; Layout.topMargin: 4; color: Theme.line }
        Text {
            Layout.fillWidth: true; Layout.margins: 10
            text: Theme.caps(qsTr("Creates a Web link object (except Inline link)"))
            color: Theme.label; font.family: Theme.mono; font.pixelSize: 9
            wrapMode: Text.WordWrap
        }
    }
    Keys.onPressed: (ev) => {
        if (ev.key === Qt.Key_Down) { ev.accepted = true; currentIndex = (currentIndex + 1) % choices.length }
        else if (ev.key === Qt.Key_Up) { ev.accepted = true; currentIndex = (currentIndex - 1 + choices.length) % choices.length }
        else if (ev.key === Qt.Key_Return || ev.key === Qt.Key_Enter) { ev.accepted = true; accept(choices[currentIndex].mode) }
        else if (ev.key === Qt.Key_Escape) { ev.accepted = true; close() }
    }
}

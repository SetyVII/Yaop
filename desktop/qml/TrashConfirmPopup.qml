import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."

// Confirmation before moving the open object to the trash, with its backlinks.
Popup {
    id: trashPopup
    required property Item page
    anchors.centerIn: Overlay.overlay
    width: Math.min(440, page.width - 40)
    padding: 20
    modal: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside

    background: Rectangle {
        radius: Theme.radiusLg
        color: Theme.sheet
        border.color: Theme.line2
        border.width: 1
    }

    contentItem: ColumnLayout {
        spacing: 12

        Text {
            text: Theme.caps(qsTr("MOVE TO TRASH"))
            color: Theme.text
            font.family: Theme.mono
            font.pixelSize: 12
            font.letterSpacing: Theme.track(1.4)
        }

        Text {
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            text: page.pendingTrashBacklinks.length > 0
                  ? qsTr("This object is referenced in %1 place(s). Moving it to trash will hide those links until restored:").arg(page.pendingTrashBacklinks.length)
                  : qsTr("Move \"%1\" to trash? It can be restored from Trash within 30 days.").arg(page.session ? page.session.plainTitle : "")
            color: Theme.dim
            font.family: Theme.body
            font.pixelSize: 13
        }

        Repeater {
            model: page.pendingTrashBacklinks.slice(0, 6)
            delegate: Rectangle {
                required property var modelData
                Layout.fillWidth: true
                implicitHeight: 34
                radius: Theme.radius
                color: Theme.panel
                border.color: Theme.line
                border.width: 1

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 10
                    anchors.rightMargin: 10
                    spacing: 8
                    Text {
                        text: modelData.title !== undefined ? modelData.title : ""
                        color: Theme.text
                        font.family: Theme.body
                        font.pixelSize: 12
                        font.weight: Font.Medium
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                    }
                    Text {
                        text: modelData.snippet !== undefined ? modelData.snippet : ""
                        color: Theme.muted
                        font.family: Theme.body
                        font.pixelSize: 11
                        elide: Text.ElideRight
                        Layout.maximumWidth: 180
                    }
                }
            }
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            Item { Layout.fillWidth: true }
            Button {
                text: Theme.caps(qsTr("CANCEL"))
                small: true
                onClicked: trashPopup.close()
            }
            Button {
                text: Theme.caps(qsTr("MOVE TO TRASH"))
                small: true
                onClicked: {
                    trashPopup.close()
                    if (page.session) {
                        const oid = page.session.objectId
                        ws.deleteObject(oid)
                        page.closeRequested()
                        if (page.appWindow)
                            page.appWindow.showToast(qsTr("Moved to trash"))
                    }
                }
            }
        }
    }
}

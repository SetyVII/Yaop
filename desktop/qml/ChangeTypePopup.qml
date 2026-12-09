import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."

// Change the open object's type: pick a type, see which properties carry over, confirm.
Popup {
    id: changeTypePopup
    required property Item page
    anchors.centerIn: Overlay.overlay
    width: Math.min(460, page.width - 40)
    padding: 20
    modal: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside

    property string targetTypeId: "note"
    property var previewData: ({ error: "", loose: [], properties: [] })
    readonly property var candidateTypes: {
        if (!ws) return []
        const fixed = ["image", "audio", "pdf", "video", "file", "journal", "tag"]
        return ws.allTypes().filter(t => fixed.indexOf(t.id) < 0 && (!page.session || t.id !== page.session.typeId))
    }

    function refreshPreview() {
        if (!ws || !page.session || !targetTypeId) return
        previewData = ws.previewTypeChange(page.session.objectId, targetTypeId)
    }
    function openForCurrent() {
        if (!page.session || candidateTypes.length === 0) return
        targetTypeId = candidateTypes[0].id
        refreshPreview()
        open()
    }
    onTargetTypeIdChanged: refreshPreview()

    Overlay.modal: Rectangle { color: Theme.scrim }
    background: Rectangle {
        radius: Theme.radiusLg
        color: Theme.sheet
        border.color: Theme.line2
        border.width: 1
    }

    contentItem: ColumnLayout {
        spacing: 14

        Text {
            text: Theme.caps(qsTr("CHANGE %1 TO").arg(page.session ? Theme.typeName(page.session.typeId).toUpperCase() : ""))
            color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
        }

        Flow {
            Layout.fillWidth: true; spacing: 6
            Repeater {
                model: changeTypePopup.candidateTypes
                delegate: Chip {
                    required property var modelData
                    text: modelData.name || modelData.id
                    typeId: modelData.id
                    active: changeTypePopup.targetTypeId === modelData.id
                    onClicked: changeTypePopup.targetTypeId = modelData.id
                }
            }
        }

        Text {
            visible: changeTypePopup.previewData.error && changeTypePopup.previewData.error.length > 0
            Layout.fillWidth: true
            text: changeTypePopup.previewData.error === "fixed_type"
                  ? qsTr("This type is fixed (media, journal, or tag) and cannot be converted.")
                  : String(changeTypePopup.previewData.error || "")
            color: Theme.danger; font.family: Theme.body; font.pixelSize: 13; wrapMode: Text.WordWrap
        }

        ColumnLayout {
            visible: !changeTypePopup.previewData.error
            Layout.fillWidth: true; spacing: 4
            Text {
                text: Theme.caps(qsTr("PROPERTIES"))
                color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
            }
            Repeater {
                model: changeTypePopup.previewData.loose || []
                delegate: Rectangle {
                    required property var modelData
                    Layout.fillWidth: true; implicitHeight: 32; color: "transparent"
                    Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }
                    RowLayout {
                        anchors.fill: parent; spacing: 10
                        Text { Layout.fillWidth: true; text: modelData.key; color: Theme.bodyText; font.family: Theme.body; font.pixelSize: 13 }
                        Text { text: "→"; color: Theme.label }
                        Text { text: qsTr("kept as loose property"); color: Theme.muted; font.family: Theme.body; font.pixelSize: 13 }
                    }
                }
            }
            Text {
                visible: !changeTypePopup.previewData.loose || changeTypePopup.previewData.loose.length === 0
                text: qsTr("All existing properties fit the target type.")
                color: Theme.dim; font.family: Theme.body; font.pixelSize: 13
            }
            Text {
                Layout.fillWidth: true; Layout.topMargin: 6
                text: qsTr("Nothing is deleted: properties that don't match stay saved and reappear if you switch back.")
                color: Theme.muted; font.family: Theme.body; font.pixelSize: 12; wrapMode: Text.WordWrap
            }
        }

        RowLayout {
            Layout.fillWidth: true; spacing: 10
            Item { Layout.fillWidth: true }
            Button { small: true; text: qsTr("Cancel"); onClicked: changeTypePopup.close() }
            Button {
                small: true; primary: true
                text: qsTr("Change type")
                enabled: !changeTypePopup.previewData.error && changeTypePopup.targetTypeId.length > 0
                onClicked: if (page.session && ws) {
                    if (ws.changeObjectType(page.session.objectId, changeTypePopup.targetTypeId)) {
                        changeTypePopup.close()
                        if (page.appWindow) page.appWindow.showToast(qsTr("Object type changed"))
                    }
                }
            }
        }
    }
}

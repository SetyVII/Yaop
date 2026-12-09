import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."

// Cover of a web link object from an image URL.
Popup {
    id: webCoverPopup
    required property Item page
    anchors.centerIn: Overlay.overlay
    width: Math.min(440, page.width - 40)
    padding: 18
    modal: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
    onOpened: {
        webCoverInput.text = ""
        webCoverInput.forceActiveFocus()
    }

    background: Rectangle {
        radius: Theme.radiusLg
        color: Theme.sheet
        border.color: Theme.line2
        border.width: 1
    }

    contentItem: ColumnLayout {
        spacing: 12
        Text {
            text: Theme.caps(qsTr("SET WEB COVER"))
            color: Theme.text
            font.family: Theme.mono
            font.pixelSize: 12
            font.letterSpacing: Theme.track(1.4)
        }
        Rectangle {
            Layout.fillWidth: true
            Layout.preferredHeight: 36
            radius: Theme.radius
            color: Theme.panel
            border.color: webCoverInput.activeFocus ? Theme.ice : Theme.line
            border.width: 1
            TextInput {
                id: webCoverInput
                anchors.fill: parent
                anchors.leftMargin: 10
                anchors.rightMargin: 10
                verticalAlignment: TextInput.AlignVCenter
                color: Theme.text
                font.family: Theme.body
                font.pixelSize: 13
                clip: true
                onAccepted: setWebCoverBtn.applyCover()
                Text {
                    anchors.verticalCenter: parent.verticalCenter
                    visible: webCoverInput.length === 0
                    text: qsTr("https://… image URL")
                    color: Theme.faint
                    font: webCoverInput.font
                }
            }
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 8
            Item { Layout.fillWidth: true }
            Button { text: Theme.caps(qsTr("CANCEL")); small: true; onClicked: webCoverPopup.close() }
            Button {
                id: setWebCoverBtn
                text: Theme.caps(qsTr("SET COVER"))
                small: true
                enabled: webCoverInput.text.trim().length > 0
                function applyCover() {
                    const u = webCoverInput.text.trim()
                    if (u.length === 0 || !page.session)
                        return
                    ws.setWebCoverUrl(page.session.objectId, u)
                    webCoverPopup.close()
                    if (page.appWindow)
                        page.appWindow.showToast(qsTr("Fetching web cover…"))
                }
                onClicked: applyCover()
            }
        }
    }
}

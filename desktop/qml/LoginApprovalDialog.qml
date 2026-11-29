import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."

// "Is it you?" for a password sign-in on another device (spec/auth.md). The stream's
// login_request (and every reconnect) makes the approver re-read the pending list. Review
// answers it so both screens show the same code; Approve is never the default.
Popup {
    id: root
    property var appWindow
    modal: true
    focus: true
    closePolicy: Popup.CloseOnEscape
    anchors.centerIn: Overlay.overlay
    width: 420
    padding: 24
    visible: approver.loginId !== ""
    onClosed: if (approver.loginId !== "") approver.dismiss()

    LoginApprover {
        id: approver
        workspace: ws
        onApproved: if (root.appWindow) root.appWindow.showToast(qsTr("Sign-in approved"))
    }

    background: Rectangle { color: Theme.page; radius: Theme.radius; border.width: 1; border.color: Theme.ice }

    ColumnLayout {
        anchors.fill: parent
        spacing: 14
        Text { text: qsTr("Is it you?"); color: Theme.text; font.family: Theme.body; font.pixelSize: 18 }
        Text {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            color: Theme.dim
            font.family: Theme.body
            font.pixelSize: 13
            text: qsTr("New sign-in from %1 (%2).").arg(approver.requestName)
                .arg(approver.requestPlatform === "android" ? qsTr("Android")
                     : approver.requestPlatform === "desktop" ? qsTr("desktop") : qsTr("web"))
        }
        ColumnLayout {
            visible: approver.code !== ""
            spacing: 6
            Text { text: qsTr("Approve only if the other device shows this same code:"); color: Theme.dim; font.family: Theme.body; font.pixelSize: 12 }
            Text { text: approver.code; color: Theme.ice; font.family: Theme.code; font.pixelSize: 34 }
        }
        RowLayout {
            spacing: 10
            Button {
                text: Theme.caps(qsTr("DENY"))
                danger: true
                enabled: !approver.busy
                onClicked: approver.deny()
            }
            Item { Layout.fillWidth: true }
            Button {
                text: approver.code === "" ? Theme.caps(qsTr("REVIEW")) : Theme.caps(qsTr("APPROVE"))
                enabled: !approver.busy
                onClicked: approver.code === "" ? approver.review() : approver.approve()
            }
        }
    }
}

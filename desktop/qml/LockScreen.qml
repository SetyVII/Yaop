import QtQuick
import QtQuick.Layouts
import "."

// Full-window lock (spec §15.5): username + password login with 24-word recovery.
Item {
    id: root
    anchors.fill: parent
    visible: appLock.locked
    z: 1000
    focus: visible

    property bool error: false
    property bool recovering: false
    property string errorText: ""
    property int retry: 0

    onVisibleChanged: {
        if (visible) {
            recovering = false
            error = false
            errorText = ""
            userInput.text = appLock.username
            pinInput.text = ""
            recoverPhrase.text = ""
            recoverUser.text = appLock.username
            recoverPass.text = ""
            if (appLock.username.length > 0) pinInput.forceActiveFocus()
            else pinInput.forceActiveFocus()
        }
    }

    Timer { id: tick; interval: 1000; running: root.visible; repeat: true; onTriggered: root.retry = appLock.retryInSeconds }

    AppBackground { anchors.fill: parent; glyphs: true }
    // swallow every pointer event: the app underneath is not reachable
    MouseArea { anchors.fill: parent; hoverEnabled: true; onPressed: root.recovering ? recoverPhrase.forceActiveFocus() : pinInput.forceActiveFocus() }

    ColumnLayout {
        anchors.centerIn: parent
        width: Math.min(400, parent.width - 48)
        spacing: 16

        Rectangle {
            Layout.alignment: Qt.AlignHCenter
            Layout.preferredWidth: 56
            Layout.preferredHeight: 56
            radius: 28
            color: Theme.accent
            Text {
                anchors.centerIn: parent
                text: "Y"
                color: Theme.accentInk
                font.family: Theme.pixel
                font.weight: Font.ExtraBold
                font.pixelSize: 34
            }
        }

        Row {
            Layout.alignment: Qt.AlignHCenter
            spacing: 10
            Text { text: qsTr("YAOP"); color: Theme.text; font.family: Theme.display; font.pixelSize: 28; font.weight: Font.Medium }
            Text {
                text: root.recovering ? qsTr("recovery") : qsTr("sign in")
                color: Theme.ice
                font.family: Theme.pixel
                font.weight: Font.ExtraBold
                font.pixelSize: 28
            }
        }

        // ---- Login mode (username + password, or legacy PIN)
        ColumnLayout {
            visible: !root.recovering
            Layout.fillWidth: true
            spacing: 12

            Rectangle {
                visible: appLock.username.length > 0
                Layout.fillWidth: true
                Layout.preferredHeight: 46
                radius: 23
                color: Theme.panel
                border.width: 1
                border.color: root.error ? Theme.late : (userInput.activeFocus ? Theme.ice : "transparent")

                TextInput {
                    id: userInput
                    anchors.fill: parent
                    anchors.leftMargin: 20
                    anchors.rightMargin: 20
                    verticalAlignment: TextInput.AlignVCenter
                    horizontalAlignment: TextInput.AlignHCenter
                    color: Theme.text
                    font.family: Theme.body
                    font.pixelSize: 15
                    enabled: root.retry === 0
                    onTextEdited: { root.error = false; root.errorText = "" }
                    onAccepted: pinInput.forceActiveFocus()
                    Text {
                        anchors.centerIn: parent
                        visible: userInput.length === 0
                        text: Theme.caps(qsTr("USERNAME"))
                        color: Theme.muted
                        font.family: Theme.mono
                        font.pixelSize: 12
                        font.letterSpacing: Theme.track(2)
                    }
                }
            }

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 46
                radius: 23
                color: Theme.panel
                border.width: 1
                border.color: root.error ? Theme.late : (pinInput.activeFocus ? Theme.ice : "transparent")

                TextInput {
                    id: pinInput
                    anchors.fill: parent
                    anchors.leftMargin: 20
                    anchors.rightMargin: 20
                    verticalAlignment: TextInput.AlignVCenter
                    horizontalAlignment: TextInput.AlignHCenter
                    echoMode: TextInput.Password
                    passwordCharacter: "•"
                    color: Theme.text
                    font.family: Theme.mono
                    font.pixelSize: 16
                    font.letterSpacing: Theme.track(2)
                    enabled: root.retry === 0
                    onTextEdited: { root.error = false; root.errorText = "" }
                    onAccepted: {
                        const ok = appLock.username.length > 0
                            ? appLock.unlockWithCredentials(userInput.text, text)
                            : appLock.unlock(text)
                        if (ok) {
                            text = ""
                        } else {
                            root.error = true
                            root.errorText = appLock.username.length > 0
                                ? qsTr("Incorrect username or password.")
                                : qsTr("Wrong PIN.")
                            root.retry = appLock.retryInSeconds
                            text = ""
                        }
                    }
                    Text {
                        anchors.centerIn: parent
                        visible: pinInput.length === 0
                        text: appLock.username.length > 0 ? Theme.caps(qsTr("PASSWORD")) : Theme.caps(qsTr("PIN"))
                        color: Theme.muted
                        font.family: Theme.mono
                        font.pixelSize: 12
                        font.letterSpacing: Theme.track(2)
                    }
                }
            }

            Text {
                Layout.alignment: Qt.AlignHCenter
                visible: root.error || root.retry > 0
                text: root.retry > 0 ? qsTr("Too many attempts. Try again in %1 s.").arg(root.retry) : root.errorText
                color: Theme.late
                font.family: Theme.body
                font.pixelSize: 13
            }

            Button {
                Layout.alignment: Qt.AlignHCenter
                text: Theme.caps(qsTr("SIGN IN"))
                primary: true
                enabled: pinInput.length > 0 && root.retry === 0
                onClicked: pinInput.accepted()
            }

            Button {
                Layout.alignment: Qt.AlignHCenter
                text: qsTr("Forgot password? Recover with 24 words")
                onClicked: {
                    root.recovering = true
                    root.error = false
                    root.errorText = ""
                    recoverUser.text = appLock.username
                    recoverPhrase.forceActiveFocus()
                }
            }
        }

        // ---- Recovery mode (24-word phrase + new username + new password)
        ColumnLayout {
            visible: root.recovering
            Layout.fillWidth: true
            spacing: 10

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 84
                radius: 16
                color: Theme.panel
                border.width: 1
                border.color: root.error ? Theme.late : (recoverPhrase.activeFocus ? Theme.ice : "transparent")

                TextEdit {
                    id: recoverPhrase
                    anchors.fill: parent
                    anchors.margins: 12
                    wrapMode: TextEdit.Wrap
                    color: Theme.text
                    font.family: Theme.mono
                    font.pixelSize: 12
                    onTextChanged: { root.error = false; root.errorText = "" }
                    Text {
                        visible: recoverPhrase.length === 0
                        text: qsTr("24-word recovery phrase...")
                        color: Theme.muted
                        font.family: Theme.mono
                        font.pixelSize: 12
                    }
                }
            }

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 44
                radius: 22
                color: Theme.panel
                border.width: 1
                border.color: recoverUser.activeFocus ? Theme.ice : "transparent"

                TextInput {
                    id: recoverUser
                    anchors.fill: parent
                    anchors.leftMargin: 18
                    anchors.rightMargin: 18
                    verticalAlignment: TextInput.AlignVCenter
                    color: Theme.text
                    font.family: Theme.body
                    font.pixelSize: 14
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        visible: recoverUser.length === 0
                        text: Theme.caps(qsTr("USERNAME"))
                        color: Theme.muted
                        font.family: Theme.mono
                        font.pixelSize: 11
                    }
                }
            }

            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 44
                radius: 22
                color: Theme.panel
                border.width: 1
                border.color: recoverPass.activeFocus ? Theme.ice : "transparent"

                TextInput {
                    id: recoverPass
                    anchors.fill: parent
                    anchors.leftMargin: 18
                    anchors.rightMargin: 18
                    verticalAlignment: TextInput.AlignVCenter
                    echoMode: TextInput.Password
                    passwordCharacter: "•"
                    color: Theme.text
                    font.family: Theme.mono
                    font.pixelSize: 14
                    Text {
                        anchors.verticalCenter: parent.verticalCenter
                        visible: recoverPass.length === 0
                        text: Theme.caps(qsTr("NEW PASSWORD (6+)"))
                        color: Theme.muted
                        font.family: Theme.mono
                        font.pixelSize: 11
                    }
                }
            }

            Text {
                Layout.alignment: Qt.AlignHCenter
                visible: root.error
                text: root.errorText
                color: Theme.late
                font.family: Theme.body
                font.pixelSize: 13
            }

            RowLayout {
                Layout.alignment: Qt.AlignHCenter
                spacing: 10
                Button {
                    text: Theme.caps(qsTr("BACK"))
                    onClicked: {
                        root.recovering = false
                        root.error = false
                        root.errorText = ""
                    }
                }
                Button {
                    text: Theme.caps(qsTr("RESET & SIGN IN"))
                    primary: true
                    enabled: recoverPhrase.length > 0 && recoverUser.length > 0 && recoverPass.length >= 6
                    onClicked: {
                        if (appLock.recoverWithPhrase(recoverPhrase.text, recoverUser.text, recoverPass.text)) {
                            recoverPhrase.text = ""
                            recoverPass.text = ""
                            root.recovering = false
                        } else {
                            root.error = true
                            root.errorText = qsTr("Invalid 24-word phrase or password too short.")
                        }
                    }
                }
            }
        }
    }
}

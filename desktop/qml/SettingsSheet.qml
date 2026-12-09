import QtQuick
import QtQuick.Dialogs
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."

// Settings: server connection, sync status, cache management.

Popup {
    id: settingsSheet

    x: (parent.width - width) / 2
    y: Math.max(16, Math.min(80, parent.height * 0.08))
    width: Math.min(520, parent.width - 80)
    height: Math.min(contentCol.implicitHeight + 28, parent.height - 2 * y)
    padding: 14
    modal: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside

    // dim: the page behind goes ink-blue, not neutral grey
    Overlay.modal: Rectangle { color: Theme.scrim }

    background: Rectangle {
        radius: Theme.radiusLg
        color: Theme.sheet
        border.color: Theme.line2
        border.width: 1
    }

    // Scrolls when the window is shorter than the sheet (vault + devices grew it past 600 px).
    Flickable {
        id: sheetFlick
        anchors.fill: parent
        contentWidth: width
        contentHeight: contentCol.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

    ColumnLayout {
        id: contentCol
        width: sheetFlick.width
        spacing: 14

        Text {
            text: Theme.caps(qsTr("APPEARANCE"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }
        // This device only; all four looks share every screen.
        RowLayout {
            Layout.fillWidth: true
            spacing: 8
            Repeater {
                model: [
                    { key: "noir", label: qsTr("Black"), hint: qsTr("Pure black, single accent") },
                    { key: "slate", label: qsTr("Slate"), hint: qsTr("Neutral gray, rounded") },
                    { key: "sky", label: qsTr("Sky"), hint: qsTr("Deep blue, mono labels") },
                    { key: "eleven", label: qsTr("Light"), hint: qsTr("Warm white, ElevenLabs style") }
                ]
                delegate: Rectangle {
                    required property var modelData
                    readonly property bool on: (modelData.key === "noir" && Theme.noir)
                                            || (modelData.key === "slate" && Theme.slate && !Theme.eleven)
                                            || (modelData.key === "eleven" && Theme.eleven)
                                            || (modelData.key === "sky" && !Theme.modern)
                    Layout.fillWidth: true
                    implicitHeight: 54
                    radius: Theme.radius
                    color: on ? (Theme.noir ? Theme.accent : Theme.panel2) : apHover.hovered ? Theme.panel : "transparent"
                    border.width: 1
                    border.color: on ? (Theme.noir ? Theme.accent : Theme.ice) : Theme.line
                    Column {
                        anchors.verticalCenter: parent.verticalCenter
                        x: 12
                        width: parent.width - 24
                        spacing: 2
                        Text { width: parent.width; elide: Text.ElideRight; text: modelData.label; color: on && Theme.noir ? Theme.accentInk : Theme.text; font.family: Theme.body; font.pixelSize: 13; font.weight: Font.Medium }
                        Text { width: parent.width; elide: Text.ElideRight; text: modelData.hint; color: on && Theme.noir ? Theme.accentInk : Theme.muted; font.family: Theme.body; font.pixelSize: 11 }
                    }
                    HoverHandler { id: apHover; cursorShape: Qt.PointingHandCursor }
                    TapHandler { onTapped: Theme.setScheme(modelData.key) }
                }
            }
        }
        // Accent color (Estética negra — Colors.dc.html)
        RowLayout {
            visible: Theme.noir
            Layout.fillWidth: true
            spacing: 8
            Text {
                text: Theme.caps(qsTr("ACCENT"))
                color: Theme.muted
                font.family: Theme.mono
                font.pixelSize: 11
                font.letterSpacing: Theme.track(1.2)
            }
            Item { Layout.fillWidth: true }
            Repeater {
                model: Theme.accentOptions
                delegate: Rectangle {
                    required property var modelData
                    readonly property bool on: Theme.store.accentHex.toUpperCase() === modelData.hex.toUpperCase()
                    implicitWidth: 32
                    implicitHeight: 32
                    color: "transparent"
                    border.width: 1
                    border.color: on ? Theme.text : Theme.line
                    Rectangle {
                        anchors.fill: parent
                        anchors.margins: 4
                        color: modelData.hex
                    }
                    HoverHandler { cursorShape: Qt.PointingHandCursor }
                    TapHandler { onTapped: Theme.setAccent(modelData.hex) }
                    ToolTip.visible: hovered; ToolTip.text: modelData.label; ToolTip.delay: 300
                    property bool hovered: false
                }
            }
        }
        // Reduce motion: every animation becomes instant (Theme.motion).
        Rectangle {
            Layout.fillWidth: true
            implicitHeight: 54
            radius: Theme.radius
            color: Theme.reduceMotion ? Theme.panel2 : rmHover.hovered ? Theme.panel : "transparent"
            border.width: 1
            border.color: Theme.reduceMotion ? Theme.ice : Theme.line
            Column {
                anchors.verticalCenter: parent.verticalCenter
                x: 12
                spacing: 2
                Text { text: qsTr("Reduce motion"); color: Theme.text; font.family: Theme.body; font.pixelSize: 14; font.weight: Font.Medium }
                Text { text: Theme.reduceMotion ? qsTr("On · changes are instant") : qsTr("Off · short transitions"); color: Theme.muted; font.family: Theme.body; font.pixelSize: 12 }
            }
            HoverHandler { id: rmHover; cursorShape: Qt.PointingHandCursor }
            TapHandler { onTapped: Theme.setReduceMotion(!Theme.reduceMotion) }
        }

        Text {
            text: Theme.caps(qsTr("SERVER"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }

        // sync status row
        RowLayout {
            Layout.fillWidth: true
            spacing: 10

            Rectangle {
                Layout.preferredWidth: 8
                Layout.preferredHeight: 8
                color: ws ? (ws.connected ? Theme.accent : Theme.danger) : Theme.danger
            }
            Text {
                Layout.fillWidth: true
                text: ws ? (ws.connected
                            ? (ws.live ? qsTr("Connected · live stream active")
                                       : qsTr("Connected"))
                            : qsTr("Offline"))
                         : ""
                color: Theme.dim
                font.family: Theme.body
                font.pixelSize: 12
            }
            Text {
                text: ws ? qsTr("pending %1 · cursor %2").arg(ws.pendingCount).arg("") : ""
                color: Theme.faint
                font.family: Theme.mono
                font.pixelSize: 11
            }
        }

        // server url
        ColumnLayout {
            spacing: 6
            Layout.fillWidth: true

            Text {
                text: Theme.caps(qsTr("SERVER URL"))
                color: Theme.muted
                font.family: Theme.mono
                font.pixelSize: 11
                font.letterSpacing: Theme.track(1.2)
            }
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 36
                radius: Theme.eleven ? 10 : 0
                color: Theme.field
                border.color: urlInput.activeFocus ? Theme.line3 : Theme.line

                TextInput {
                    id: urlInput
                    anchors.fill: parent
                    anchors.leftMargin: 10
                    anchors.rightMargin: 10
                    verticalAlignment: TextInput.AlignVCenter
                    text: ws ? ws.serverUrl : ""
                    color: Theme.text
                    font.family: Theme.mono
                    font.pixelSize: 12
                    clip: true
                }
            }
        }

        // token
        ColumnLayout {
            spacing: 6
            Layout.fillWidth: true

            Text {
                text: Theme.caps(qsTr("BEARER TOKEN"))
                color: Theme.muted
                font.family: Theme.mono
                font.pixelSize: 11
                font.letterSpacing: Theme.track(1.2)
            }
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 36
                radius: Theme.eleven ? 10 : 0
                color: Theme.field
                border.color: tokenInput.activeFocus ? Theme.line3 : Theme.line

                TextInput {
                    id: tokenInput
                    anchors.fill: parent
                    anchors.leftMargin: 10
                    anchors.rightMargin: 10
                    verticalAlignment: TextInput.AlignVCenter
                    text: ws ? ws.bearerToken : ""
                    color: Theme.dim
                    font.family: Theme.mono
                    font.pixelSize: 11
                    echoMode: TextInput.Password
                    clip: true
                }
            }
        }


        // ---- vault: recovery phrase, add device (QR), devices (spec §15.2–15.3)
        PairingFlow {
            id: pairing
            serverUrl: ws ? ws.serverUrl : ""
            workspace: ws
        }

        Text {
            text: Theme.caps(qsTr("VAULT"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            Button {
                text: phraseText.visible ? Theme.caps(qsTr("HIDE PHRASE")) : Theme.caps(qsTr("SHOW RECOVERY PHRASE"))
                onClicked: { phraseText.visible = !phraseText.visible; phraseText.text = phraseText.visible && ws ? ws.recoveryPhrase() : "" }
            }
            Button {
                text: Theme.caps(qsTr("ADD A DEVICE"))
                onClicked: pairing.hostStart()
            }
            Button {
                text: Theme.caps(qsTr("DEVICES"))
                onClicked: { if (ws) ws.refreshDevices() }
            }
        }

        Text {
            id: phraseText
            visible: false
            Layout.fillWidth: true
            color: Theme.text
            font.family: Theme.mono
            font.pixelSize: 12
            wrapMode: Text.WordWrap
        }

        // ---- password sign-in (spec/auth.md)
        LoginApprover { id: account; workspace: ws }
        Text {
            text: Theme.caps(qsTr("PASSWORD SIGN-IN"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }
        Text {
            Layout.fillWidth: true
            text: qsTr("Sign in on a new device with username and password. You always approve it from one you already have; the password never decrypts your vault.")
            color: Theme.dim
            wrapMode: Text.WordWrap
            font.pixelSize: 12
        }
        Text {
            text: account.accountUser !== "" ? qsTr("On for %1").arg(account.accountUser) : qsTr("Off")
            color: Theme.text
            font.pixelSize: 12
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            OnbField { id: accountUser; Layout.fillWidth: true; label: Theme.caps(qsTr("USERNAME")) }
            OnbField { id: accountPassword; Layout.fillWidth: true; label: Theme.caps(qsTr("NEW PASSWORD")) }
        }
        Text {
            Layout.fillWidth: true
            text: account.accountMessage !== "" ? account.accountMessage : qsTr("At least 16 characters, 6 different, without your username.")
            color: account.accountMessage !== "" ? Theme.ice : Theme.faint
            wrapMode: Text.WordWrap
            font.pixelSize: 11
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            Button { text: Theme.caps(qsTr("GENERATE")); onClicked: accountPassword.text = account.generatePassword() }
            Button {
                text: Theme.caps(qsTr("SAVE"))
                primary: true
                enabled: accountPassword.text !== ""
                onClicked: { account.saveAccount(accountUser.text, accountPassword.text) }
            }
            Button {
                visible: account.accountUser !== ""
                text: Theme.caps(qsTr("TURN OFF"))
                danger: true
                onClicked: account.turnOffAccount()
            }
        }
        Connections {
            target: settingsSheet
            function onOpened() { account.loadAccount() }
        }

        // ---- backup (.yaop, spec §15.6)
        Text {
            text: Theme.caps(qsTr("BACKUP"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }
        Text {
            Layout.fillWidth: true
            text: qsTr("One encrypted file with the whole vault and its media. It opens with your 24 words, no server needed.")
            color: Theme.dim
            wrapMode: Text.WordWrap
            font.pixelSize: 12
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            Button { text: Theme.caps(qsTr("EXPORT BACKUP")); onClicked: exportDialog.open() }
            Button { text: Theme.caps(qsTr("RESTORE FROM BACKUP")); onClicked: restoreDialog.open() }
        }
        Text {
            id: backupStatus
            visible: text.length > 0
            Layout.fillWidth: true
            color: text.indexOf("error") === 0 ? Theme.danger : Theme.text
            font.family: Theme.mono
            font.pixelSize: 12
            wrapMode: Text.WordWrap
        }
        FileDialog {
            id: exportDialog
            fileMode: FileDialog.SaveFile
            nameFilters: [qsTr("YAOP backup (*.yaop)")]
            defaultSuffix: "yaop"
            onAccepted: if (ws) backupStatus.text = ws.exportBackup(selectedFile.toString().replace(/^file:\/\//, ""))
        }
        FileDialog {
            id: restoreDialog
            fileMode: FileDialog.OpenFile
            nameFilters: [qsTr("YAOP or Facultas backup (*.yaop *.facultas)"), qsTr("All files (*)")]
            onAccepted: if (ws) backupStatus.text = ws.restoreBackup(selectedFile.toString().replace(/^file:\/\//, ""))
        }

        ColumnLayout {
            visible: pairing.state !== "idle"
            Layout.fillWidth: true
            spacing: 8
            QrCode {
                visible: pairing.state === "waiting"
                modules: pairing.qrModules
                cell: 5
                Layout.alignment: Qt.AlignHCenter
            }
            TextEdit {
                visible: pairing.state === "waiting"
                Layout.fillWidth: true
                readOnly: true
                selectByMouse: true
                text: pairing.qrPayload
                color: Theme.faint
                font.family: Theme.mono
                font.pixelSize: 11
                wrapMode: TextEdit.WrapAnywhere
            }
            Text {
                visible: pairing.state === "waiting"
                text: qsTr("Scan it from the new device, or copy this code into it.")
                color: Theme.dim; font.family: Theme.body; font.pixelSize: 11
            }
            Text {
                visible: pairing.state === "compare"
                text: qsTr("Does the new device show this code?")
                color: Theme.dim; font.family: Theme.body; font.pixelSize: 11
            }
            Text {
                visible: pairing.state === "compare"
                text: pairing.code
                color: Theme.ice; font.family: Theme.code; font.pixelSize: 32
            }
            Text { visible: pairing.state === "done"; text: qsTr("Device added."); color: Theme.ice; font.family: Theme.body; font.pixelSize: 12 }
            Text { visible: pairing.state === "failed"; text: pairing.error; color: Theme.danger; font.family: Theme.body; font.pixelSize: 12 }
            RowLayout {
                spacing: 10
                Button { visible: pairing.state === "compare"; text: Theme.caps(qsTr("THEY MATCH")); primary: true; onClicked: pairing.hostApprove() }
                Button { text: Theme.caps(qsTr("CANCEL")); small: true; onClicked: pairing.cancel() }
            }
        }

        Text {
            visible: ws && ws.devicesNote.length > 0
            text: ws ? ws.devicesNote : ""
            color: Theme.danger; font.family: Theme.body; font.pixelSize: 11
        }
        Repeater {
            model: ws ? ws.devices : []
            delegate: RowLayout {
                required property var modelData
                Layout.fillWidth: true
                spacing: 8
                Text {
                    Layout.fillWidth: true
                    text: modelData.id.substring(0, 14) + (modelData.mine ? "  ·  " + qsTr("this device") : (modelData.revoked ? "  ·  " + qsTr("revoked") : ""))
                    color: Theme.dim; font.family: Theme.mono; font.pixelSize: 11
                }
                Button {
                    visible: !modelData.mine && !modelData.revoked
                    small: true
                    text: Theme.caps(qsTr("REVOKE"))
                    onClicked: ws.revokeDevice(modelData.id)
                }
            }
        }


        // ---- browser extension local bridge (product §22.5)
        Text {
            text: Theme.caps(qsTr("BROWSER EXTENSION"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            Rectangle {
                Layout.preferredWidth: 8
                Layout.preferredHeight: 8
                color: captureBridge && captureBridge.running ? Theme.accent : Theme.faint
            }
            Text {
                Layout.fillWidth: true
                text: !captureBridge ? ""
                    : captureBridge.running
                        ? qsTr("Listening on 127.0.0.1:%1").arg(captureBridge.listenPort)
                        : (captureBridge.lastError.length > 0 ? captureBridge.lastError : qsTr("Disabled"))
                color: Theme.dim
                font.family: Theme.mono
                font.pixelSize: 11
            }
            Button {
                small: true
                text: captureBridge && captureBridge.enabled ? Theme.caps(qsTr("DISABLE")) : Theme.caps(qsTr("ENABLE"))
                onClicked: if (captureBridge) captureBridge.enabled = !captureBridge.enabled
            }
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 8
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: 34
                radius: Theme.eleven ? 10 : 0
                color: Theme.panel
                border.color: Theme.line
                Text {
                    anchors.fill: parent
                    anchors.leftMargin: 10
                    anchors.rightMargin: 10
                    verticalAlignment: Text.AlignVCenter
                    text: captureBridge ? captureBridge.token : ""
                    color: Theme.dim
                    font.family: Theme.mono
                    font.pixelSize: 11
                    elide: Text.ElideMiddle
                }
            }
            Button {
                small: true
                text: Theme.caps(qsTr("COPY TOKEN"))
                onClicked: {
                    if (captureBridge && ws) {
                        ws.copyTextToClipboard(captureBridge.token)
                        extStatus.text = qsTr("Token copied to clipboard.")
                    }
                }
            }
            Button {
                small: true
                text: Theme.caps(qsTr("REGENERATE"))
                onClicked: {
                    if (captureBridge) {
                        captureBridge.regenerateToken()
                        extStatus.text = qsTr("New token generated — paste it in the extension settings.")
                    }
                }
            }
        }
        Text {
            id: extStatus
            visible: text.length > 0
            Layout.fillWidth: true
            color: Theme.dim
            font.family: Theme.body
            font.pixelSize: 11
            wrapMode: Text.WordWrap
        }

        // ---- local lock (spec §15.5): username + password at start and after N idle minutes
        Text {
            text: Theme.caps(qsTr("SIGN IN & LOCK"))
            color: Theme.ice
            font.family: Theme.mono
            font.pixelSize: 11
            font.letterSpacing: Theme.track(1.6)
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            OnbField { id: lockUser; Layout.fillWidth: true; text: appLock.username; label: Theme.caps(qsTr("USERNAME")) }
            OnbField { id: pinCurrent; visible: appLock.hasPin; Layout.fillWidth: true; label: Theme.caps(qsTr("CURRENT PASSWORD")) }
            OnbField { id: pinNew; Layout.fillWidth: true; label: appLock.hasPin ? Theme.caps(qsTr("NEW PASSWORD (6+)")) : Theme.caps(qsTr("SET PASSWORD (6+)")) }
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 10
            Button {
                text: appLock.hasPin ? Theme.caps(qsTr("UPDATE LOGIN")) : Theme.caps(qsTr("ENABLE LOGIN"))
                onClicked: pinMsg.text = appLock.setCredentials(lockUser.text, pinNew.text, pinCurrent.text)
                                         ? qsTr("Username and password saved.") : qsTr("Check username, current password and use 6+ characters.")
            }
            Button {
                visible: appLock.hasPin
                text: Theme.caps(qsTr("REMOVE"))
                onClicked: pinMsg.text = appLock.clearPin(pinCurrent.text) ? qsTr("Login lock removed.") : qsTr("Wrong current password.")
            }
            Button {
                visible: appLock.hasPin
                text: Theme.caps(qsTr("SIGN OUT"))
                onClicked: { settingsSheet.close(); appLock.lockNow() }
            }
        }
        RowLayout {
            visible: appLock.hasPin
            Layout.fillWidth: true
            spacing: 8
            Text { text: Theme.caps(qsTr("AUTO-LOCK")); color: Theme.dim; font.family: Theme.mono; font.pixelSize: 11; font.letterSpacing: Theme.track(1.2) }
            Repeater {
                model: [ { m: 1, l: "1 MIN" }, { m: 5, l: "5 MIN" }, { m: 15, l: "15 MIN" }, { m: 30, l: "30 MIN" }, { m: 0, l: Theme.caps(qsTr("START ONLY")) } ]
                delegate: Chip {
                    required property var modelData
                    text: modelData.l
                    active: appLock.timeoutMinutes === modelData.m
                    onClicked: appLock.timeoutMinutes = modelData.m
                }
            }
        }
        Text { id: pinMsg; visible: text.length > 0; Layout.fillWidth: true; wrapMode: Text.WordWrap; color: Theme.dim; font.family: Theme.body; font.pixelSize: 12 }

        RowLayout {
            Layout.fillWidth: true
            spacing: 10

            Button {
                text: Theme.caps(qsTr("SAVE & RESYNC"))
                onClicked: {
                    if (ws) {
                        if (urlInput.text.trim().length > 0 && urlInput.text !== ws.serverUrl)
                            ws.serverUrl = urlInput.text.trim()
                        if (tokenInput.text.trim().length > 0 && tokenInput.text !== ws.bearerToken)
                            ws.bearerToken = tokenInput.text.trim()
                        ws.syncNow()
                    }
                    settingsSheet.close()
                }
            }
            Button {
                text: Theme.caps(qsTr("FULL RESYNC"))
                onClicked: {
                    if (ws)
                        ws.triggerFullSync()
                    settingsSheet.close()
                }
            }
            Button {
                text: Theme.caps(qsTr("PULLCHECK"))
                onClicked: {
                    if (ws)
                        ws.debugPullCheck()
                }
            }
            Item { Layout.fillWidth: true }
            Button {
                text: Theme.caps(qsTr("CLOSE"))
                small: true
                onClicked: settingsSheet.close()
            }
        }

        Text {
            Layout.fillWidth: true
            text: qsTr("The desktop keeps an offline queue in a local SQLite cache. " +
                       "Edits push automatically and mirror to every device with live sync.")
            color: Theme.faint
            font.family: Theme.body
            font.pixelSize: 11
            wrapMode: Text.WordWrap
        }
    }
    }
}

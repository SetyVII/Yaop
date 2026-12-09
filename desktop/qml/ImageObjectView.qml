import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."
import "editor"

// The open object when it is an image: the viewer pane (zoom, toolbar) and the notes column.
RowLayout {
    required property Item page
    visible: page.isImageObject
    anchors.fill: parent
    spacing: 0

    // Left #050505 viewer pane
    Rectangle {
        Layout.fillWidth: true
        Layout.fillHeight: true
        color: Theme.ink
        clip: true

        // Top viewer toolbar (56px)
        Rectangle {
            id: imgBar
            anchors.left: parent.left; anchors.right: parent.right; anchors.top: parent.top
            height: 56
            color: "transparent"
            Rectangle { anchors.left: parent.left; anchors.right: parent.right; anchors.bottom: parent.bottom; height: 1; color: Theme.lineSubtle }

            RowLayout {
                anchors.fill: parent; anchors.leftMargin: 16; anchors.rightMargin: 12; spacing: 6
                IconButton { icon: "x"; onClicked: page.closeRequested(); ToolTip.visible: hovered; ToolTip.text: qsTr("Close viewer"); ToolTip.delay: 300 }
                Text {
                    text: Theme.caps(qsTr("IMAGES · ESC CLOSES"))
                    color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
                    Layout.leftMargin: 6
                }
                Item { Layout.fillWidth: true }
                Text {
                    visible: page.allImagesList.length > 0 && page.currentImageIndex >= 0
                    text: Theme.caps((page.currentImageIndex + 1) + " / " + page.allImagesList.length)
                    color: Theme.muted; font.family: Theme.mono; font.pixelSize: 11
                    Layout.rightMargin: 6
                }
                IconButton {
                    icon: "chevron-left"
                    enabled: page.currentImageIndex > 0
                    opacity: enabled ? 1 : 0.35
                    onClicked: if (page.currentImageIndex > 0 && page.appWindow)
                        page.appWindow.openObject(page.allImagesList[page.currentImageIndex - 1].id)
                }
                IconButton {
                    icon: "chevron-right"
                    enabled: page.currentImageIndex >= 0 && page.currentImageIndex < page.allImagesList.length - 1
                    opacity: enabled ? 1 : 0.35
                    onClicked: if (page.currentImageIndex < page.allImagesList.length - 1 && page.appWindow)
                        page.appWindow.openObject(page.allImagesList[page.currentImageIndex + 1].id)
                }
                IconButton {
                    icon: "layout-sidebar-right"
                    active: page.imageNotesOpen
                    onClicked: page.imageNotesOpen = !page.imageNotesOpen
                    ToolTip.visible: hovered; ToolTip.text: qsTr("Toggle notes panel"); ToolTip.delay: 300
                }
            }
        }

        // Zoomable image canvas
        Flickable {
            id: imgViewerFlick
            anchors.left: parent.left; anchors.right: parent.right
            anchors.top: imgBar.bottom; anchors.bottom: parent.bottom
            contentWidth: Math.max(width, viewerPic.width)
            contentHeight: Math.max(height, viewerPic.height)
            interactive: page.imageZoom > 1.0
            boundsBehavior: Flickable.StopAtBounds
            clip: true

            PrivateImage {
                id: viewerPic
                inObject: true
                readonly property real natW: Math.max(1, implicitWidth)
                readonly property real natH: Math.max(1, implicitHeight)
                readonly property real fitScale: Math.min(1, (imgViewerFlick.width - 80) / natW, (imgViewerFlick.height - 120) / natH)
                width: natW * fitScale * page.imageZoom
                height: natH * fitScale * page.imageZoom
                x: (imgViewerFlick.contentWidth - width) / 2
                y: (imgViewerFlick.contentHeight - height) / 2
                source: {
                    if (!page.isImageObject || !page.session || !ws) return ""
                    const p = ws.assetLocalPath(page.session.assetId)
                    return p.length > 0 ? "file://" + p : ""
                }
                sourceSize: Qt.size(2048, 2048)
                fillMode: Image.PreserveAspectFit
                smooth: true; mipmap: true; asynchronous: true; cache: true
            }
            WheelHandler {
                onWheel: (ev) => {
                    const s = ev.angleDelta.y > 0 ? 1.15 : 1 / 1.15
                    page.imageZoom = Math.max(0.5, Math.min(3.0, page.imageZoom * s))
                }
            }
        }

        // Floating bottom zoom control bar (Image.dc.html)
        Rectangle {
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.bottom: parent.bottom; anchors.bottomMargin: 24
            implicitWidth: zoomRow.implicitWidth + 8; height: 44
            color: Theme.panel2; border.width: 1; border.color: Theme.line2
            Row {
                id: zoomRow; anchors.centerIn: parent; spacing: 2
                IconButton { icon: "zoom-out"; onClicked: page.imageZoom = Math.max(0.5, Math.round((page.imageZoom - 0.25) * 100) / 100) }
                Text {
                    width: 54; height: 36
                    horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter
                    text: Math.round(page.imageZoom * 100) + "%"
                    color: Theme.bodyText; font.family: Theme.mono; font.pixelSize: 11
                }
                IconButton { icon: "zoom-in"; onClicked: page.imageZoom = Math.min(3.0, Math.round((page.imageZoom + 0.25) * 100) / 100) }
                Rectangle { width: 1; height: 22; anchors.verticalCenter: parent.verticalCenter; color: Theme.line2 }
                IconButton { icon: "arrows-maximize"; onClicked: page.imageZoom = 1.0; ToolTip.visible: hovered; ToolTip.text: qsTr("Fit (100%)"); ToolTip.delay: 300 }
                IconButton {
                    icon: "external-link"
                    onClicked: if (page.session && ws) {
                        const p = ws.assetLocalPath(page.session.assetId)
                        if (p) Qt.openUrlExternally("file://" + p)
                    }
                    ToolTip.visible: hovered; ToolTip.text: qsTr("Open original"); ToolTip.delay: 300
                }
            }
        }
    }

    // Right 440px Image Notes & Properties pane (Image.dc.html)
    Rectangle {
        visible: page.imageNotesOpen
        Layout.preferredWidth: 440
        Layout.fillHeight: true
        color: Theme.page
        Rectangle { anchors.top: parent.top; anchors.bottom: parent.bottom; anchors.left: parent.left; width: 1; color: Theme.line }

        Flickable {
            anchors.fill: parent
            contentWidth: width; contentHeight: imgNotesCol.implicitHeight + 80
            clip: true; boundsBehavior: Flickable.StopAtBounds
            ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

            ColumnLayout {
                id: imgNotesCol
                x: 32; y: 32; width: parent.width - 64; spacing: 0

                RowLayout {
                    Layout.fillWidth: true; spacing: 8
                    Rectangle {
                        implicitWidth: icRow.implicitWidth + 18; implicitHeight: 26
                        color: "transparent"; border.width: 1; border.color: Theme.line2
                        Row {
                            id: icRow; anchors.centerIn: parent; spacing: 7
                            TintedIcon { anchors.verticalCenter: parent.verticalCenter; name: "image"; size: 14; color: Theme.image }
                            Text { anchors.verticalCenter: parent.verticalCenter; text: qsTr("Image"); color: Theme.bodyText; font.family: Theme.body; font.pixelSize: 13 }
                        }
                    }
                    Item { Layout.fillWidth: true }
                    IconButton { icon: "trash"; onClicked: page.requestTrashCurrent() }
                }

                TextEdit {
                    Layout.fillWidth: true; Layout.topMargin: 16
                    wrapMode: TextEdit.WordWrap
                    text: page.session ? page.session.title : ""
                    color: Theme.text; font.family: Theme.display; font.pixelSize: 30; font.letterSpacing: -0.5
                    selectByMouse: true
                    onTextChanged: if (page.session && activeFocus && page.session.title !== text) page.session.title = text.replace(/[\r\n]+/g, " ")
                }

                TagRow {
                    Layout.fillWidth: true; Layout.topMargin: 14; Layout.bottomMargin: 14
                    objectId: page.isImageObject && page.session ? page.session.objectId : ""
                    onOpenTagRequested: (id) => { if (id && page.appWindow) page.appWindow.openObject(id) }
                }

                PropertyTable {
                    Layout.fillWidth: true
                    objectId: page.isImageObject && page.session ? page.session.objectId : ""
                    objectTypeId: "image"
                    labelWidth: 112
                    onOpenObjectRequested: (id) => { if (page.appWindow) page.appWindow.openObject(id) }
                }

                // File dimensions row
                Rectangle {
                    readonly property size dims: (page.isImageObject && page.session && ws)
                                                 ? ws.imageFileSize(ws.assetLocalPath(page.session.assetId)) : Qt.size(0, 0)
                    visible: dims.width > 0
                    Layout.fillWidth: true; Layout.preferredHeight: 36
                    color: "transparent"
                    Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }
                    RowLayout {
                        anchors.fill: parent; spacing: 12
                        Text { Layout.preferredWidth: 112; text: qsTr("File"); color: Theme.label; font.family: Theme.body; font.pixelSize: 13 }
                        Text { text: Theme.caps(parent.parent.dims.width + " × " + parent.parent.dims.height + " px"); color: Theme.dim; font.family: Theme.mono; font.pixelSize: 11 }
                    }
                }

                // Backlinks (shown right under properties so cover -> WebLink/Book/Note references are immediately clickable)
                readonly property var imageBacklinks: {
                    page.tagRev
                    return (page.isImageObject && page.session && ws)
                           ? ws.backlinksFor(page.session.objectId) : []
                }
                Text {
                    visible: imgNotesCol.imageBacklinks.length > 0
                    Layout.topMargin: 16; Layout.bottomMargin: 6
                    text: Theme.caps(qsTr("REFERENCED BY · %1").arg(imgNotesCol.imageBacklinks.length))
                    color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
                }
                Repeater {
                    model: imgNotesCol.imageBacklinks
                    delegate: Rectangle {
                        required property var modelData
                        Layout.fillWidth: true; implicitHeight: 40
                        color: iblHov.hovered ? Theme.panel2 : "transparent"
                        Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }
                        RowLayout {
                            anchors.fill: parent; spacing: 8
                            TypeBadge { typeId: modelData.typeId || ""; size: 14 }
                            Text { Layout.fillWidth: true; text: modelData.title || qsTr("Untitled"); color: Theme.bodyText; font.family: Theme.body; font.pixelSize: 13; elide: Text.ElideRight }
                            Text { text: Theme.typeLabel(modelData.typeId || ""); color: Theme.label; font.family: Theme.mono; font.pixelSize: 10 }
                        }
                        HoverHandler { id: iblHov; cursorShape: Qt.PointingHandCursor }
                        TapHandler { onTapped: if (page.appWindow) page.appWindow.openObject(modelData.id) }
                    }
                }

                // Notes blocks
                Text {
                    Layout.topMargin: 18; Layout.bottomMargin: 6
                    text: Theme.caps(qsTr("NOTES"))
                    color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
                }
                Item {
                    Layout.fillWidth: true; Layout.preferredHeight: 220
                    BlocksView {
                        anchors.fill: parent
                        session: page.isImageObject ? page.session : null
                        onOpenObjectRequested: (id) => { if (page.appWindow) page.appWindow.openObject(id) }
                        onToastRequested: (msg) => { if (page.appWindow) page.appWindow.showToast(msg) }
                    }
                }
            }
        }
    }
}

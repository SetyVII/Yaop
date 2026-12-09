import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import YAOP.Core 1.0
import "."
import "editor"

// Left column of a book object (300px): the cover and its properties stacked (Book.dc.html).
Rectangle {
    required property Item page
    signal coverRequested()
    visible: page.isBookLayout
    Layout.preferredWidth: 300
    Layout.fillHeight: true
    color: Theme.page

    Rectangle { anchors.top: parent.top; anchors.bottom: parent.bottom; anchors.right: parent.right; width: 1; color: Theme.line }

    Flickable {
        anchors.fill: parent
        contentWidth: width; contentHeight: bookCol.implicitHeight + 56
        clip: true; boundsBehavior: Flickable.StopAtBounds

        ColumnLayout {
            id: bookCol
            x: 24; y: 28; width: parent.width - 48; spacing: 0

            // Book cover box (300px tall — Book.dc.html)
            Rectangle {
                Layout.fillWidth: true; Layout.preferredHeight: 300
                color: Theme.ink; border.width: 1; border.color: Theme.line2; clip: true

                readonly property string coverUrl: {
                    if (!page.session || !ws) return ""
                    if (page.session.coverAssetId.length > 0) {
                        const p = ws.assetLocalPath(page.session.coverAssetId)
                        if (p.length > 0) return "file://" + p
                    }
                    return page.session.thumbnailUrl || ""
                }

                PrivateImage {
                    visible: parent.coverUrl.length > 0
                    inObject: true; anchors.fill: parent
                    source: parent.coverUrl
                    fillMode: Image.PreserveAspectCrop; asynchronous: true; cache: true
                }
                // Minimal geometric book placeholder when no cover is set
                Rectangle {
                    visible: parent.coverUrl.length === 0
                    anchors.centerIn: parent; width: 148; height: 214
                    color: "transparent"; border.width: 1; border.color: Theme.line3
                    Rectangle { x: 16; y: 30; width: 108; height: 1; color: Theme.line3 }
                    Rectangle { x: 16; y: 40; width: 72; height: 1; color: Theme.line3 }
                    Rectangle { anchors.centerIn: parent; width: 64; height: 64; color: Theme.accent }
                    Rectangle { x: 16; y: 184; width: 58; height: 1; color: Theme.line3 }
                }
                HoverHandler { id: bkCovHov; cursorShape: Qt.PointingHandCursor }
                TapHandler { onTapped: coverRequested() }
            }

            Text {
                Layout.topMargin: 10; Layout.bottomMargin: 16
                text: Theme.caps(qsTr("COVER · CLICK TO SET"))
                color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
            }

            PropertyTable {
                Layout.fillWidth: true
                objectId: page.isBookLayout && page.session ? page.session.objectId : ""
                objectTypeId: "book"
                stacked: true
                onOpenObjectRequested: (id) => { if (page.appWindow) page.appWindow.openObject(id) }
            }
        }
    }
}

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../"

// Right side panel (minimalist redesign):
// 2 clean segmented tabs:
//   0. Connections: inline search filter, type filter chips, collapsible local 2D graph,
//      References (backlinks), collapsible Contains, and Unlinked mentions.
//   1. Details: vertical-track Outline, Metadata, Object actions, Version History.
Item {
    id: rail

    property var session: null
    property var workspace: null
    property int activeTab: 0         // 0=connections, 1=details
    property string backlinkFilter: "all"
    property string connFilter: ""
    property bool graphOpen: false
    property bool containsOpen: true
    property int graphDepth: 1
    property int rev: 0

    property var backlinks: []
    property var unlinked: []
    property var historyList: []
    property var contained: []
    property bool selfSave: false
    property var stats: ({})
    property var localGraph: ({ nodes: [], edges: [] })

    signal scrollToBlockRequested(string blockId)
    signal openObjectRequested(string objectId)
    signal openObjectAtBlockRequested(string objectId, string blockId)
    signal changeTypeRequested()
    signal duplicateRequested()
    signal trashRequested()
    signal toastRequested(string message)

    // Opens the preview of version `i` (newest = 0) once the history has loaded.
    property int pendingVersion: -1
    function openVersion(i) {
        activeTab = 1
        if (historyList.length > i) versionPreview.show(historyList[i])
        else pendingVersion = i
    }

    function refreshAll() {
        if (!workspace || !session) {
            backlinks = []
            unlinked = []
            historyList = []
            contained = []
            stats = ({})
            localGraph = { nodes: [], edges: [] }
            return
        }
        refreshTab(activeTab, true)
    }
    function refreshTab(tab, withUnlinked) {
        if (!workspace || !session || !rail.visible) return
        const oid = session.objectId
        if (tab === 0) {
            backlinks = workspace.backlinksFor(oid) || []
            contained = workspace.containedObjects(oid) || []
            if (withUnlinked) unlinked = workspace.unlinkedMentions(oid) || []
            if (graphOpen) {
                localGraph = workspace.graphData(oid, graphDepth) || { nodes: [], edges: [] }
                localGraphCanvas.requestPaint()
            }
        } else if (tab === 1) {
            historyList = workspace.objectHistory(oid) || []
            stats = workspace.objectStats(oid) || ({})
            if (pendingVersion >= 0 && historyList.length > pendingVersion) {
                versionPreview.show(historyList[pendingVersion])
                pendingVersion = -1
            }
        }
    }

    onSessionChanged: {
        backlinkFilter = "all"
        connFilter = ""
        refreshTimer.interval = 60
        refreshTimer.restart()
    }
    onGraphOpenChanged: if (graphOpen) refreshTab(0, false)
    onGraphDepthChanged: if (graphOpen) refreshTab(0, false)
    onActiveTabChanged: refreshTab(activeTab, true)
    onVisibleChanged: if (visible) refreshTab(activeTab, true)

    Timer {
        id: refreshTimer
        interval: 60
        repeat: false
        onTriggered: rail.refreshAll()
    }
    // edits of this object: the tab without the vault-wide unlinked scan
    Timer {
        id: selfTimer
        interval: 700
        onTriggered: rail.refreshTab(rail.activeTab, false)
    }
    // edits of other objects (they may link here): everything, rarely
    Timer {
        id: othersTimer
        interval: 2500
        onTriggered: rail.refreshTab(rail.activeTab, true)
    }

    Connections {
        target: workspace
        function onBacklinksReady(objectId, objects) {
            if (session && objectId === session.objectId)
                rail.backlinks = objects
        }
        // saveObject emits objectUpdated(id) then objectListChanged: a save of this object alone
        // must not trigger the vault-wide refresh
        function onObjectListChanged() {
            rail.rev++
            if (rail.selfSave) rail.selfSave = false
            else othersTimer.restart()
        }
        function onObjectUpdated(id) {
            if (session && id === session.objectId) { rail.selfSave = true; selfTimer.restart() }
        }
        function onObjectPropertiesChanged(id) { if (session && id === session.objectId) selfTimer.restart() }
    }

    // Backlink type breakdown for filter chips (Person.dc.html)
    readonly property var backlinkTypes: {
        const counts = {}
        for (let i = 0; i < backlinks.length; i++) {
            const tid = backlinks[i].typeId || "note"
            counts[tid] = (counts[tid] || 0) + 1
        }
        const keys = Object.keys(counts)
        if (keys.length <= 1) return []
        const out = [{ id: "all", label: qsTr("All"), color: "#5A5A5A", n: backlinks.length }]
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i]
            const info = workspace ? workspace.typeInfo(k) : null
            out.push({ id: k, label: (info && info.name) ? info.name : Theme.typeName(k), color: String(Theme.typeColor(k)), n: counts[k] })
        }
        return out
    }
    readonly property var filteredBacklinks: {
        const needle = connFilter.trim().toLowerCase()
        return backlinks.filter(b => {
            if (backlinkFilter !== "all" && (b.typeId || "note") !== backlinkFilter) return false
            if (needle.length > 0 && String(b.title || "").toLowerCase().indexOf(needle) < 0) return false
            return true
        })
    }
    readonly property var filteredContained: {
        const needle = connFilter.trim().toLowerCase()
        if (needle.length === 0) return contained
        return contained.filter(c => String(c.title || "").toLowerCase().indexOf(needle) >= 0)
    }
    readonly property int totalConnections: backlinks.length + contained.length

    ColumnLayout {
        anchors.fill: parent
        spacing: 0

        // ---------------- 2-tab segmented header (Connections | Details) ----------------
        Item {
            Layout.fillWidth: true
            Layout.preferredHeight: 52

            Rectangle { anchors.left: parent.left; anchors.right: parent.right; anchors.bottom: parent.bottom; height: 1; color: Theme.line }

            Rectangle {
                anchors.left: parent.left; anchors.right: parent.right
                anchors.leftMargin: 16; anchors.rightMargin: 16
                anchors.verticalCenter: parent.verticalCenter
                height: 32
                radius: Theme.pill ? 16 : Theme.radiusSm
                color: Theme.panel
                border.width: Theme.noir ? 1 : 0
                border.color: Theme.line

                RowLayout {
                    anchors.fill: parent
                    anchors.margins: 3
                    spacing: 2

                    Repeater {
                        model: [
                            { idx: 0, label: rail.totalConnections > 0 ? qsTr("Connections · %1").arg(rail.totalConnections) : qsTr("Connections") },
                            { idx: 1, label: qsTr("Details") }
                        ]
                        delegate: Rectangle {
                            required property var modelData
                            readonly property bool on: rail.activeTab === modelData.idx
                            Layout.fillWidth: true
                            Layout.fillHeight: true
                            radius: Theme.pill ? 13 : Theme.radiusSm
                            color: on ? Theme.card : (tabHov.hovered ? Theme.hover : "transparent")
                            border.width: on && !Theme.noir ? 1 : 0
                            border.color: Theme.lineSubtle

                            Text {
                                anchors.centerIn: parent
                                text: modelData.label
                                color: on || tabHov.hovered ? Theme.text : Theme.muted
                                font.family: Theme.body
                                font.pixelSize: 12
                                font.weight: on ? Font.Medium : Font.Normal
                                elide: Text.ElideRight
                            }
                            HoverHandler { id: tabHov; cursorShape: Qt.PointingHandCursor }
                            TapHandler { onTapped: rail.activeTab = modelData.idx }
                        }
                    }
                }
            }
        }

        // ---------------- Tab bodies ----------------
        Flickable {
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: width
            contentHeight: tabBodyCol.implicitHeight + 36
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

            ColumnLayout {
                id: tabBodyCol
                x: 16; y: 14
                width: parent.width - 32
                spacing: 0

                // ===== TAB 0: CONNECTIONS (FILTER + LOCAL GRAPH + REFERENCES + CONTAINS + UNLINKED) =====
                ColumnLayout {
                    visible: rail.activeTab === 0
                    Layout.fillWidth: true
                    spacing: 0

                    // Micro-search filter + local graph toggle
                    RowLayout {
                        Layout.fillWidth: true
                        Layout.bottomMargin: 10
                        spacing: 6

                        Rectangle {
                            Layout.fillWidth: true
                            Layout.preferredHeight: 30
                            radius: Theme.eleven ? 10 : Theme.radiusSm
                            color: Theme.field
                            border.width: 1
                            border.color: connSearch.activeFocus ? Theme.line3 : Theme.line

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 8; anchors.rightMargin: 8
                                spacing: 6
                                TintedIcon { name: "search"; size: 13; color: Theme.label }
                                TextInput {
                                    id: connSearch
                                    Layout.fillWidth: true
                                    verticalAlignment: TextInput.AlignVCenter
                                    color: Theme.text; font.family: Theme.body; font.pixelSize: 12; clip: true
                                    text: rail.connFilter
                                    onTextEdited: rail.connFilter = text
                                    Text {
                                        anchors.verticalCenter: parent.verticalCenter
                                        visible: connSearch.length === 0
                                        text: qsTr("Filter connections…")
                                        color: Theme.faint; font: connSearch.font
                                    }
                                }
                                TintedIcon {
                                    visible: rail.connFilter.length > 0
                                    name: "x"; size: 12; color: Theme.muted
                                    HoverHandler { cursorShape: Qt.PointingHandCursor }
                                    TapHandler { onTapped: rail.connFilter = "" }
                                }
                            }
                        }

                        IconButton {
                            implicitWidth: 30; implicitHeight: 30
                            icon: "graph"
                            active: rail.graphOpen
                            onClicked: rail.graphOpen = !rail.graphOpen
                            ToolTip.visible: hovered; ToolTip.text: qsTr("Local graph"); ToolTip.delay: 300
                        }
                    }

                    // Collapsible local 2D graph
                    Rectangle {
                        visible: rail.graphOpen
                        Layout.fillWidth: true
                        Layout.preferredHeight: 200
                        Layout.bottomMargin: 12
                        radius: Theme.radius
                        color: Theme.card
                        border.width: 1
                        border.color: Theme.line
                        clip: true

                        Canvas {
                            id: localGraphCanvas
                            anchors.fill: parent
                            property var positions: []

                            onPaint: {
                                const ctx = getContext("2d")
                                ctx.reset()
                                ctx.fillStyle = String(Theme.card)
                                ctx.fillRect(0, 0, width, height)

                                const nodes = (rail.localGraph && rail.localGraph.nodes) ? rail.localGraph.nodes : []
                                const edges = (rail.localGraph && rail.localGraph.edges) ? rail.localGraph.edges : []
                                if (nodes.length === 0) { positions = []; return }

                                const centerId = rail.session ? rail.session.objectId : ""
                                const cx = width / 2, cy = height / 2
                                const rad = Math.min(width, height) * 0.36
                                const posById = {}
                                const posList = []
                                const others = []
                                for (let i = 0; i < nodes.length; i++) {
                                    if (nodes[i].id === centerId) {
                                        posById[nodes[i].id] = { x: cx, y: cy, node: nodes[i], center: true }
                                        posList.push(posById[nodes[i].id])
                                    } else {
                                        others.push(nodes[i])
                                    }
                                }
                                for (let i = 0; i < others.length; i++) {
                                    const a = (i / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2
                                    const r = (i % 2 === 0 ? rad : rad * 0.78)
                                    const pt = { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, node: others[i], center: false }
                                    posById[others[i].id] = pt
                                    posList.push(pt)
                                }
                                positions = posList

                                const acc = String(Theme.accent)
                                for (let i = 0; i < edges.length; i++) {
                                    const a = posById[edges[i].from], b = posById[edges[i].to]
                                    if (!a || !b) continue
                                    const direct = a.center || b.center
                                    ctx.strokeStyle = direct ? String(Theme.line2) : String(Theme.lineSubtle)
                                    ctx.lineWidth = 1
                                    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
                                }
                                for (let i = 0; i < posList.length; i++) {
                                    const p = posList[i]
                                    const rNode = p.center ? 7 : 4.5
                                    ctx.fillStyle = p.center ? acc : String(Theme.typeColor(p.node.typeId || ""))
                                    ctx.beginPath()
                                    if (Theme.noir) ctx.rect(p.x - rNode, p.y - rNode, rNode * 2, rNode * 2)
                                    else ctx.arc(p.x, p.y, rNode, 0, Math.PI * 2)
                                    ctx.fill()
                                    if (!p.center) {
                                        ctx.fillStyle = String(Theme.dim)
                                        ctx.font = "400 10px Inter"
                                        const lbl = String(p.node.title || "")
                                        ctx.fillText(lbl.length > 16 ? lbl.substring(0, 15) + "…" : lbl, p.x + rNode + 4, p.y + 3)
                                    }
                                }
                            }
                            onWidthChanged: requestPaint()
                            onHeightChanged: requestPaint()
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            onClicked: (mouse) => {
                                const pts = localGraphCanvas.positions || []
                                for (let i = 0; i < pts.length; i++) {
                                    if (pts[i].center) continue
                                    const dx = pts[i].x - mouse.x, dy = pts[i].y - mouse.y
                                    if (dx * dx + dy * dy <= 16 * 16) {
                                        rail.openObjectRequested(pts[i].node.id)
                                        return
                                    }
                                }
                            }
                        }
                    }

                    Text {
                        text: Theme.caps(qsTr("REFERENCES (%1)").arg(rail.filteredBacklinks.length))
                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
                        Layout.bottomMargin: 8
                    }

                    // Filter by source type (when multiple types link here — Person.dc.html)
                    Flow {
                        visible: rail.backlinkTypes.length > 0
                        Layout.fillWidth: true
                        Layout.bottomMargin: 10
                        spacing: 4
                        Repeater {
                            model: rail.backlinkTypes
                            delegate: Rectangle {
                                required property var modelData
                                readonly property bool on: rail.backlinkFilter === modelData.id
                                implicitWidth: bfRow.implicitWidth + 14; implicitHeight: 26
                                color: on ? Theme.accent : bfHov.hovered ? Theme.panel2 : "transparent"
                                border.width: 1; border.color: on ? Theme.accent : Theme.line
                                Row {
                                    id: bfRow; anchors.centerIn: parent; spacing: 5
                                    Rectangle { anchors.verticalCenter: parent.verticalCenter; width: 6; height: 6; color: modelData.color }
                                    Text { anchors.verticalCenter: parent.verticalCenter; text: modelData.label; color: on ? Theme.accentInk : Theme.dim; font.family: Theme.body; font.pixelSize: 12 }
                                    Text { anchors.verticalCenter: parent.verticalCenter; text: String(modelData.n); color: on ? Theme.accentInk : Theme.label; font.family: Theme.mono; font.pixelSize: 10 }
                                }
                                HoverHandler { id: bfHov; cursorShape: Qt.PointingHandCursor }
                                TapHandler { onTapped: rail.backlinkFilter = modelData.id }
                            }
                        }
                    }

                    Repeater {
                        model: rail.filteredBacklinks
                        delegate: Rectangle {
                            id: blItem
                            required property var modelData
                            Layout.fillWidth: true
                            implicitHeight: blCol.implicitHeight + 24
                            color: blHov.hovered ? Theme.panel2 : "transparent"

                            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }

                            ColumnLayout {
                                id: blCol
                                anchors.left: parent.left; anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                anchors.leftMargin: blHov.hovered ? 6 : 0
                                spacing: 5
                                Behavior on anchors.leftMargin { NumberAnimation { duration: Theme.fast } }

                                RowLayout {
                                    Layout.fillWidth: true; spacing: 8
                                    TypeBadge { typeId: blItem.modelData.typeId || ""; size: 14 }
                                    Text {
                                        Layout.fillWidth: true
                                        text: blItem.modelData.title || qsTr("Untitled")
                                        color: blHov.hovered ? Theme.text : Theme.bodyText
                                        font.family: Theme.body; font.pixelSize: 14
                                        elide: Text.ElideRight
                                    }
                                    Text {
                                        text: Theme.typeLabel(blItem.modelData.typeId || "")
                                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
                                    }
                                }
                                Text {
                                    visible: (blItem.modelData.snippet || "").length > 0
                                    Layout.fillWidth: true
                                    text: blItem.modelData.snippet || ""
                                    color: Theme.muted; font.family: Theme.body; font.pixelSize: 12; lineHeight: 1.4
                                    wrapMode: Text.WordWrap; maximumLineCount: 3; elide: Text.ElideRight
                                }
                            }
                            HoverHandler { id: blHov; cursorShape: Qt.PointingHandCursor }
                            TapHandler {
                                onTapped: {
                                    if (blItem.modelData.blockId && blItem.modelData.blockId.length > 0)
                                        rail.openObjectAtBlockRequested(blItem.modelData.id, blItem.modelData.blockId)
                                    else
                                        rail.openObjectRequested(blItem.modelData.id)
                                }
                            }
                        }
                    }

                    Text {
                        visible: rail.filteredBacklinks.length === 0
                        Layout.topMargin: 6
                        text: qsTr("Nothing links here yet.")
                        color: Theme.faint; font.family: Theme.body; font.pixelSize: 13
                    }

                    // Collapsible Contains section inside Connections tab
                    RowLayout {
                        Layout.fillWidth: true
                        Layout.topMargin: 20
                        Layout.bottomMargin: 6
                        Text {
                            Layout.fillWidth: true
                            text: Theme.caps(qsTr("CONTAINS (%1)").arg(rail.filteredContained.length))
                            color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
                        }
                        Text {
                            text: rail.containsOpen ? "▴" : "▾"
                            color: Theme.muted; font.pixelSize: 11
                        }
                        HoverHandler { cursorShape: Qt.PointingHandCursor }
                        TapHandler { onTapped: rail.containsOpen = !rail.containsOpen }
                    }
                    Repeater {
                        model: rail.containsOpen ? rail.filteredContained : []
                        delegate: Rectangle {
                            id: cItem
                            required property var modelData
                            Layout.fillWidth: true
                            implicitHeight: 34
                            radius: Theme.radiusSm
                            color: cHov.hovered ? Theme.panel2 : "transparent"
                            Behavior on color { ColorAnimation { duration: Theme.fast } }
                            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }
                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: 4
                                anchors.rightMargin: 4
                                spacing: 10
                                TypeBadge { typeId: cItem.modelData.typeId; size: 14 }
                                Text {
                                    Layout.fillWidth: true
                                    text: cItem.modelData.title || qsTr("Untitled")
                                    color: cHov.hovered ? Theme.text : Theme.bodyText
                                    font.family: Theme.body; font.pixelSize: 13
                                    elide: Text.ElideRight
                                }
                            }
                            HoverHandler { id: cHov; cursorShape: Qt.PointingHandCursor }
                            TapHandler { onTapped: rail.openObjectRequested(cItem.modelData.id) }
                        }
                    }
                    Text {
                        visible: rail.containsOpen && rail.filteredContained.length === 0
                        Layout.fillWidth: true
                        text: qsTr("Mention an object with @ or embed it, and it shows here.")
                        color: Theme.faint; font.family: Theme.body; font.pixelSize: 12
                        wrapMode: Text.WordWrap
                    }

                    // Unlinked mentions (shown only when present)
                    Text {
                        visible: rail.unlinked.length > 0
                        Layout.topMargin: 22; Layout.bottomMargin: 6
                        text: Theme.caps(qsTr("UNLINKED MENTIONS · %1").arg(rail.unlinked.length))
                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
                    }
                    Repeater {
                        model: rail.unlinked
                        delegate: Rectangle {
                            id: ulItem
                            required property var modelData
                            Layout.fillWidth: true
                            implicitHeight: ulCol.implicitHeight + 20
                            color: "transparent"
                            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }

                            ColumnLayout {
                                id: ulCol
                                anchors.left: parent.left; anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                spacing: 6

                                RowLayout {
                                    Layout.fillWidth: true; spacing: 8
                                    TypeBadge { typeId: ulItem.modelData.typeId || ""; size: 14 }
                                    Text {
                                        Layout.fillWidth: true
                                        text: ulItem.modelData.title || qsTr("Untitled")
                                        color: Theme.bodyText; font.family: Theme.body; font.pixelSize: 13
                                        elide: Text.ElideRight
                                        HoverHandler { cursorShape: Qt.PointingHandCursor }
                                        TapHandler { onTapped: rail.openObjectRequested(ulItem.modelData.objectId) }
                                    }
                                    Rectangle {
                                        implicitWidth: linkBtnLbl.implicitWidth + 14; implicitHeight: 22
                                        radius: Theme.pill ? 11 : Theme.radiusSm
                                        color: lnkHov.hovered ? Theme.accent : "transparent"
                                        border.width: 1; border.color: lnkHov.hovered ? Theme.accent : Theme.line2
                                        Text {
                                            id: linkBtnLbl; anchors.centerIn: parent
                                            text: qsTr("Link")
                                            color: lnkHov.hovered ? Theme.accentInk : Theme.bodyText
                                            font.family: Theme.body; font.pixelSize: 11
                                        }
                                        HoverHandler { id: lnkHov; cursorShape: Qt.PointingHandCursor }
                                        TapHandler {
                                            onTapped: if (rail.workspace && rail.session) {
                                                if (rail.workspace.linkUnlinkedMention(rail.session.objectId, ulItem.modelData)) {
                                                    rail.refreshAll()
                                                    rail.toastRequested(qsTr("Mention linked"))
                                                }
                                            }
                                        }
                                    }
                                }
                                Text {
                                    visible: (ulItem.modelData.snippet || "").length > 0
                                    Layout.fillWidth: true
                                    text: ulItem.modelData.snippet || ""
                                    color: Theme.muted; font.family: Theme.body; font.pixelSize: 12
                                    wrapMode: Text.WordWrap; maximumLineCount: 2; elide: Text.ElideRight
                                }
                            }
                        }
                    }
                }

                // ===== TAB 1: DETAILS + OUTLINE + VERSION HISTORY + ACTIONS =====
                ColumnLayout {
                    visible: rail.activeTab === 1
                    Layout.fillWidth: true
                    spacing: 0

                    // Outline (clean vertical track, no H2/H3 badges)
                    Text {
                        text: Theme.caps(qsTr("OUTLINE"))
                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
                        Layout.bottomMargin: 8
                    }
                    Item {
                        visible: !!rail.session && !!rail.session.outline && rail.session.outline.length > 0
                        Layout.fillWidth: true
                        Layout.preferredHeight: outlineCol.implicitHeight
                        Rectangle {
                            x: 2; y: 2; width: 1; height: parent.height - 4
                            color: Theme.line
                        }
                        ColumnLayout {
                            id: outlineCol
                            anchors.left: parent.left; anchors.right: parent.right
                            spacing: 1
                            Repeater {
                                model: rail.session ? rail.session.outline : []
                                delegate: Rectangle {
                                    required property var modelData
                                    required property int index
                                    Layout.fillWidth: true; implicitHeight: 28
                                    color: outHov.hovered ? Theme.panel : "transparent"
                                    Rectangle {
                                        x: 2; width: 2; height: parent.height
                                        color: index === 0 ? Theme.text : (outHov.hovered ? Theme.line3 : "transparent")
                                    }
                                    Text {
                                        anchors.left: parent.left; anchors.leftMargin: (modelData.level - 1) * 10 + 12
                                        anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                                        text: modelData.text
                                        color: index === 0 || outHov.hovered ? Theme.text : Theme.dim
                                        font.family: Theme.body
                                        font.pixelSize: modelData.level <= 2 ? 13 : 12
                                        font.weight: index === 0 ? Font.Medium : Font.Normal
                                        elide: Text.ElideRight
                                    }
                                    HoverHandler { id: outHov; cursorShape: Qt.PointingHandCursor }
                                    TapHandler { onTapped: rail.scrollToBlockRequested(modelData.id) }
                                }
                            }
                        }
                    }
                    Text {
                        visible: !rail.session || !rail.session.outline || rail.session.outline.length === 0
                        text: qsTr("No headings yet.")
                        color: Theme.faint; font.family: Theme.body; font.pixelSize: 12
                    }

                    // Metadata rows (Book.dc.html)
                    Text {
                        Layout.topMargin: 24; Layout.bottomMargin: 6
                        text: Theme.caps(qsTr("INFO"))
                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
                    }
                    component MetaRow: Rectangle {
                        property string k: ""
                        property string v: ""
                        Layout.fillWidth: true; implicitHeight: 38
                        color: "transparent"
                        Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }
                        RowLayout {
                            anchors.fill: parent
                            Text { text: k; color: Theme.label; font.family: Theme.body; font.pixelSize: 13 }
                            Item { Layout.fillWidth: true }
                            Text { text: v; color: Theme.bodyText; font.family: Theme.body; font.pixelSize: 13 }
                        }
                    }
                    MetaRow {
                        k: qsTr("Type")
                        v: {
                            if (!rail.session) return ""
                            const info = rail.workspace ? rail.workspace.typeInfo(rail.session.typeId) : null
                            return (info && info.name) ? info.name : Theme.typeName(rail.session.typeId)
                        }
                    }
                    MetaRow {
                        k: qsTr("Words")
                        v: String(rail.stats.words || 0)
                    }
                    MetaRow {
                        k: qsTr("Sentences · paragraphs")
                        v: (rail.stats.sentences || 0) + " · " + (rail.stats.paragraphs || 0)
                    }
                    MetaRow {
                        k: qsTr("Characters")
                        v: String(rail.stats.characters || 0)
                    }
                    MetaRow {
                        k: qsTr("Created")
                        v: rail.stats.createdAt ? Qt.formatDateTime(new Date(rail.stats.createdAt), "d MMM yyyy, HH:mm") : "—"
                    }
                    MetaRow {
                        k: qsTr("Updated")
                        v: rail.stats.updatedAt ? Qt.formatDateTime(new Date(rail.stats.updatedAt), "d MMM yyyy, HH:mm") : "—"
                    }
                    MetaRow {
                        k: qsTr("History")
                        v: (rail.historyList.length === 1 ? qsTr("1 version") : qsTr("%1 versions").arg(rail.historyList.length)) + qsTr(" · 30 days")
                    }
                    MetaRow {
                        k: qsTr("Encryption")
                        v: qsTr("Vault key (E2EE)")
                    }

                    // Object actions
                    Text {
                        Layout.topMargin: 24; Layout.bottomMargin: 8
                        text: Theme.caps(qsTr("ACTIONS"))
                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
                    }
                    Flow {
                        Layout.fillWidth: true
                        spacing: 6
                        Button { small: true; text: qsTr("Change type…"); onClicked: rail.changeTypeRequested() }
                        Button { small: true; text: qsTr("Duplicate"); onClicked: rail.duplicateRequested() }
                        Button {
                            small: true; text: qsTr("Copy link")
                            onClicked: if (rail.workspace && rail.session) {
                                rail.workspace.copyTextToClipboard("yaop://object/" + rail.session.objectId)
                                rail.toastRequested(qsTr("Object link copied"))
                            }
                        }
                        Button { small: true; danger: true; text: qsTr("Trash"); onClicked: rail.trashRequested() }
                    }

                    // Version history list (product §16.3, workspace_history.cpp)
                    Text {
                        Layout.topMargin: 24; Layout.bottomMargin: 6
                        text: Theme.caps(qsTr("VERSION HISTORY · %1").arg(rail.historyList.length))
                        color: Theme.label; font.family: Theme.mono; font.pixelSize: 11
                    }
                    Repeater {
                        model: rail.historyList.slice(0, 20)
                        delegate: Rectangle {
                            id: hRow
                            required property var modelData
                            Layout.fillWidth: true
                            implicitHeight: hCol.implicitHeight + 18
                            color: "transparent"
                            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: Theme.lineSubtle }
                            RowLayout {
                                id: hCol
                                anchors.left: parent.left; anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                spacing: 8
                                ColumnLayout {
                                    Layout.fillWidth: true; spacing: 2
                                    Text {
                                        text: Qt.formatDateTime(new Date(hRow.modelData.createdAt), "dd MMM, HH:mm")
                                        color: Theme.bodyText; font.family: Theme.mono; font.pixelSize: 11
                                    }
                                    Text {
                                        Layout.fillWidth: true
                                        text: qsTr("%1 blocks").arg(hRow.modelData.blockCount || 0)
                                              + (hRow.modelData.preview && hRow.modelData.preview.length > 0 ? (" · " + hRow.modelData.preview[0]) : "")
                                        color: Theme.muted; font.family: Theme.body; font.pixelSize: 12
                                        elide: Text.ElideRight
                                    }
                                }
                                Button {
                                    small: true; text: qsTr("View")
                                    onClicked: versionPreview.show(hRow.modelData)
                                }
                            }
                        }
                    }
                    Text {
                        visible: rail.historyList.length === 0
                        text: qsTr("Snapshots are saved automatically when closing an edited object.")
                        color: Theme.faint; font.family: Theme.body; font.pixelSize: 12; wrapMode: Text.WordWrap
                        Layout.fillWidth: true
                    }
                }
            }
        }
    }

    VersionPreview {
        id: versionPreview
        workspace: rail.workspace
        session: rail.session
        onRestored: (whole) => {
            rail.refreshAll()
            rail.toastRequested(whole ? qsTr("Version restored") : qsTr("Block restored"))
        }
    }
}

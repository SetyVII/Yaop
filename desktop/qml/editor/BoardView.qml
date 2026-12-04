import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import ".."

// Whiteboard (spec/whiteboard.md, docs/whiteboard.md): notes, placed objects, frames, labelled
// arrows and ink. Every edit writes only its element (`ws.writeBoardElements`), so two devices
// merge per element. A pen always draws; the mouse draws in Draw mode and otherwise moves.
Item {
    id: board
    property string objectId: ""
    property var appWindow
    property var els: []
    property real panX: 40
    property real panY: 30
    property real zoom: 1.0
    property string tool: "move"          // move | draw | erase
    property string relateFrom: ""        // "" | "pick" | element id
    property string selectedEdge: ""
    property var livePoints: []
    property bool pickerOpen: false

    implicitHeight: 560

    function refresh() { els = objectId ? ws.boardElements(objectId) : [] }
    onObjectIdChanged: refresh()
    Component.onCompleted: refresh()
    Connections {
        target: typeof ws !== "undefined" ? ws : null
        function onObjectPropertiesChanged(id) { if (id === board.objectId) board.refresh() }
    }

    function write(changes) { if (objectId) ws.writeBoardElements(objectId, changes) }
    function uid() { return Math.random().toString(36).slice(2, 10) }
    function round1(v) { return Math.floor(v * 10 + 0.5) / 10 }
    function byId(id) { for (let i = 0; i < els.length; ++i) if (els[i].id === id) return els[i]; return null }
    function nextZ() { let z = -1; for (let i = 0; i < els.length; ++i) if (els[i].z !== undefined) z = Math.max(z, els[i].z); return z + 1 }
    function toBoard(x, y) { return Qt.point((x - panX) / zoom, (y - panY) / zoom) }
    function placeAt() { const off = (els.length % 6) * 24; return Qt.point(round1((-panX + 60 + off) / zoom), round1((-panY + 40 + off) / zoom)) }
    function add(el) { el.z = nextZ(); const c = {}; c[uid()] = el; write(c) }
    function patch(id, fields) { const e = Object.assign({}, byId(id), fields); const c = {}; c[id] = e; write(c) }
    function remove(id) {
        const c = {}; c[id] = null
        for (let i = 0; i < els.length; ++i)
            if (els[i].kind === "edge" && (els[i].from === id || els[i].to === id)) c[els[i].id] = null
        write(c)
    }
    function plain(runs) { let t = ""; if (runs) for (let i = 0; i < runs.length; ++i) t += runs[i].text || ""; return t }
    function tone(name, fallback) { return name ? Theme.paletteColor(name) : fallback }
    function eraseAt(p) {
        const r = 10 / zoom, c = {}
        for (let i = 0; i < els.length; ++i) {
            const e = els[i]
            if (e.kind !== "ink" || !e.points) continue
            for (let j = 0; j + 1 < e.points.length; j += 3)
                if (Math.hypot(e.x + e.points[j] - p.x, e.y + e.points[j + 1] - p.y) < r) { c[e.id] = null; break }
        }
        if (Object.keys(c).length > 0) write(c)
    }
    function finishInk(pts) {
        if (pts.length < 6) return
        let x0 = Infinity, y0 = Infinity
        for (let i = 0; i < pts.length; i += 3) { x0 = Math.min(x0, pts[i]); y0 = Math.min(y0, pts[i + 1]) }
        const out = []
        for (let i = 0; i < pts.length; i += 3) out.push(round1(pts[i] - x0), round1(pts[i + 1] - y0), round1(pts[i + 2]))
        add({ kind: "ink", x: round1(x0), y: round1(y0), tool: "pen", color: "gray", width: 2.5, points: out })
    }
    function clickNode(id) {
        if (relateFrom === "pick") { relateFrom = id; return }
        if (relateFrom !== "") {
            if (relateFrom !== id) {
                const eid = uid(), c = {}
                c[eid] = { kind: "edge", from: relateFrom, to: id, label: "", style: "solid", directed: true, color: "gray" }
                write(c)
                selectedEdge = eid
            }
            relateFrom = ""
        }
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: 6

        RowLayout {
            Layout.fillWidth: true
            spacing: 6
            Repeater {
                model: [
                    { key: "note", label: qsTr("Note") }, { key: "object", label: qsTr("Object") },
                    { key: "frame", label: qsTr("Frame") }, { key: "relate", label: qsTr("Relate") },
                    { key: "draw", label: qsTr("Draw") }, { key: "erase", label: qsTr("Erase ink") }
                ]
                delegate: Button {
                    required property var modelData
                    text: modelData.key === "relate" && board.relateFrom !== ""
                          ? (board.relateFrom === "pick" ? qsTr("Pick source…") : qsTr("Pick target…")) : modelData.label
                    small: true
                    primary: (modelData.key === "draw" && board.tool === "draw") || (modelData.key === "erase" && board.tool === "erase")
                                 || (modelData.key === "relate" && board.relateFrom !== "") || (modelData.key === "object" && board.pickerOpen)
                    onClicked: {
                        const p = board.placeAt()
                        if (modelData.key === "note") board.add({ kind: "note", x: p.x, y: p.y, w: 190, h: 120, runs: [], color: "yellow" })
                        else if (modelData.key === "frame") board.add({ kind: "frame", x: p.x, y: p.y, w: 420, h: 280, title: qsTr("Frame"), color: "gray" })
                        else if (modelData.key === "object") board.pickerOpen = !board.pickerOpen
                        else if (modelData.key === "relate") board.relateFrom = board.relateFrom === "" ? "pick" : ""
                        else board.tool = board.tool === modelData.key ? "move" : modelData.key
                    }
                }
            }
            Item { Layout.fillWidth: true }
            Text { text: Math.round(board.zoom * 100) + "%"; color: Theme.dim; font.family: Theme.mono; font.pixelSize: 11 }
        }

        ColumnLayout {
            visible: board.pickerOpen
            Layout.fillWidth: true
            TextField { id: pickerField; Layout.fillWidth: true; placeholderText: qsTr("Search an object for the board…") }
            Repeater {
                model: board.pickerOpen ? ws.searchObjects(pickerField.text, 8) : []
                delegate: ItemDelegate {
                    required property var modelData
                    Layout.fillWidth: true
                    text: modelData.title || qsTr("Untitled")
                    onClicked: {
                        const p = board.placeAt()
                        board.add({ kind: "object", x: p.x, y: p.y, w: 240, h: 96, object_id: modelData.id, view: "card" })
                        board.pickerOpen = false
                    }
                }
            }
        }

        Rectangle {
            id: stage
            Layout.fillWidth: true
            Layout.fillHeight: true
            color: Theme.panel
            border.color: Theme.line
            radius: Theme.radius
            clip: true

            // Pan with the mouse on empty space; Ctrl + wheel zooms.
            DragHandler {
                target: null
                enabled: board.tool === "move"
                acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad | PointerDevice.TouchScreen
                property real sx: 0
                property real sy: 0
                onActiveChanged: if (active) { sx = board.panX; sy = board.panY }
                onTranslationChanged: if (active) { board.panX = sx + translation.x; board.panY = sy + translation.y }
            }
            WheelHandler {
                acceptedModifiers: Qt.ControlModifier
                onWheel: (ev) => board.zoom = Math.max(0.3, Math.min(3, board.zoom * (ev.angleDelta.y > 0 ? 1.08 : 0.92)))
            }

            // Arrows behind the cards.
            Canvas {
                id: edgeLayer
                anchors.fill: parent
                property var src: board.els
                onSrcChanged: requestPaint()
                Connections { target: board; function onPanXChanged() { edgeLayer.requestPaint() } function onPanYChanged() { edgeLayer.requestPaint() } function onZoomChanged() { edgeLayer.requestPaint() } }
                onPaint: {
                    const ctx = getContext("2d")
                    ctx.reset()
                    ctx.setTransform(board.zoom, 0, 0, board.zoom, board.panX, board.panY)
                    ctx.strokeStyle = Theme.dim
                    ctx.fillStyle = Theme.dim
                    ctx.lineWidth = 2 / board.zoom
                    ctx.font = (12 / board.zoom).toFixed(1) + "px sans-serif"
                    for (let i = 0; i < board.els.length; ++i) {
                        const e = board.els[i]
                        if (e.kind !== "edge") continue
                        const a = board.byId(e.from), b = board.byId(e.to)
                        if (!a || !b) continue
                        const ax = a.x + (a.w || 0) / 2, ay = a.y + (a.h || 0) / 2
                        const cx = b.x + (b.w || 0) / 2, cy = b.y + (b.h || 0) / 2
                        const dx = ax - cx, dy = ay - cy
                        const t = Math.min(dx !== 0 ? ((b.w || 0) / 2 + 4) / Math.abs(dx) : 1e9, dy !== 0 ? ((b.h || 0) / 2 + 4) / Math.abs(dy) : 1e9, 1)
                        const bx = cx + dx * t, by = cy + dy * t
                        ctx.beginPath()
                        if (e.style === "dashed") ctx.setLineDash([6, 5])
                        ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
                        ctx.setLineDash([])
                        if (e.directed !== false) {
                            const ang = Math.atan2(by - ay, bx - ax), s = 9
                            ctx.beginPath()
                            ctx.moveTo(bx, by)
                            ctx.lineTo(bx - s * Math.cos(ang - 0.4), by - s * Math.sin(ang - 0.4))
                            ctx.lineTo(bx - s * Math.cos(ang + 0.4), by - s * Math.sin(ang + 0.4))
                            ctx.closePath(); ctx.fill()
                        }
                        if (e.label) ctx.fillText(e.label, (ax + bx) / 2 + 4, (ay + by) / 2 - 6)
                    }
                }
            }

            Repeater {
                model: board.els.filter(e => ["object", "note", "text", "frame"].indexOf(e.kind) >= 0)
                delegate: Rectangle {
                    id: node
                    required property var modelData
                    readonly property var live: modelData.kind === "object" ? ws.objectSummary(modelData.object_id) : null
                    x: board.panX + modelData.x * board.zoom
                    y: board.panY + modelData.y * board.zoom
                    width: (modelData.w || 200) * board.zoom
                    height: (modelData.h || 100) * board.zoom
                    z: (modelData.z || 0) + 1
                    radius: Theme.radiusSm
                    color: modelData.kind === "frame" ? "transparent"
                         : modelData.kind === "note" ? Qt.rgba(Qt.color(board.tone(modelData.color, Theme.dim)).r, Qt.color(board.tone(modelData.color, Theme.dim)).g, Qt.color(board.tone(modelData.color, Theme.dim)).b, 0.18)
                         : Theme.panel
                    border.color: board.relateFrom === modelData.id ? Theme.accent : board.tone(modelData.color, Theme.line)
                    border.width: board.relateFrom === modelData.id ? 2 : 1

                    DragHandler {
                        id: move
                        enabled: board.tool === "move" && board.relateFrom === ""
                        acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad | PointerDevice.TouchScreen
                        onActiveChanged: if (!active) board.patch(node.modelData.id, { x: board.round1((node.x - board.panX) / board.zoom), y: board.round1((node.y - board.panY) / board.zoom) })
                    }
                    TapHandler { onTapped: board.clickNode(node.modelData.id) }

                    ColumnLayout {
                        anchors.fill: parent
                        anchors.margins: 8
                        spacing: 4
                        RowLayout {
                            Layout.fillWidth: true
                            TypeBadge { visible: !!node.live; typeId: node.live ? node.live.typeId : ""; size: 16 }
                            Text {
                                visible: !node.live && node.modelData.kind !== "frame"
                                text: qsTr("NOTE")
                                color: Theme.label; font.family: Theme.mono; font.pixelSize: 10
                            }
                            // A frame's title sits on its top edge, above the cards it groups.
                            TextField {
                                visible: node.modelData.kind === "frame"
                                Layout.fillWidth: true
                                text: node.modelData.title || ""
                                placeholderText: qsTr("Frame title")
                                font.pixelSize: 12
                                color: Theme.dim
                                background: null
                                onEditingFinished: if (text !== (node.modelData.title || "")) board.patch(node.modelData.id, { title: text })
                            }
                            Item { Layout.fillWidth: true }
                            Text {
                                visible: !!node.live
                                text: "↗"; color: Theme.dim
                                TapHandler { onTapped: if (board.appWindow) board.appWindow.openObject(node.modelData.object_id) }
                            }
                            Text {
                                text: "×"; color: Theme.dim
                                TapHandler { onTapped: board.remove(node.modelData.id) }
                            }
                        }
                        Text {
                            visible: !!node.live
                            text: node.live ? (node.live.title || qsTr("Untitled")) : ""
                            color: Theme.text; font.family: Theme.body; font.pixelSize: 13; font.weight: Font.DemiBold
                            elide: Text.ElideRight; Layout.fillWidth: true
                        }
                        TextArea {
                            visible: !node.live && node.modelData.kind !== "frame"
                            font.pixelSize: 13
                            padding: 2
                            Layout.fillWidth: true
                            Layout.fillHeight: true
                            wrapMode: TextEdit.Wrap
                            color: Theme.text
                            background: null
                            placeholderText: qsTr("Write an idea…")
                            text: board.plain(node.modelData.runs)
                            onEditingFinished: if (text !== board.plain(node.modelData.runs)) board.patch(node.modelData.id, { runs: text === "" ? [] : [{ text: text }] })
                        }
                        Item { Layout.fillHeight: true; visible: node.modelData.kind === "frame" || !!node.live }
                    }
                }
            }

            // Ink above the cards; the pen always draws here, the mouse in Draw mode.
            Canvas {
                id: inkLayer
                anchors.fill: parent
                z: 100000
                property var src: board.els
                onSrcChanged: requestPaint()
                Connections { target: board; function onPanXChanged() { inkLayer.requestPaint() } function onPanYChanged() { inkLayer.requestPaint() } function onZoomChanged() { inkLayer.requestPaint() } function onLivePointsChanged() { inkLayer.requestPaint() } }
                function strokePts(ctx, pts, ox, oy, width) {
                    for (let i = 3; i + 2 < pts.length; i += 3) {
                        const p = (pts[i - 1] + pts[i + 2]) / 2
                        ctx.lineWidth = width * (0.45 + 0.65 * p)
                        ctx.beginPath()
                        ctx.moveTo(ox + pts[i - 3], oy + pts[i - 2])
                        ctx.lineTo(ox + pts[i], oy + pts[i + 1])
                        ctx.stroke()
                    }
                }
                onPaint: {
                    const ctx = getContext("2d")
                    ctx.reset()
                    ctx.setTransform(board.zoom, 0, 0, board.zoom, board.panX, board.panY)
                    ctx.lineCap = "round"
                    for (let i = 0; i < board.els.length; ++i) {
                        const e = board.els[i]
                        if (e.kind !== "ink" || !e.points) continue
                        ctx.strokeStyle = board.tone(e.color, Theme.text)
                        strokePts(ctx, e.points, e.x, e.y, e.width || 2.5)
                    }
                    if (board.livePoints.length > 0) {
                        ctx.strokeStyle = Theme.paletteColor("gray")
                        strokePts(ctx, board.livePoints, 0, 0, 2.5)
                    }
                }

                PointHandler {
                    id: inkHandler
                    acceptedDevices: board.tool === "draw" ? PointerDevice.AllDevices : PointerDevice.Stylus
                    acceptedPointerTypes: PointerDevice.Pen | PointerDevice.Finger | PointerDevice.GenericPointer
                    enabled: board.tool !== "erase"
                    property var pts: []
                    onActiveChanged: {
                        if (active) { pts = []; return }
                        board.livePoints = []
                        board.finishInk(pts)
                    }
                    onPointChanged: {
                        if (!active) return
                        const b = board.toBoard(point.position.x, point.position.y)
                        pts.push(b.x, b.y, point.pressure > 0 ? point.pressure : 0.5)
                        board.livePoints = pts.slice()
                    }
                }
                // The pen's eraser end, or Erase mode with the mouse, removes whole strokes.
                PointHandler {
                    acceptedDevices: board.tool === "erase" ? PointerDevice.AllDevices : PointerDevice.Stylus
                    acceptedPointerTypes: board.tool === "erase" ? PointerDevice.AllPointerTypes : PointerDevice.Eraser
                    onPointChanged: if (active) board.eraseAt(board.toBoard(point.position.x, point.position.y))
                }
            }

            Rectangle {
                visible: board.selectedEdge !== "" && !!board.byId(board.selectedEdge)
                anchors.bottom: parent.bottom
                anchors.horizontalCenter: parent.horizontalCenter
                anchors.bottomMargin: 12
                z: 100001
                width: 320; height: 40
                radius: Theme.radiusSm
                color: Theme.bg
                border.color: Theme.line
                RowLayout {
                    anchors.fill: parent
                    anchors.margins: 6
                    TextField {
                        id: edgeLabel
                        Layout.fillWidth: true
                        placeholderText: qsTr("Relation (e.g. “fuses into”)")
                        text: { const e = board.byId(board.selectedEdge); return e ? (e.label || "") : "" }
                        onEditingFinished: if (board.selectedEdge) board.patch(board.selectedEdge, { label: text })
                    }
                    Button { small: true; danger: true; text: "×"; onClicked: { board.remove(board.selectedEdge); board.selectedEdge = "" } }
                    Button { small: true; text: qsTr("Done"); onClicked: board.selectedEdge = "" }
                }
            }

            Text {
                visible: board.els.length === 0
                anchors.centerIn: parent
                text: qsTr("Empty board · Add notes or objects, relate them or draw with a pen")
                color: Theme.faint; font.family: Theme.body; font.pixelSize: 12
            }
        }
    }
}

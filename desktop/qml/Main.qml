import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtCore
import "."

ApplicationWindow {
    id: app
    width: 1440
    height: 900
    minimumWidth: 720
    minimumHeight: 520
    visible: true
    color: Theme.page
    title: "YAOP"

    readonly property string rawInitialPage: (typeof initialPage !== "undefined" && initialPage) ? String(initialPage) : ""
    property string page: rawInitialPage.length > 0 ? rawInitialPage.split(":")[0]
                          : Theme.modern ? "calendar" : "home"
    property bool paletteOpen: false
    property bool captureOpen: false
    property string editorObjectId: (typeof initialObjectId !== "undefined" && initialObjectId) ? initialObjectId : ""
    property string pendingScrollBlockId: ""
    property string libraryType: (rawInitialPage.startsWith("library:") && rawInitialPage.length > 8)
                                 ? rawInitialPage.substring(8) : "all"
    property bool sidebarOpen: !Theme.compact && !rawInitialPage.endsWith(":rail")
    property bool focusMode: false

    // Tabs (slate top bar), like a browser: each tab is a place ("p:<page>" | "o:<objectId>") with
    // its own back / forward. Ctrl+click on anything that opens a place opens it in a new tab.
    readonly property string location: editorObjectId.length > 0 ? "o:" + editorObjectId : "p:" + page
    property string lastLocation: location
    property var backStack: []
    property var forwardStack: []
    property bool travelling: false
    property var tabs: [{ key: 0, loc: location, back: [], fwd: [], pane: "" }]
    property int tabIndex: 0
    property int tabSeq: 1   // stable keys, so the strip animates only the tab that came or went
    onLocationChanged: {
        // "p:editor" only exists between clearing the object and setting the next page
        if (location === "p:editor") return
        if (!travelling && lastLocation !== location) {
            backStack = backStack.concat([lastLocation]).slice(-50)
            forwardStack = []
        }
        lastLocation = location
        storeTab()
        Qt.callLater(focusPage)
    }
    function storeTab() {
        if (!tabs || !tabs[tabIndex]) return   // during start-up, before `tabs` exists
        const t = tabs.slice()
        t[tabIndex] = { key: tabs[tabIndex].key, loc: location, back: backStack, fwd: forwardStack, pane: paneObjectId }
        tabs = t
    }
    function goTo(loc) {
        travelling = true
        if (loc.startsWith("o:")) showObject(loc.substring(2))
        else { editorObjectId = ""; page = loc.substring(2) }
        travelling = false
        storeTab()
    }
    function goBack() {
        if (backStack.length === 0) return
        const loc = backStack[backStack.length - 1]
        backStack = backStack.slice(0, -1)
        forwardStack = forwardStack.concat([location])
        goTo(loc)
    }
    function goForward() {
        if (forwardStack.length === 0) return
        const loc = forwardStack[forwardStack.length - 1]
        forwardStack = forwardStack.slice(0, -1)
        backStack = backStack.concat([location])
        goTo(loc)
    }
    // Switching tabs swaps the side pane at once: sliding it would re-lay the page out on every
    // frame of the switch.
    property bool switchingTab: false
    function loadTab(i) {
        switchingTab = true
        Qt.callLater(() => { switchingTab = false })
        tabIndex = i
        paneObjectId = tabs[i].pane || ""
        backStack = tabs[i].back
        forwardStack = tabs[i].fwd
        goTo(tabs[i].loc)
    }
    function switchTab(i) {
        if (i < 0 || i >= tabs.length || i === tabIndex) return
        storeTab()
        loadTab(i)
    }
    function newTab(loc) {
        storeTab()
        tabs = tabs.concat([{ key: tabSeq++, loc: loc, back: [], fwd: [], pane: "" }])
        loadTab(tabs.length - 1)
    }
    function closeTab(i) {
        if (tabs.length <= 1 || i < 0 || i >= tabs.length) return
        if (i !== tabIndex) storeTab()
        const t = tabs.slice()
        t.splice(i, 1)
        const next = i < tabIndex ? tabIndex - 1 : i === tabIndex ? Math.min(i, t.length - 1) : tabIndex
        tabs = t
        loadTab(next)
    }
    // Ctrl held during the click that asked for a place: new tab (modern shell, where tabs show).
    function wantsNewTab() { return Theme.modern && ws && (ws.keyModifiers() & Qt.ControlModifier) }
    function wantsPane() { return Theme.modern && ws && (ws.keyModifiers() & Qt.ShiftModifier) }

    // Side pane: one object beside the page, keeping the page in view. Shift+click opens
    // there; links inside the pane open in the page. Each tab keeps its own pane.
    property string paneObjectId: ""
    readonly property bool paneOpen: Theme.modern && paneObjectId.length > 0
    function openInPane(id) {
        if (id === editorObjectId) { showToast(qsTr("Already open in the page")); return }
        paneObjectId = id
        storeTab()
    }
    function closePane() { paneObjectId = ""; storeTab() }
    function paneToPage() {
        const id = paneObjectId
        paneObjectId = ""
        showObject(id)
    }
    onEditorObjectIdChanged: if (editorObjectId.length > 0 && editorObjectId === paneObjectId) closePane()
    // Views that share one editor session per object ask before closing it.
    function objectShownElsewhere(id, who) {
        // a hidden editor or pane may still hold the object it showed last (EditorPage.release)
        if (who !== editorPage && (editorObjectId === id || (!!editorPage.session && editorPage.session.objectId === id))) return true
        if (who !== sidePane.editor && (paneObjectId === id || (!!sidePane.editor.session && sidePane.editor.session.objectId === id))) return true
        const cal = calendarLoader.item
        return !!cal && who !== cal && !!cal.session && cal.session.objectId === id
    }
    function navigate(target) {
        if (wantsNewTab()) { newTab("p:" + target); return }
        editorObjectId = ""
        page = target
    }
    // Today = the calendar's Day view of today, with the caret in its note.
    function openToday() {
        editorObjectId = ""
        page = "calendar"
        if (calendarLoader.item) calendarLoader.item.openDay(calendarLoader.item.today())
        Qt.callLater(focusPage)
    }

    // The calendar's Day view of another day (yyyy-MM-dd); nothing is created there until asked.
    function openCalendarDay(iso) {
        editorObjectId = ""
        page = "calendar"
        const d = new Date(Number(iso.substr(0, 4)), Number(iso.substr(5, 2)) - 1, Number(iso.substr(8, 2)))
        Qt.callLater(() => { if (calendarLoader.item) calendarLoader.item.openDay(d) })
    }

    // The Types page showing one type, where its properties and select options are edited.
    function openTypeSettings(typeId) {
        editorObjectId = ""
        page = "types"
        Qt.callLater(() => {
            if (!typesLoader.item) return
            typesLoader.item.creating = false
            if (typeId) typesLoader.item.selectedTypeId = typeId
        })
    }

    // Where a place is, for the tabs.
    function placeIcon(loc) {
        if (loc.startsWith("o:")) {
            const o = ws ? ws.objectSummary(loc.substring(2)) : null
            return Theme.typeIcon(o && o.typeId ? o.typeId : "")
        }
        switch (loc.substring(2)) {
        case "calendar": return "calendar"
        case "inbox": return "inbox"
        case "tasks": return "circle-check"
        case "habits": return "circle-check"
        case "library": return libraryType === "trash" ? "trash" : libraryType !== "all" ? Theme.typeIcon(libraryType) : "layout-grid"
        case "sets": return "filter"
        case "graph": return "graph"
        case "types": return "shape"
        case "tags": return "tag"
        case "whiteboard": return "layout-board-split"
        case "journal": return "calendar"
        default: return "home"
        }
    }
    function placeTitle(loc) {
        if (loc.startsWith("o:")) {
            const o = ws ? ws.objectSummary(loc.substring(2)) : null
            return o && o.title ? o.title : qsTr("Untitled")
        }
        switch (loc.substring(2)) {
        case "calendar": return calendarLoader.item ? calendarLoader.item.placeTitle : qsTr("Today")
        case "inbox": return qsTr("To review")
        case "tasks": return qsTr("Tasks")
        case "habits": return qsTr("Habits")
        case "library":   // the tab names what the library shows, like its header
            if (libraryType === "trash") return qsTr("Trash")
            if (libraryType !== "all") {
                const t = ws ? ws.typeInfo(libraryType) : null
                return t && t.name ? t.name : Theme.typeName(libraryType)
            }
            return qsTr("All types")
        case "sets": return qsTr("Sets")
        case "graph": return qsTr("Graph")
        case "types": return qsTr("Types")
        case "tags": return qsTr("Tags")
        case "whiteboard": return qsTr("Whiteboards")
        case "journal": return qsTr("Daily")
        default: return qsTr("Home")
        }
    }
    readonly property var tabViews: {
        ws ? ws.listRevision : 0
        return tabs.map(t => ({ key: t.key, icon: placeIcon(t.loc), title: placeTitle(t.loc) }))
    }

    // journal/quick object open flow
    function showObject(objectId) {
        pendingScrollBlockId = ""
        editorObjectId = objectId
        page = "editor"
    }
    function openObject(objectId) {
        // a saved query opens in the Queries page, with its results, not as a text page
        const sum = ws ? ws.objectSummary(objectId) : null
        if (sum && sum.typeId === "set") {
            navigate("sets")
            Qt.callLater(() => { const p = setsPage(); if (p) p.currentSetId = objectId })
            return
        }
        if (wantsNewTab()) newTab("o:" + objectId)
        else if (wantsPane()) openInPane(objectId)
        else showObject(objectId)
    }

    function openObjectAtBlock(objectId, blockId) {
        if (wantsPane()) { openInPane(objectId); return }
        if (wantsNewTab()) newTab("o:" + objectId)
        pendingScrollBlockId = blockId !== undefined && blockId ? blockId : ""
        if (editorObjectId === objectId && page === "editor" && pendingScrollBlockId.length > 0) {
            editorPage.scrollToPendingBlock()
            return
        }
        editorObjectId = objectId
        page = "editor"
    }

    function closeEditor() {
        editorPage.release()
        if (ws.hasEditorFor(editorObjectId))
            ws.closeObject(editorObjectId)
        editorObjectId = ""
        pendingScrollBlockId = ""
        page = "library"
    }

    // Quick capture with a type already chosen (e.g. "+ NEW BOOK" in the library).
    function openCaptureFor(typeId) {
        capture.selectedTypeId = typeId
        captureOpen = true
    }

    // Everything that shares a property value (OptionView): topics, categories, tags.
    function openOption(typeId, propKey, value) {
        if (value === undefined || value === null || String(value).length === 0) return
        optionView.show(typeId || "", propKey, String(value))
    }
    function setsPage() { return setsLoader.item }

    function showToast(text) {
        toast.show(text)
    }

    Binding { target: Theme; property: "winW"; value: app.width }

    FontLoader { source: "../assets/fonts/InterTight-Variable.ttf" }
    FontLoader { source: "../assets/fonts/IBMPlexMono-Regular.ttf" }
    FontLoader { source: "../assets/fonts/IBMPlexMono-Medium.ttf" }
    FontLoader { source: "../assets/fonts/IBMPlexMono-SemiBold.ttf" }
    FontLoader { source: "../assets/fonts/Doto-Variable.ttf" }
    FontLoader { source: "../assets/fonts/Inter-Regular.otf" }
    FontLoader { source: "../assets/fonts/Inter-Medium.otf" }
    FontLoader { source: "../assets/fonts/Inter-SemiBold.otf" }
    FontLoader { source: "../assets/fonts/Inter-Bold.otf" }

    // Global shortcuts come from the one keymap table (src/keymap.cpp, docs/keyboard.md).
    // Editor keys that clash (Ctrl+D) win there through Keys.onShortcutOverride.
    Instantiator {
        model: keymap.bindings("global")
        delegate: Shortcut {
            required property var modelData
            sequences: modelData.keys
            context: modelData.appWide ? Qt.ApplicationShortcut : Qt.WindowShortcut
            enabled: !modelData.slateOnly || Theme.modern
            onActivated: app.runAction(modelData.id)
        }
    }

    // There is always a focused thing (docs/keyboard.md §3): on start, when the window comes back
    // (Alt+Tab) and after a page change hid the focused item, focus goes to the page's default.
    function ensureFocus() {
        const it = app.activeFocusItem
        if (it && it.parent && it !== app.contentItem && it.visible) return   // no parent = window root
        const host = pages.children[pages.currentIndex]
        const item = host && host.item !== undefined ? host.item : host
        if (!item) return
        if (typeof item.focusDefault === "function") item.focusDefault()
        else item.forceActiveFocus()
    }
    // Coming back to the window (Alt+Tab from the browser) puts you where you were: the same field,
    // block, caret and selection. Qt usually restores the focused item by itself, but not always
    // (Wayland, a block redrawn while away, focus taken by the page): then it is done here, by
    // block id when the block's item was rebuilt.
    property var resumeItem: null    // the last focused item while the window was active
    property var resumeState: null   // saved when the window lost the focus
    function saveResume() {
        const it = resumeItem
        if (!it || !it.visible) { resumeState = null; return }
        const st = { item: it, location: location }
        if (it.cursorPosition !== undefined) {
            st.caret = it.cursorPosition
            st.selStart = it.selectionStart
            st.selEnd = it.selectionEnd
        }
        for (let p = it.parent; p; p = p.parent) {
            if (!st.blockId && typeof p.blockId === "string" && p.blockId.length > 0) st.blockId = p.blockId
            if (p.objectName === "blocks" && p.session) { st.session = p.session; break }
        }
        resumeState = st
    }
    property int resumePresses: 0
    function resumeFocus() {
        if (keyInput.pressCount() !== resumePresses) return   // you came back with a click: it decides
        const st = resumeState
        if (!st || st.location !== location) { ensureFocus(); return }
        const it = st.item   // null once destroyed
        if (it && it.visible) {
            if (app.activeFocusItem !== it) it.forceActiveFocus(Qt.ActiveWindowFocusReason)
            if (st.caret !== undefined && it.cursorPosition !== undefined) {
                if (st.selEnd > st.selStart) {
                    if (it.selectionStart !== st.selStart || it.selectionEnd !== st.selEnd) {
                        const backwards = st.caret === st.selStart
                        it.select(backwards ? st.selEnd : st.selStart, backwards ? st.selStart : st.selEnd)
                    }
                } else if (it.cursorPosition !== st.caret) {
                    it.cursorPosition = Math.min(st.caret, it.length !== undefined ? it.length : st.caret)
                }
            }
            return
        }
        if (st.blockId && st.session) { st.session.forceFocus(st.blockId, st.caret !== undefined ? st.caret : 0); return }
        ensureFocus()
    }
    onActiveChanged: {
        if (!active) { saveResume(); return }
        resumePresses = keyInput.pressCount()
        Qt.callLater(resumeFocus)
        resumeAgain.restart()   // some compositors hand the keyboard over a moment later
    }
    Timer { id: resumeAgain; interval: 150; onTriggered: if (app.active) app.resumeFocus() }
    // Opening a place (Enter, Ctrl+K, Ctrl+D, back, a tab) puts the caret in it: the page's default,
    // else the item you were on the last time, else (keyboard) the page's first item.
    function currentPageItem() {
        const host = pages.children[pages.currentIndex]
        return host && host.item !== undefined ? host.item : host
    }
    function focusPage() {
        const item = currentPageItem()
        if (!item) { ensureFocus(); return }
        if (typeof item.focusDefault === "function") { item.focusDefault(); return }
        const mem = navMemory["page|" + location]
        if (mem && mem.visible && within(mem, item)) { focusStop(mem); return }
        if (keyInput.keyboardMode && focusStop(keyNav.first(item))) return
        if (!within(app.activeFocusItem, item)) item.forceActiveFocus()
    }

    // ---- Moving with the keyboard (docs/keyboard.md §3, §5). The window has areas — sidebar,
    // tabs, page, side pane — and arrows move between the clickable things of one area
    // (src/keynav.cpp). F6 / Shift+F6 cycle the areas; ← → at an edge step into the next one.
    property var navMemory: ({})   // area (page: per place) -> last item you were on
    function within(it, root) {
        for (let p = it; p; p = p.parent) if (p === root) return true
        return false
    }
    function navRegions() {
        const out = []
        const side = Theme.modern ? shellSidebar : sidebar
        if (Theme.modern ? sidebarSlot.shown : side.visible) out.push({ name: "sidebar", item: side })
        if (Theme.modern && shellTopBar.visible) out.push({ name: "tabs", item: shellTopBar })
        out.push({ name: "page", item: pages })
        if (paneOpen) out.push({ name: "pane", item: sidePane })
        return out
    }
    function navKeyOf(name) { return name === "page" ? "page|" + location : name }
    function regionNameOf(it) {
        const rs = navRegions()
        for (let i = 0; i < rs.length; ++i) if (within(it, rs[i].item)) return rs[i].name
        return ""
    }
    function focusStop(it) {
        if (!it) return false
        it.forceActiveFocus(Qt.TabFocusReason)
        keyNav.reveal(it)
        return true
    }
    function enterRegion(r) {
        if (r.name === "page") { focusPage(); return }
        const mem = navMemory[navKeyOf(r.name)]
        if (mem && mem.visible && within(mem, r.item)) focusStop(mem)
        else if (!focusStop(keyNav.first(r.item))) r.item.forceActiveFocus()
    }
    function cycleRegion(step) {
        const rs = navRegions()
        const at = rs.findIndex(r => r.name === regionNameOf(app.activeFocusItem))
        const i = at < 0 ? rs.findIndex(r => r.name === "page") : (at + step + rs.length) % rs.length
        enterRegion(rs[i])
    }
    function focusRegion(name) {
        const r = navRegions().find(x => x.name === name)
        if (r) enterRegion(r)
    }
    onActiveFocusItemChanged: {
        const it = activeFocusItem
        if (active && it && it !== contentItem && it.parent) resumeItem = it
        if (!keyNav.isStop(it)) return
        const name = regionNameOf(it)
        if (name) navMemory[navKeyOf(name)] = it
    }
    // Keys a focused item did not take bubble up to its area (Keys.onPressed below).
    function navKey(event, name) {
        if (event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier | Qt.ShiftModifier)) {
            // Ctrl+Enter / Shift+Enter: the click handler reads the modifiers (new tab, side pane)
            if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter)
                    && !(event.modifiers & (Qt.AltModifier | Qt.MetaModifier))
                    && keyNav.activate(app.activeFocusItem))
                event.accepted = true
            return
        }
        const it = app.activeFocusItem
        const onStop = keyNav.isStop(it)
        if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) && onStop) {
            if (keyNav.activate(it)) event.accepted = true
            return
        }
        const r = navRegions().find(x => x.name === name)
        if (!r) return
        if (onStop && (event.key === Qt.Key_Home || event.key === Qt.Key_End)) {
            event.accepted = focusStop(event.key === Qt.Key_Home ? keyNav.first(r.item) : keyNav.last(r.item))
            return
        }
        const dir = event.key === Qt.Key_Left ? 0 : event.key === Qt.Key_Right ? 1
                  : event.key === Qt.Key_Up ? 2 : event.key === Qt.Key_Down ? 3 : -1
        if (dir < 0) return
        // never take arrows from text or from the block editor; a one-line field gives ↓ to its list
        const typing = it && it.cursorPosition !== undefined
        for (let p = it; p; p = p.parent) if (p.objectName === "blocks") return
        if (typing && !(dir === 3 && it.lineCount === undefined)) return
        event.accepted = true
        const next = onStop || typing ? keyNav.neighbor(r.item, it, dir) : keyNav.first(r.item)
        if (next) { focusStop(next); return }
        if (onStop && keyNav.scrollToward(it, dir)) {   // lazy list rows appear after scrolling
            Qt.callLater(() => focusStop(keyNav.neighbor(r.item, it, dir)))
            return
        }
        // at an edge: ← → step into the area beside, ↑ from the page goes to the tabs, ↓ back
        const rs = navRegions()
        const row = rs.filter(x => x.name !== "tabs")
        const at = row.findIndex(x => x.name === name)
        if (dir <= 1 && at >= 0 && row[at + (dir === 1 ? 1 : -1)]) enterRegion(row[at + (dir === 1 ? 1 : -1)])
        else if (dir === 2 && name === "page") focusRegion("tabs")
        else if (dir === 3 && name === "tabs") focusRegion("page")
    }

    function showPage(p) { editorObjectId = ""; page = p }
    function runAction(id) {
        if (id.startsWith("tab.") && Number(id.substring(4)) > 0) {
            const n = Number(id.substring(4))
            switchTab(n === 9 ? tabs.length - 1 : n - 1)   // 9 = last, like browsers
            return
        }
        if (id.startsWith("page.")) { showPage(id.substring(5)); return }
        switch (id) {
        case "palette":
            captureOpen = false
            palette.paneMode = false
            paletteOpen = !paletteOpen
            break
        case "capture":
            paletteOpen = false
            captureOpen = true
            break
        case "today": openToday(); break
        case "shortcuts": shortcutSheet.visible ? shortcutSheet.close() : shortcutSheet.open(); break
        case "region.next": cycleRegion(1); break
        case "region.prev": cycleRegion(-1); break
        case "region.sidebar":
            if (!sidebarOpen) sidebarOpen = true
            Qt.callLater(() => focusRegion("sidebar"))
            break
        case "back": goBack(); break
        case "forward": goForward(); break
        case "tab.new": newTab("p:calendar"); openToday(); break
        case "tab.close": closeTab(tabIndex); break
        case "tab.next": switchTab((tabIndex + 1) % tabs.length); break
        case "tab.prev": switchTab((tabIndex + tabs.length - 1) % tabs.length); break
        case "sidebar": sidebarOpen = !sidebarOpen; break
        case "editor.focusMode": focusMode = !focusMode; break
        case "settings": settingsSheet.open(); break
        case "lock": appLock.lockNow(); break
        case "privacy": Privacy.toggle(); break
        default: console.warn("keymap: no action for", id)
        }
    }

    onPaletteOpenChanged: {
        if (paletteOpen) palette.open()
        else palette.close()
    }
    onCaptureOpenChanged: {
        if (captureOpen) capture.open()
        else capture.close()
    }

    function pageIndex(p) {
        switch (p) {
        case "home": return 0
        case "journal": return 1
        case "library": return 2
        case "whiteboard": return 3
        case "tasks": return 4
        case "sets": return 5
        case "habits": return 6
        case "inbox": return 7
        case "calendar": return 9
        case "graph": return 10
        case "types": return 11
        case "tags": return 12
        default: return 8
        }
    }

    AppBackground { anchors.fill: parent; z: -10 }

    ColumnLayout {
        anchors.fill: parent
        spacing: 0

        TitleBar {
            visible: !Theme.modern
            Layout.fillWidth: true
            Layout.preferredHeight: Theme.topbarH
            onSearchRequested: app.paletteOpen = true
            onCaptureRequested: app.captureOpen = true
            onSyncRequested: ws.syncNow()
            onSettingsRequested: settingsSheet.open()
        }

    RowLayout {
        Layout.fillWidth: true
        Layout.fillHeight: true
        spacing: 0

        // Collapsed 64px Icon Rail in noir when sidebar is collapsed (Book.dc.html / WebLinks.dc.html)
        Rectangle {
            id: iconRail
            visible: Theme.noir && !app.sidebarOpen && !app.focusMode
            Layout.preferredWidth: visible ? 64 : 0
            Layout.fillHeight: true
            color: Theme.bg2

            Rectangle { anchors.top: parent.top; anchors.bottom: parent.bottom; anchors.right: parent.right; width: 1; color: Theme.line }

            ColumnLayout {
                anchors.fill: parent
                anchors.topMargin: 16; anchors.bottomMargin: 14
                spacing: 4

                // Square yaop mark (click expands sidebar)
                Item {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.preferredWidth: 44; Layout.preferredHeight: 40
                    Layout.bottomMargin: 10
                    Rectangle {
                        anchors.centerIn: parent; width: 20; height: 20
                        color: "transparent"; border.width: 1.6; border.color: Theme.text
                        Rectangle { anchors.centerIn: parent; width: 8; height: 8; color: Theme.accent }
                    }
                    HoverHandler { id: railLogoH; cursorShape: Qt.PointingHandCursor }
                    TapHandler { onTapped: app.sidebarOpen = true }
                    ToolTip.visible: railLogoH.hovered; ToolTip.text: qsTr("Expand sidebar (Ctrl+B)"); ToolTip.delay: 300
                }

                // Same places as the open sidebar; scrolls when the window is short, so New and
                // Settings stay on screen.
                Flickable {
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    contentHeight: railCol.implicitHeight
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds
                    ColumnLayout {
                        id: railCol
                        width: parent.width
                        spacing: 4
                        Repeater {
                            model: [
                                { key: "calendar", icon: "journal", label: qsTr("Today") },
                                { key: "search", icon: "search", label: qsTr("Search (Ctrl+K)") },
                                { key: "library", icon: "layout-grid", label: qsTr("Objects") },
                                { key: "inbox", icon: "inbox", label: qsTr("To review") },
                                { key: "types", icon: "shape", label: qsTr("Types") },
                                { key: "tags", icon: "tag", label: qsTr("Tags") },
                                { key: "sets", icon: "filter", label: qsTr("Sets") },
                                { key: "graph", icon: "graph", label: qsTr("Graph") },
                                { key: "tasks", icon: "task", label: qsTr("Tasks") },
                                { key: "habits", icon: "habit", label: qsTr("Habits") },
                                { key: "whiteboard", icon: "whiteboard", label: qsTr("Whiteboards") },
                                { key: "trash", icon: "trash", label: qsTr("Trash") }
                            ]
                            delegate: Rectangle {
                                required property var modelData
                                readonly property bool on: app.editorObjectId.length === 0 && (
                                    modelData.key === "library" ? app.page === "library" && app.libraryType === "all"
                                  : modelData.key === "trash" ? app.page === "library" && app.libraryType === "trash"
                                  : app.page === modelData.key)
                                Layout.alignment: Qt.AlignHCenter
                                Layout.preferredWidth: 44; Layout.preferredHeight: 40
                                color: on ? Theme.accent : railBtnH.hovered ? Theme.panel2 : "transparent"
                                Behavior on color { ColorAnimation { duration: Theme.fast } }
                                TintedIcon {
                                    anchors.centerIn: parent
                                    name: modelData.icon; size: 18
                                    color: on ? Theme.accentInk : railBtnH.hovered ? Theme.text : Theme.label
                                }
                                HoverHandler { id: railBtnH; cursorShape: Qt.PointingHandCursor }
                                TapHandler {
                                    onTapped: {
                                        if (modelData.key === "search") { app.paletteOpen = true; return }
                                        if (modelData.key === "library" || modelData.key === "trash") {
                                            app.libraryType = modelData.key === "trash" ? "trash" : "all"
                                            app.editorObjectId = ""
                                            app.page = "library"
                                            return
                                        }
                                        app.navigate(modelData.key)
                                    }
                                }
                                ToolTip.visible: railBtnH.hovered; ToolTip.text: modelData.label; ToolTip.delay: 300
                            }
                        }
                    }
                }

                IconButton {
                    Layout.alignment: Qt.AlignHCenter
                    implicitWidth: 40; implicitHeight: 40
                    icon: "plus"
                    onClicked: app.captureOpen = true
                    ToolTip.visible: hovered; ToolTip.text: qsTr("New (Ctrl+N)"); ToolTip.delay: 300
                }
                IconButton {
                    Layout.alignment: Qt.AlignHCenter
                    implicitWidth: 40; implicitHeight: 40
                    icon: "settings"
                    onClicked: settingsSheet.open()
                    ToolTip.visible: hovered; ToolTip.text: qsTr("Settings"); ToolTip.delay: 300
                }
            }
        }

        // Ctrl+B: the page takes its new width at once (one layout pass) and the sidebar slides
        // over it (200 ms, a transform only).
        Item {
            id: sidebarSlot
            readonly property bool shown: Theme.modern && app.sidebarOpen && !app.focusMode
            z: 3
            visible: Theme.modern && (shown || sidebarShift.x > -Theme.sidebarW + 0.5)
            Layout.preferredWidth: shown ? Theme.sidebarW : 0
            Layout.fillHeight: true

            ShellSidebar {
                id: shellSidebar
                objectName: "navSidebar"
                Keys.onPressed: (event) => app.navKey(event, "sidebar")
                transform: Translate {
                    id: sidebarShift
                    x: sidebarSlot.shown ? 0 : -Theme.sidebarW
                    Behavior on x {
                        NumberAnimation { duration: Theme.normal; easing.type: Easing.Bezier; easing.bezierCurve: Theme.easeStandard }
                    }
                }
                width: Theme.sidebarW
                height: parent.height
                currentPage: app.editorObjectId.length > 0 ? "editor" : app.page
                libraryType: app.libraryType
                onNavigate: (target) => app.navigate(target)
                onTypeSelected: (typeId) => {
                    if (typeId === "tag") {
                        app.navigate("tags")
                        return
                    }
                    app.libraryType = typeId
                    app.editorObjectId = ""
                    app.page = "library"
                }
                onNewTypeRequested: {
                    app.editorObjectId = ""
                    app.page = "types"
                    Qt.callLater(() => { if (typesLoader.item) typesLoader.item.creating = true })
                }
                onNewRequested: app.captureOpen = true
                onSearchRequested: app.paletteOpen = true
                onSettingsRequested: settingsSheet.open()
                onShortcutsRequested: shortcutSheet.open()
                onHideRequested: app.sidebarOpen = false
                onOpenObjectRequested: (id) => app.openObject(id)
            }
        }

        Sidebar {
            id: sidebar
            objectName: "navSidebar"
            Keys.onPressed: (event) => app.navKey(event, "sidebar")
            visible: !Theme.modern
            Layout.preferredWidth: Theme.sidebarW
            Layout.fillHeight: true
            currentPage: app.editorObjectId.length > 0 ? "editor" : app.page
            onNavigate: (target) => app.navigate(target)
            onTypeSelected: (typeId) => {
                app.libraryType = typeId
                app.editorObjectId = ""
                app.page = "library"
            }
            onNewTypeRequested: {
                app.editorObjectId = ""
                app.page = "types"
            }
            onSearchRequested: app.paletteOpen = true
            onSettingsRequested: settingsSheet.open()
            onOpenObjectRequested: (id) => app.openObject(id)
        }

        ColumnLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            spacing: 0

            ShellTopBar {
                id: shellTopBar
                Keys.onPressed: (event) => app.navKey(event, "tabs")
                visible: Theme.modern
                Layout.fillWidth: true
                Layout.preferredHeight: Theme.paneBarH
                sidebarHidden: !app.sidebarOpen
                canBack: app.backStack.length > 0
                canForward: app.forwardStack.length > 0
                paneOpen: app.paneOpen
                tabs: app.tabViews
                currentTab: app.tabIndex
                onTabClicked: (i) => app.switchTab(i)
                onTabCloseRequested: (i) => app.closeTab(i)
                onNewTabRequested: { app.newTab("p:calendar"); app.openToday() }
                onBackRequested: app.goBack()
                onForwardRequested: app.goForward()
                onShowSidebarRequested: app.sidebarOpen = true
                onSplitPaneRequested: {
                    if (app.paneOpen) {
                        app.closePane()
                    } else {
                        app.captureOpen = false
                        palette.paneMode = true
                        app.paletteOpen = true
                    }
                }
            }

            TopBar {
                visible: !Theme.modern
                Layout.fillWidth: true
                Layout.preferredHeight: Theme.paneBarH
                page: app.editorObjectId.length > 0 ? "editor" : app.page
                onSearchRequested: app.paletteOpen = true
                onNewRequested: app.captureOpen = true
                onSyncRequested: ws.syncNow()
                onSettingsRequested: settingsSheet.open()
            }

            Item {
                Layout.fillWidth: true
                Layout.fillHeight: true
                Layout.rightMargin: Theme.slate ? 10 : 0
                Layout.bottomMargin: Theme.slate ? 10 : 0
                Layout.leftMargin: Theme.slate && !app.sidebarOpen ? 10 : 0
                clip: true

                // The page, and beside it the side pane when one is open. shownW eases from 0 to
                // the pane's width (plus the gap) so the page gives way smoothly.
                Item {
                    id: pageArea
                    anchors.left: parent.left
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    // the final width at once; the pane slides over the freed space
                    width: parent.width - sidePane.targetW
                }
                SidePane {
                    id: sidePane
                    Keys.onPressed: (event) => app.navKey(event, "pane")
                    z: 2
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    hostWidth: parent.width
                    objectId: app.paneOpen ? app.paneObjectId : ""
                    snap: app.switchingTab
                    appWindow: app
                    onCloseRequested: app.closePane()
                    onExpandRequested: app.paneToPage()
                }

                // Slate: the page is a rounded panel sitting on the canvas.
                Rectangle {
                    visible: Theme.slate
                    anchors.fill: pageArea
                    radius: Theme.radiusLg
                    color: Theme.eleven ? Theme.card : Theme.panel
                    border.width: 1
                    border.color: Theme.line
                }

                GridBackdrop { anchors.fill: pageArea }

                StackLayout {
                    id: pages
                    objectName: "navPages"
                    Keys.onPressed: (event) => app.navKey(event, "page")
                    anchors.fill: pageArea
                    // Changing page or tab is instant, like a browser: the page is not faded or moved.
                    // A fade over the whole page made every frame of it two times slower, on top of
                    // building the page.
                    currentIndex: app.pageIndex(app.editorObjectId.length > 0 ? "editor" : app.page)

                    HomePage {
                        appWindow: app
                        onPageRequested: (p) => app.navigate(p)
                        onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        onTypeSelected: (typeId) => {
                            app.libraryType = typeId
                            app.editorObjectId = ""
                            app.page = "library"
                        }
                    }
                    Loader {
                        id: journalLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 1
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: JournalPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: libraryLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 2
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: LibraryPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: whiteboardLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 3
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: WhiteboardPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: tasksLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 4
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: TasksPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: setsLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 5
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: SetsPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: habitsLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 6
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: HabitsPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: inboxLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 7
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: InboxPage {
                            appWindow: app
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    EditorPage {
                        id: editorPage
                        objectName: "editorPage"
                        appWindow: app
                        objectId: app.editorObjectId
                        narrowRail: Theme.narrow || app.paneOpen
                        pendingBlockId: app.pendingScrollBlockId
                        onScrollHandled: app.pendingScrollBlockId = ""
                        onCloseRequested: app.closeEditor()
                    }
                    Loader {
                        id: calendarLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 9
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: CalendarPage {
                            appWindow: app
                            shown: pages.currentIndex === 9
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: graphLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 10
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: GraphPage {
                            appWindow: app
                            shown: pages.currentIndex === 10
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                    Loader {
                        id: typesLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 11
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: TypesPage {
                            appWindow: app
                            shown: pages.currentIndex === 11
                            onOpenTypeObjectsRequested: (typeId) => {
                                app.libraryType = typeId
                                app.editorObjectId = ""
                                app.page = "library"
                            }
                        }
                    }
                    Loader {
                        id: tagsLoader
                        property bool everActive: false
                        active: everActive || pages.currentIndex === 12
                        onActiveChanged: if (active) everActive = true
                        sourceComponent: TagsPage {
                            appWindow: app
                            shown: pages.currentIndex === 12
                            onOpenObjectRequested: (objectId) => app.openObject(objectId)
                        }
                    }
                }
            }
        }
    }

    } // window column

    CommandPalette {
        id: palette
        appWindow: app
        onOpenObjectRequested: (objectId) => app.openObject(objectId)
        onOpenInPaneRequested: (objectId) => app.openInPane(objectId)
        onRequestClose: {
            palette.paneMode = false
            app.paletteOpen = false
        }
        // Esc / click outside close the popup itself; keep the flag in step.
        onClosed: if (app.paletteOpen) { palette.paneMode = false; app.paletteOpen = false }
    }

    QuickCapture {
        id: capture
        appWindow: app
        onRequestClose: app.captureOpen = false
        onClosed: if (app.captureOpen) app.captureOpen = false
    }

    SettingsSheet {
        id: settingsSheet
    }

    LoginApprovalDialog { appWindow: app }

    OptionView { id: optionView; appWindow: app }

    Toast { id: toast }

    ShortcutSheet { id: shortcutSheet }

    // First start: say once where the keys are (Ctrl+/ or F1 opens the sheet).
    Settings { id: keysTip; category: "keyboard"; property bool shown: false }
    Timer {
        interval: 2500
        running: !keysTip.shown
        onTriggered: {
            keysTip.shown = true
            app.showToast(qsTr("Tip: press %1 to learn the keys").arg(keymap.keysText("shortcuts")))
        }
    }

    FocusRing { }

    LockScreen { }

    Connections {
        target: Theme
        function onElevenChanged() { if (ws) ws.setLightTheme(Theme.eleven) }
    }

    Component.onCompleted: {
        Qt.callLater(ensureFocus)
        if (editorObjectId.length > 0)
            page = "editor"
        if (typeof initialOverlay !== "undefined" && initialOverlay === "palette")
            app.paletteOpen = true
        else if (typeof initialOverlay !== "undefined" && initialOverlay === "shortcuts")
            shortcutSheet.open()
        else if (typeof initialOverlay !== "undefined" && initialOverlay === "capture")
            app.captureOpen = true
        else if (typeof initialOverlay !== "undefined" && initialOverlay.startsWith("libview:"))
            Qt.callLater(() => {
                const lib = libraryLoader.item
                const n = parseInt(initialOverlay.substring(8))
                if (lib && lib.typeViewList.length > n) lib.selectView(lib.typeViewList[n].id)
            })
        else if (typeof initialOverlay !== "undefined" && initialOverlay.startsWith("version:"))
            Qt.callLater(() => editorPage.showVersion(parseInt(initialOverlay.substring(8))))
        else if (typeof initialOverlay !== "undefined" && initialOverlay.startsWith("rail:"))
            Qt.callLater(() => editorPage.showRailTab(parseInt(initialOverlay.substring(5))))
        else if (typeof initialOverlay !== "undefined" && initialOverlay === "settings")
            Qt.callLater(() => settingsSheet.open())
        else if (typeof initialOverlay !== "undefined" && initialOverlay === "objectmenu")
            Qt.callLater(() => editorPage.openObjectMenu())
        else if (typeof initialOverlay !== "undefined" && initialOverlay.startsWith("option:")) {
            const parts = initialOverlay.split(":") // option:<type>:<prop>:<value>
            Qt.callLater(() => app.openOption(parts[1], parts[2], parts.slice(3).join(":")))
        }
    }

    Connections {
        target: ws
        function onJournalReady(objectId, isoDate) {
            if (app.page === "journal" && app.editorObjectId.length === 0 && objectId)
                app.openObject(objectId)
        }
        function onTaskCompleted(taskId) {
            app.showToast(qsTr("Task completed"))
        }
        function onBrowserCaptureReceived(kind, title, objectId) {
            const prefix = kind === "image" ? qsTr("Image saved: ")
                         : kind === "note" ? qsTr("Note saved: ")
                         : qsTr("Web link saved: ")
            app.showToast(prefix + (title.length > 42 ? title.substring(0, 42) + "…" : title))
        }
    }
}

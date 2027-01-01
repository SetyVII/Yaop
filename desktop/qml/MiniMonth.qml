import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "."

// Small month beside the day: dots under a day say what it holds (one colour each, see `kinds`),
// a legend underneath. Clicking a day selects it.
ColumnLayout {
    id: mm

    property date selected: new Date()
    property int rev: 0
    property var filters: ({ note: true, tasks: true, created: true, refs: true })
    property bool expanded: false
    signal picked(date day)

    // shown month (first day, noon to stay clear of DST edges)
    property date month: new Date(selected.getFullYear(), selected.getMonth(), 1, 12)
    onSelectedChanged: {
        if (selected.getMonth() !== month.getMonth() || selected.getFullYear() !== month.getFullYear())
            month = new Date(selected.getFullYear(), selected.getMonth(), 1, 12)
    }

    readonly property var kinds: [
        { key: "note", label: qsTr("Daily note"), color: Theme.journal },
        { key: "tasks", label: qsTr("Tasks"), color: Theme.ok },
        { key: "created", label: qsTr("Created"), color: Theme.violet },
        { key: "refs", label: qsTr("References"), color: Theme.warm }
    ]
    readonly property int firstDow: Qt.locale().firstDayOfWeek % 7
    readonly property date gridStart: {
        if (!expanded) {
            const lead = (selected.getDay() - firstDow + 7) % 7
            return new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() - lead, 12)
        }
        const lead = (month.getDay() - firstDow + 7) % 7
        return new Date(month.getFullYear(), month.getMonth(), 1 - lead, 12)
    }
    readonly property int cellCount: expanded ? 42 : 7
    function cell(i) { return new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i, 12) }
    function iso(d) { return Qt.formatDate(d, "yyyy-MM-dd") }
    readonly property var marks: { rev; return ws ? ws.dayMarks(iso(cell(0)), iso(cell(cellCount - 1))) : ({}) }

    spacing: 10

    RowLayout {
        Layout.fillWidth: true
        Row {
            Layout.fillWidth: true
            spacing: 6
            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: {
                    const ref = mm.expanded ? mm.month : mm.selected
                    return Qt.locale().standaloneMonthName(ref.getMonth()) + " " + ref.getFullYear()
                }
                color: Theme.text
                font.family: Theme.body
                font.pixelSize: 15
                font.weight: Font.DemiBold
            }
            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: mm.expanded ? "▴" : "▾"
                color: Theme.muted
                font.pixelSize: 12
            }
            HoverHandler { cursorShape: Qt.PointingHandCursor }
            TapHandler { onTapped: mm.expanded = !mm.expanded }
        }
        IconButton {
            implicitWidth: 28; implicitHeight: 28
            icon: "chevron-left"
            onClicked: {
                if (mm.expanded) {
                    mm.month = new Date(mm.month.getFullYear(), mm.month.getMonth() - 1, 1, 12)
                } else {
                    const prev = new Date(mm.selected.getFullYear(), mm.selected.getMonth(), mm.selected.getDate() - 7, 12)
                    mm.picked(prev)
                }
            }
        }
        IconButton {
            implicitWidth: 28; implicitHeight: 28
            icon: "chevron-right"
            onClicked: {
                if (mm.expanded) {
                    mm.month = new Date(mm.month.getFullYear(), mm.month.getMonth() + 1, 1, 12)
                } else {
                    const next = new Date(mm.selected.getFullYear(), mm.selected.getMonth(), mm.selected.getDate() + 7, 12)
                    mm.picked(next)
                }
            }
        }
    }

    GridLayout {
        Layout.fillWidth: true
        columns: 7
        columnSpacing: 0
        rowSpacing: 2

        Repeater {
            model: 7
            delegate: Text {
                required property int index
                Layout.fillWidth: true
                Layout.preferredWidth: 1
                horizontalAlignment: Text.AlignHCenter
                text: Qt.locale().dayName((mm.firstDow + index) % 7, Locale.ShortFormat).substring(0, 2)
                color: Theme.muted
                font.family: Theme.body
                font.pixelSize: 11
            }
        }

        Repeater {
            model: mm.cellCount
            delegate: Item {
                id: dayCell
                required property int index
                readonly property date d: mm.cell(index)
                readonly property string key: mm.iso(d)
                readonly property bool inMonth: !mm.expanded || d.getMonth() === mm.month.getMonth()
                readonly property bool isSelected: key === mm.iso(mm.selected)
                readonly property bool isToday: key === mm.iso(new Date())
                readonly property var m: mm.marks[key] || ({})
                visible: !mm.expanded || index < 35 || mm.cell(35).getMonth() === mm.month.getMonth()
                Layout.fillWidth: true
                Layout.preferredWidth: 1
                Layout.preferredHeight: 38

                Rectangle {
                    anchors.centerIn: parent
                    width: 32
                    height: 34
                    radius: Theme.radius
                    color: dayCell.isSelected ? Theme.accent : cellHover.hovered ? Theme.panel2 : "transparent"
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    y: 6
                    text: dayCell.d.getDate()
                    color: dayCell.isSelected ? Theme.accentInk
                         : dayCell.isToday ? Theme.accent
                         : dayCell.inMonth ? Theme.dim : Theme.faint
                    font.family: Theme.body
                    font.pixelSize: 13
                    font.weight: dayCell.isSelected || dayCell.isToday ? Font.Medium : Font.Normal
                }
                Row {
                    anchors.horizontalCenter: parent.horizontalCenter
                    y: 26
                    spacing: Theme.noir ? 3 : 2
                    Repeater {
                        model: mm.kinds.filter(k => mm.filters[k.key] && dayCell.m[k.key])
                        delegate: Rectangle {
                            required property var modelData
                            width: Theme.noir ? 4 : 4
                            height: width
                            radius: Theme.noir ? 0 : 2
                            color: modelData.color
                            border.width: Theme.noir && dayCell.isSelected ? 1 : 0
                            border.color: Theme.accentInk
                            opacity: dayCell.inMonth ? 1 : 0.45
                        }
                    }
                }
                HoverHandler { id: cellHover; cursorShape: Qt.PointingHandCursor }
                TapHandler { onTapped: mm.picked(dayCell.d) }
                ToolTip.visible: cellHover.hovered && Object.keys(dayCell.m).length > 0
                ToolTip.delay: 300
                ToolTip.text: mm.kinds.filter(k => dayCell.m[k.key])
                                  .map(k => k.key === "note" ? k.label : k.label + " · " + dayCell.m[k.key]).join("\n")
            }
        }
    }

    // legend (only shown when full month is expanded)
    Flow {
        visible: mm.expanded
        Layout.fillWidth: true
        spacing: 12
        Repeater {
            model: mm.kinds.filter(k => mm.filters[k.key])
            delegate: Row {
                required property var modelData
                spacing: 6
                Rectangle {
                    anchors.verticalCenter: parent.verticalCenter
                    width: Theme.noir ? 7 : 6
                    height: width
                    radius: Theme.noir ? 0 : 3
                    color: modelData.color
                }
                Text {
                    text: modelData.label
                    color: Theme.muted
                    font.family: Theme.body
                    font.pixelSize: 12
                }
            }
        }
    }
}

import QtQuick
import "."

// One habit due on `day`, as Home and the journal show it: a tile with its emoji that fills when
// the day is done (an outline in the success colour while partly counted), its name under it.
// A tap logs or undoes that day (HabitMath.tap).
Column {
    id: tile
    property var habit: ({})
    property var day: new Date()   // a JS Date (noon of the day is safest)
    property int rev: 0   // bump to re-read the progress after a change

    readonly property real p: rev >= 0 ? HabitMath.progress(habit, day) : 0
    spacing: 4

    Rectangle {
        width: 44; height: 44
        radius: Theme.noir ? 0 : 22
        color: tile.p >= 1 ? (Theme.noir ? Theme.accent : Theme.ok)
             : Theme.noir ? "transparent" : Theme.eleven ? Theme.hoverStrong : Qt.rgba(1, 1, 1, 0.1)
        border.width: tile.p > 0 && tile.p < 1 ? (Theme.noir ? 1 : 3) : (Theme.noir ? 1 : 0)
        border.color: tile.p >= 1 ? (Theme.noir ? Theme.accent : Theme.ok)
                    : tile.p > 0 ? Theme.ok : Theme.line2
        Behavior on color { ColorAnimation { duration: 200 * Theme.motion } }
        Text { anchors.centerIn: parent; text: tile.habit.emoji || "🌱"; font.pixelSize: 18 }
        HoverHandler { cursorShape: Qt.PointingHandCursor }
        TapHandler { onTapped: HabitMath.tap(tile.habit, tile.day) }
    }
    Text {
        width: 56
        text: tile.habit.title || ""
        elide: Text.ElideRight
        horizontalAlignment: Text.AlignHCenter
        color: Theme.dim
        font.family: Theme.body
        font.pixelSize: 11
    }
}

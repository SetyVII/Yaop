#pragma once
// Whiteboard contract (spec/whiteboard.md): each element is a property `wb:<id>`, so the per-key
// merge keeps two devices' edits apart.

#include <QJsonObject>
#include <QStringList>

namespace pkm::board {

/// Element ids in screen order: by z then id, edges last.
QStringList elementIds(const QJsonObject &properties);
/// An old `canvas_data` (Android or web shape) as `wb:` properties.
QJsonObject fromLegacy(const QJsonObject &canvasData);
/// Round to 0.1, half up, the same in every client.
double round1(double v);

} // namespace pkm::board

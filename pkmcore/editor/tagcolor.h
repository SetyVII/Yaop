#pragma once
// Tag colours (spec/object.md §Tag colours): the canonical hex of a palette name travels in
// icon.color_hex; every client reads it back as a palette name and draws its own shade.

#include <QString>
#include <QStringList>

namespace pkm::tagcolor {

/// The 10 palette names in palette order.
const QStringList &names();
/// Canonical hex for a palette name ("" for an unknown name).
QString hexOf(const QString &name);
/// A stored value as a palette name; "" when it carries no colour.
QString nameOf(const QString &value);
/// Colour of a tag without one: palette[sum of the UTF-8 bytes of tagKey(name) mod 9].
QString defaultFor(const QString &tagName);

} // namespace pkm::tagcolor

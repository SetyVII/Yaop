// Whiteboards (spec/whiteboard.md): one `wb:<id>` property per element, so edits merge per element.
#include "workspace.h"
#include "board.h"

#include <QJsonArray>

namespace pkm {

namespace {
const QString kPrefix = QStringLiteral("wb:");

bool hasBoardKeys(const Object &o)
{
    for (auto it = o.properties.begin(); it != o.properties.end(); ++it)
        if (it.key().startsWith(kPrefix))
            return true;
    return false;
}

const Block *legacyCanvas(const Object &o)
{
    for (const Block &b : o.blocks)
        if (b.type == BlockType::Canvas && b.canvasData.isObject())
            return &b;
    return nullptr;
}

/// The board's elements as `wb:` keys: its properties, or an old canvas block converted.
QJsonObject boardKeys(const Object &o)
{
    if (hasBoardKeys(o) || !legacyCanvas(o)) {
        QJsonObject out;
        for (auto it = o.properties.begin(); it != o.properties.end(); ++it)
            if (it.key().startsWith(kPrefix))
                out.insert(it.key(), it.value());
        return out;
    }
    return board::fromLegacy(legacyCanvas(o)->canvasData.toObject());
}
} // namespace

QVariantList Workspace::boardElements(const QString &objectId) const
{
    QVariantList out;
    const auto it = m_objects.constFind(objectId);
    if (it == m_objects.constEnd())
        return out;
    const QJsonObject keys = boardKeys(it.value());
    for (const QString &id : board::elementIds(keys)) {
        QVariantMap m = keys.value(kPrefix + id).toObject().toVariantMap();
        m.insert(QStringLiteral("id"), id);
        out.append(m);
    }
    return out;
}

void Workspace::writeBoardElements(const QString &objectId, const QVariantMap &changes)
{
    const auto it = m_objects.constFind(objectId);
    if (it == m_objects.constEnd() || changes.isEmpty())
        return;
    Object next = it.value();
    if (!hasBoardKeys(next) && legacyCanvas(next)) {
        // First edit of an old board: its elements become wb: keys and the canvas block goes.
        const QJsonObject keys = boardKeys(next);
        for (auto k = keys.begin(); k != keys.end(); ++k)
            next.properties.insert(k.key(), k.value());
        Blocks kept;
        for (const Block &b : next.blocks)
            if (b.type != BlockType::Canvas)
                kept.append(b);
        next.blocks = kept;
    }
    for (auto c = changes.begin(); c != changes.end(); ++c) {
        const QString key = kPrefix + c.key();
        if (!c.value().isValid() || c.value().isNull())
            next.properties.remove(key);
        else {
            QVariantMap fields = c.value().toMap();
            fields.remove(QStringLiteral("id"));
            next.properties.insert(key, QJsonObject::fromVariantMap(fields));
        }
    }
    saveObject(next);
    emit objectPropertiesChanged(objectId);
}

} // namespace pkm

#include "board.h"
#include "tagcolor.h"

#include <QJsonArray>
#include <algorithm>
#include <cmath>
#include <limits>

namespace pkm::board {

namespace {
const QString kPrefix = QStringLiteral("wb:");

double num(const QJsonObject &m, const char *k, double d)
{
    const QJsonValue v = m.value(QLatin1String(k));
    return v.isDouble() ? v.toDouble() : d;
}
QString str(const QJsonObject &m, const char *k) { return m.value(QLatin1String(k)).toString(); }
QString colorOr(const QJsonValue &v, const QString &fallback)
{
    const QString n = tagcolor::nameOf(v.toString());
    return n.isEmpty() ? fallback : n;
}
QJsonArray textRuns(const QString &t)
{
    return t.isEmpty() ? QJsonArray() : QJsonArray{ QJsonObject{ { "text", t } } };
}
QJsonObject box(const QJsonObject &m, const char *x, const char *y, const char *w, const char *h,
                double dw, double dh, double dx, double dy)
{
    return QJsonObject{ { "x", round1(num(m, x, dx)) }, { "y", round1(num(m, y, dy)) },
                        { "w", round1(num(m, w, dw)) }, { "h", round1(num(m, h, dh)) } };
}
QList<QJsonObject> list(const QJsonValue &v)
{
    QList<QJsonObject> out;
    for (const QJsonValue &x : v.toArray())
        if (x.isObject())
            out << x.toObject();
    return out;
}
} // namespace

double round1(double v) { return std::floor(v * 10 + 0.5) / 10; }

QStringList elementIds(const QJsonObject &properties)
{
    struct El { QString id; bool edge; double z; };
    QList<El> els;
    for (auto it = properties.begin(); it != properties.end(); ++it) {
        if (!it.key().startsWith(kPrefix) || !it.value().isObject())
            continue;
        const QJsonObject m = it.value().toObject();
        if (!m.value(QLatin1String("kind")).isString())
            continue;
        els.append({ it.key().mid(kPrefix.size()), str(m, "kind") == QLatin1String("edge"), num(m, "z", 0) });
    }
    std::sort(els.begin(), els.end(), [](const El &a, const El &b) {
        if (a.edge != b.edge)
            return !a.edge;
        if (!a.edge && a.z != b.z)
            return a.z < b.z;
        return a.id < b.id;
    });
    QStringList out;
    for (const El &e : els)
        out << e.id;
    return out;
}

QJsonObject fromLegacy(const QJsonObject &d)
{
    QJsonObject out;
    int z = 0;
    bool android = d.contains(QLatin1String("sections")) || d.contains(QLatin1String("strokes"))
                   || d.contains(QLatin1String("connectors"));
    for (const QJsonObject &n : list(d.value(QLatin1String("nodes"))))
        android = android || n.contains(QLatin1String("content"));
    if (d.contains(QLatin1String("edges")) || !android) {
        static const QHash<QString, QString> kWeb = { { "amber", "yellow" }, { "blue", "blue" }, { "green", "green" },
                                                      { "purple", "purple" }, { "rose", "pink" } };
        for (const QJsonObject &n : list(d.value(QLatin1String("nodes")))) {
            QJsonObject e = box(n, "x", "y", "w", "h", 200, 110, 40, 40);
            e.insert("z", z++);
            const QString kind = str(n, "kind");
            if (kind == QLatin1String("object")) {
                e.insert("kind", "object"); e.insert("object_id", str(n, "objectId")); e.insert("view", "card");
            } else if (kind == QLatin1String("frame")) {
                e.insert("kind", "frame"); e.insert("title", str(n, "text"));
                e.insert("color", kWeb.value(str(n, "color"), QStringLiteral("gray")));
            } else {
                e.insert("kind", "note"); e.insert("runs", textRuns(str(n, "text")));
                e.insert("color", kWeb.value(str(n, "color"), QStringLiteral("yellow")));
            }
            out.insert(kPrefix + str(n, "id"), e);
        }
        for (const QJsonObject &ed : list(d.value(QLatin1String("edges"))))
            out.insert(kPrefix + str(ed, "id"), QJsonObject{ { "kind", "edge" }, { "from", str(ed, "from") }, { "to", str(ed, "to") },
                                                             { "label", "" }, { "style", "solid" }, { "directed", true }, { "color", "gray" } });
        return out;
    }
    for (const QJsonObject &s : list(d.value(QLatin1String("sections")))) {
        QJsonObject e = box(s, "x", "y", "width", "height", 420, 320, 0, 0);
        e.insert("kind", "frame"); e.insert("z", z++); e.insert("title", str(s, "title"));
        e.insert("color", colorOr(s.value(QLatin1String("colorHex")), QStringLiteral("gray")));
        out.insert(kPrefix + str(s, "id"), e);
    }
    for (const QJsonObject &n : list(d.value(QLatin1String("nodes")))) {
        const QJsonObject c = n.value(QLatin1String("content")).toObject();
        QJsonObject e = box(n, "x", "y", "width", "height", 240, 150, 0, 0);
        e.insert("z", z++);
        const QString type = str(c, "type");
        if (type == QLatin1String("object_card")) {
            e.insert("kind", "object"); e.insert("object_id", str(c, "objectId"));
            e.insert("view", str(c, "viewMode") == QLatin1String("COMPACT") ? "compact" : "card");
        } else if (type == QLatin1String("sticky")) {
            e.insert("kind", "note"); e.insert("runs", textRuns(str(c, "text")));
            e.insert("color", colorOr(c.value(QLatin1String("colorHex")), QStringLiteral("yellow")));
        } else {
            e.insert("kind", "text"); e.insert("runs", textRuns(str(c, "text"))); e.insert("size", num(c, "fontSize", 18));
            e.insert("color", colorOr(c.value(QLatin1String("colorHex")), QStringLiteral("gray")));
        }
        out.insert(kPrefix + str(n, "id"), e);
    }
    for (const QJsonObject &s : list(d.value(QLatin1String("strokes")))) {
        const QList<QJsonObject> pts = list(s.value(QLatin1String("points")));
        if (pts.isEmpty())
            continue;
        double x0 = std::numeric_limits<double>::infinity(), y0 = x0;
        for (const QJsonObject &p : pts) {
            x0 = std::min(x0, num(p, "x", 0));
            y0 = std::min(y0, num(p, "y", 0));
        }
        QJsonArray flat;
        for (const QJsonObject &p : pts) {
            flat << round1(num(p, "x", 0) - x0) << round1(num(p, "y", 0) - y0) << round1(num(p, "pressure", 1));
        }
        out.insert(kPrefix + str(s, "id"), QJsonObject{
            { "kind", "ink" }, { "x", round1(x0) }, { "y", round1(y0) }, { "z", z++ },
            { "tool", s.value(QLatin1String("isHighlighter")).toBool() ? "highlighter" : "pen" },
            { "color", colorOr(s.value(QLatin1String("colorHex")), QStringLiteral("gray")) },
            { "width", round1(num(s, "strokeWidth", 3.5)) }, { "points", flat } });
    }
    for (const QJsonObject &c : list(d.value(QLatin1String("connectors")))) {
        out.insert(kPrefix + str(c, "id"), QJsonObject{
            { "kind", "edge" }, { "from", str(c, "fromNodeId") }, { "to", str(c, "toNodeId") }, { "label", str(c, "label") },
            { "style", str(c, "style") == QLatin1String("DASHED") ? "dashed" : "solid" },
            { "directed", c.value(QLatin1String("directed")).toBool(true) },
            { "color", colorOr(c.value(QLatin1String("colorHex")), QStringLiteral("gray")) } });
    }
    return out;
}

} // namespace pkm::board

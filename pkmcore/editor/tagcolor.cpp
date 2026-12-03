#include "tagcolor.h"
#include "model.h"

#include <QRegularExpression>
#include <cmath>

namespace pkm::tagcolor {

namespace {
struct Entry { const char *name; const char *hex; };
constexpr Entry kPalette[] = {
    { "blue", "#1D4ED8" }, { "purple", "#6D28D9" }, { "red", "#B91C1C" }, { "green", "#15803D" },
    { "yellow", "#A16207" }, { "orange", "#C2410C" }, { "teal", "#0F766E" }, { "pink", "#BE185D" },
    { "ice", "#0E7490" }, { "gray", "#57534E" },
};

bool hexHsl(const QString &v, double &h, double &s, double &l)
{
    static const QRegularExpression re(QStringLiteral("^#[0-9a-fA-F]{6}$"));
    if (!re.match(v).hasMatch())
        return false;
    const uint n = v.mid(1).toUInt(nullptr, 16);
    const double r = ((n >> 16) & 255) / 255.0, g = ((n >> 8) & 255) / 255.0, b = (n & 255) / 255.0;
    const double mx = std::max({ r, g, b }), mn = std::min({ r, g, b });
    l = (mx + mn) / 2;
    h = s = 0;
    if (mx == mn)
        return true;
    const double d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx == r)
        h = std::fmod((g - b) / d, 6.0);
    else if (mx == g)
        h = (b - r) / d + 2;
    else
        h = (r - g) / d + 4;
    h *= 60;
    if (h < 0)
        h += 360;
    return true;
}
} // namespace

const QStringList &names()
{
    static const QStringList all = [] {
        QStringList out;
        for (const Entry &e : kPalette)
            out << QString::fromLatin1(e.name);
        return out;
    }();
    return all;
}

QString hexOf(const QString &name)
{
    const QString key = name.trimmed().toLower();
    for (const Entry &e : kPalette)
        if (key == QLatin1String(e.name))
            return QString::fromLatin1(e.hex);
    return {};
}

QString nameOf(const QString &value)
{
    const QString v = value.trimmed();
    if (!hexOf(v).isEmpty())
        return v.toLower();
    double h, s, l;
    if (!hexHsl(v, h, s, l))
        return {};
    if (s < 0.18 || l > 0.97 || l < 0.05)
        return QStringLiteral("gray");
    QString best;
    double bestD = 1e9;
    for (int i = 0; i < 9; ++i) {
        double ph, ps, pl;
        hexHsl(QString::fromLatin1(kPalette[i].hex), ph, ps, pl);
        double d = std::abs(h - ph);
        d = std::min(d, 360 - d);
        if (d < bestD) {
            bestD = d;
            best = QString::fromLatin1(kPalette[i].name);
        }
    }
    return best;
}

QString defaultFor(const QString &tagName)
{
    int sum = 0;
    for (const char c : tagKey(tagName).toUtf8())
        sum += static_cast<unsigned char>(c);
    return QString::fromLatin1(kPalette[sum % 9].name);
}

} // namespace pkm::tagcolor

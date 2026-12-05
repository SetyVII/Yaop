#include "datelabel.h"

#include <QLocale>

namespace pkm::datelabel {

QString shortLabel(const QString &date, bool hasTime, const QString &nowIso, bool dayFirst)
{
    const QString day = date.left(10);
    const QString time = (hasTime || date.contains(QLatin1Char('T'))) ? date.mid(11, 5) : QString();
    if (!time.isEmpty() && day == nowIso.left(10))
        return time;
    const QString y = day.left(4), m = day.mid(5, 2), d = day.mid(8, 2);
    QString label = dayFirst ? d + QLatin1Char('/') + m : m + QLatin1Char('/') + d;
    if (y != nowIso.left(4))
        label += QLatin1Char('/') + y.right(2);
    return time.isEmpty() ? label : label + QLatin1Char(' ') + time;
}

QString chipText(const QString &date, bool hasTime, const QString &nowIso, bool dayFirst)
{
    const QString label = shortLabel(date, hasTime, nowIso, dayFirst);
    if (date.size() < 10 || label.size() > date.size())
        return QString(date).replace(QLatin1Char('T'), QLatin1Char(' '));
    return label + QString(date.size() - label.size(), QChar(0x2060));
}

QString chipTextNow(const QString &date, bool hasTime)
{
    return chipText(date, hasTime, localIso(QDateTime::currentDateTime()),
                    dayFirstFormat(QLocale().dateFormat(QLocale::ShortFormat)));
}

QString localIso(const QDateTime &now)
{
    return now.toString(QStringLiteral("yyyy-MM-ddTHH:mm"));
}

bool dayFirstFormat(const QString &shortDateFormat)
{
    const int d = shortDateFormat.indexOf(QLatin1Char('d'));
    const int m = shortDateFormat.indexOf(QLatin1Char('M'));
    return d < 0 || m < 0 || d < m;
}

} // namespace pkm::datelabel

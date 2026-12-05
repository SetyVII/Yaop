#pragma once

// Short label of a date pill (spec/text.md, date run; fixture spec/fixtures/date_label/short.json):
// `14:10` for a time today, else `05/12`, `03/01/27` or `06/12 09:00`. Display only: the run keeps
// its ISO value. Pure: the clock (`nowIso`, local `YYYY-MM-DDTHH:MM`) and the locale's day/month
// order are parameters.

#include <QDateTime>
#include <QString>

namespace pkm::datelabel {

QString shortLabel(const QString &date, bool hasTime, const QString &nowIso, bool dayFirst = true);

// What the editor document holds for a date: the short label padded with word joiners (zero-width, no line break) to
// the length of the ISO value, so document offsets still count the run as its ISO text
// (spec/text.md: a date's plain text is its iso). Falls back to the ISO form when it is shorter.
QString chipText(const QString &date, bool hasTime, const QString &nowIso, bool dayFirst = true);

// chipText for the device's clock and locale (the one impure call, for the renderers).
QString chipTextNow(const QString &date, bool hasTime);

// `YYYY-MM-DDTHH:MM` of a local date-time.
QString localIso(const QDateTime &now);

// True when a QLocale short date format puts the day before the month (`dd/MM/yy`).
bool dayFirstFormat(const QString &shortDateFormat);

} // namespace pkm::datelabel

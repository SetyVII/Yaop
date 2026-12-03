#include "journalday.h"

#include <cmath>

namespace pkm::journalday {

int dayStartsAtOf(const QJsonValue &value)
{
    if (!value.isDouble())
        return 0;
    const double d = value.toDouble();
    if (std::isnan(d) || std::isinf(d))
        return 0;
    return int(qBound(0.0, std::trunc(d), 6.0));
}

QString dateOf(const QDateTime &local, int startHour)
{
    return local.addSecs(-qint64(startHour) * 3600).date().toString(QStringLiteral("yyyy-MM-dd"));
}

} // namespace pkm::journalday

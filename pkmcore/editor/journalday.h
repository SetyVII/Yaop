#pragma once
// Vault settings and the journal day (spec/object.md §Vault settings): the hidden synced object
// `yaop-vault-settings` carries `day_starts_at` (0–6); the journal date of an instant is the local
// date of `local time − day_starts_at hours`.

#include <QDateTime>
#include <QJsonValue>
#include <QString>

namespace pkm::journalday {

inline constexpr const char *kVaultSettingsId = "yaop-vault-settings";

/// A number truncated and clamped to 0–6; anything else 0.
int dayStartsAtOf(const QJsonValue &value);
/// Journal date (yyyy-MM-dd) of a local wall-clock time.
QString dateOf(const QDateTime &local, int startHour);

} // namespace pkm::journalday

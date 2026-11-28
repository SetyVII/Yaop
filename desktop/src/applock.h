#pragma once

// Local app lock (spec §15.5): a PIN gate in front of the UI, asked on start and after
// N idle minutes. The PIN is stored only as an argon2id string. Scope note: this guards the UI;
// the vault key still lives in the OS keychain (wrapping it under the PIN is a later step).

#include <QByteArray>
#include <QObject>
#include <QTimer>

#include <functional>

namespace pkm {

class AppLock : public QObject {
    Q_OBJECT
    Q_PROPERTY(bool locked READ locked NOTIFY lockedChanged)
    Q_PROPERTY(bool hasPin READ hasPin NOTIFY configChanged)
    Q_PROPERTY(QString username READ username NOTIFY configChanged)
    Q_PROPERTY(int timeoutMinutes READ timeoutMinutes WRITE setTimeoutMinutes NOTIFY configChanged)
    Q_PROPERTY(int retryInSeconds READ retryInSeconds NOTIFY lockedChanged)
public:
    explicit AppLock(QObject *parent = nullptr);

    bool locked() const { return m_locked; }
    bool hasPin() const;
    QString username() const;
    int timeoutMinutes() const { return m_timeoutMin; }
    void setTimeoutMinutes(int minutes);
    int retryInSeconds() const;

    // Verifies a 32-byte Vault Key derived from a 24-word recovery phrase against the open vault.
    void setVaultKeyVerifier(std::function<bool(const QByteArray &)> verifier) { m_vaultKeyVerifier = std::move(verifier); }

    // Sets or replaces the PIN (4+ chars). When a PIN exists, `current` must verify.
    Q_INVOKABLE bool setPin(const QString &newPin, const QString &current = QString());
    // Sets or replaces username + password (6+ chars). When already locked, `current` must verify.
    Q_INVOKABLE bool setCredentials(const QString &username, const QString &newPassword, const QString &current = QString());
    // Removes the lock (requires current password/PIN).
    Q_INVOKABLE bool clearPin(const QString &current);
    Q_INVOKABLE bool unlock(const QString &pin);
    Q_INVOKABLE bool unlockWithCredentials(const QString &username, const QString &password);
    // Resets username + password using the vault's 24-word recovery phrase and unlocks.
    Q_INVOKABLE bool recoverWithPhrase(const QString &phrase, const QString &newUsername, const QString &newPassword);
    Q_INVOKABLE void lockNow();
    // Any key press / click: restarts the idle countdown.
    Q_INVOKABLE void activity();

    bool eventFilter(QObject *watched, QEvent *event) override;

    // Pure helper (selftest): has the idle time reached the limit?
    static bool idleExpired(qint64 idleMs, int timeoutMinutes) { return timeoutMinutes > 0 && idleMs >= qint64(timeoutMinutes) * 60000; }
    // Back-off after failed unlocks: 0 for the first 3, then 2^(n-3) s capped at 60.
    static int backoffSeconds(int failures);

signals:
    void lockedChanged();
    void configChanged();

private:
    void tick();

    bool m_locked = false;
    int m_timeoutMin = 5;
    qint64 m_lastActivityMs = 0;
    int m_failures = 0;
    qint64 m_blockedUntilMs = 0;
    QTimer m_timer;
    std::function<bool(const QByteArray &)> m_vaultKeyVerifier;
};

} // namespace pkm

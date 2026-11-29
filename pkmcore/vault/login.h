#pragma once

// Username + password sign-in (spec/auth.md). The password only authenticates to the server;
// the VK still arrives sealed by an enrolled device (pairing construction) or typed as the
// phrase. Vectors: spec/fixtures/auth/login.json. Go reference: simclient/login.go.

#include <QByteArray>
#include <QString>
#include <QStringList>

#include <optional>

namespace pkm::vault {

struct LoginKdf {
    QString alg = QStringLiteral("argon2id");
    int m = 65536; // KiB
    int t = 3;
    int p = 1;
};

inline const QByteArray kLoginSalt = QByteArrayLiteral("yaop-login/1");

// Refuses parameters a malicious server could use to make the password cheap to guess.
bool loginKdfOk(const LoginKdf &k);
// ASCII-lowercased username, or nullopt when it does not match [a-z0-9._-]{3,32}.
std::optional<QString> normalizeUsername(const QString &input);
// ≥ 16 code points, ≥ 6 distinct, and it must not contain the username.
bool passwordOk(const QString &password, const QString &username);
// 9 random bytes → 6 BIP39 words joined with "-" (the first 66 bits, 11 per word).
QString loginPassphrase(const QByteArray &random9, const QStringList &words);
// Argon2id(password, salt) with the account parameters (libsodium crypto_pwhash); empty on error.
QByteArray loginStretch(const QString &password, const QByteArray &salt16, const LoginKdf &kdf);
// The 64-hex auth_key the server verifies.
QString loginAuthKey(const QByteArray &stretched);
// Proves to the server that the device typed the phrase (vault subkey "login").
QString loginRecoveryKey(const QByteArray &vk);

} // namespace pkm::vault

#include "login.h"

#include "vaultcrypto.h"

#include <QRegularExpression>
#include <QSet>

#include <sodium.h>

namespace pkm::vault {

static QString asciiLower(const QString &s)
{
    QString out = s;
    for (QChar &c : out)
        if (c >= QLatin1Char('A') && c <= QLatin1Char('Z'))
            c = QChar(c.unicode() + ('a' - 'A'));
    return out;
}

bool loginKdfOk(const LoginKdf &k)
{
    const LoginKdf d;
    return k.alg == QLatin1String("argon2id") && k.m >= d.m && k.t >= d.t && k.p == 1;
}

std::optional<QString> normalizeUsername(const QString &input)
{
    static const QRegularExpression re(QStringLiteral("^[a-z0-9._-]{3,32}$"));
    const QString lower = asciiLower(input);
    if (!re.match(lower).hasMatch())
        return std::nullopt;
    return lower;
}

bool passwordOk(const QString &password, const QString &username)
{
    const QList<uint> points = password.toUcs4();
    if (points.size() < 16)
        return false;
    if (QSet<uint>(points.begin(), points.end()).size() < 6)
        return false;
    return username.isEmpty() || !asciiLower(password).contains(username);
}

QString loginPassphrase(const QByteArray &r, const QStringList &words)
{
    if (r.size() != 9 || words.size() != 2048)
        return {};
    QStringList out;
    for (int i = 0; i < 6; ++i) {
        int index = 0;
        for (int k = 0; k < 11; ++k) {
            const int bit = i * 11 + k;
            if ((uchar(r[bit / 8]) >> (7 - bit % 8)) & 1)
                index |= 1 << (10 - k);
        }
        out << words.at(index);
    }
    return out.join(QLatin1Char('-'));
}

QByteArray loginStretch(const QString &password, const QByteArray &salt, const LoginKdf &kdf)
{
    if (!loginKdfOk(kdf) || salt.size() != int(crypto_pwhash_SALTBYTES) || sodium_init() < 0)
        return {};
    const QByteArray pw = password.toUtf8();
    QByteArray out(32, '\0');
    if (crypto_pwhash(reinterpret_cast<unsigned char *>(out.data()), quint64(out.size()), pw.constData(),
                      quint64(pw.size()), reinterpret_cast<const unsigned char *>(salt.constData()),
                      quint64(kdf.t), size_t(kdf.m) * 1024u, crypto_pwhash_ALG_ARGON2ID13)
        != 0)
        return {};
    return out;
}

QString loginAuthKey(const QByteArray &stretched)
{
    return QString::fromLatin1(hkdfSha256(stretched, kLoginSalt, QByteArrayLiteral("auth"), 32).toHex());
}

QString loginRecoveryKey(const QByteArray &vk)
{
    return QString::fromLatin1(subkey(vk, QByteArrayLiteral("login")).toHex());
}

} // namespace pkm::vault

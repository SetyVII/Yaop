#include "loginflow.h"

#include "bip39.h"
#include "login.h"
#include "vaultcrypto.h"
#include "workspace.h"

#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QPointer>
#include <QSysInfo>
#include <QUrlQuery>

#include <thread>

namespace pkm {

namespace {

constexpr int kPollMs = 1500;
constexpr int kMaxTicks = 200; // the server keeps a pending sign-in for 5 minutes

QByteArray compact(const QJsonObject &o) { return QJsonDocument(o).toJson(QJsonDocument::Compact); }

int statusOf(QNetworkReply *r) { return r->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt(); }

QString b64url(const QByteArray &b)
{
    return QString::fromLatin1(b.toBase64(QByteArray::Base64UrlEncoding | QByteArray::OmitTrailingEquals));
}

// Argon2id takes a few hundred ms and 64 MiB: run it off the UI thread, deliver on it.
void stretchAsync(QObject *ctx, const QString &password, const QByteArray &salt, const vault::LoginKdf &kdf,
                  std::function<void(const QString &authKey)> done)
{
    QPointer<QObject> guard(ctx);
    std::thread([guard, password, salt, kdf, done] {
        QByteArray st = vault::loginStretch(password, salt, kdf);
        const QString key = st.isEmpty() ? QString() : vault::loginAuthKey(st);
        st.fill('\0');
        if (guard)
            QMetaObject::invokeMethod(guard.data(), [done, key] { done(key); }, Qt::QueuedConnection);
    }).detach();
}

} // namespace

// ---------------------------------------------------------------------------
// LoginFlow: this desktop signs in
// ---------------------------------------------------------------------------

LoginFlow::LoginFlow(QObject *parent)
    : QObject(parent)
{
    m_poll.setInterval(kPollMs);
    connect(&m_poll, &QTimer::timeout, this, &LoginFlow::poll);
}

void LoginFlow::setState(const QString &s, const QString &err)
{
    m_state = s;
    m_error = err;
    if (s == QLatin1String("failed") || s == QLatin1String("idle"))
        m_poll.stop();
    emit stateChanged();
}

void LoginFlow::cancel()
{
    ++m_generation;
    m_poll.stop();
    m_priv.clear();
    m_shared.clear();
    m_code.clear();
    setState(QStringLiteral("idle"));
}

void LoginFlow::failFor(int status)
{
    if (status == 0)
        setState(QStringLiteral("failed"), tr("Cannot reach the server."));
    else if (status == 401)
        setState(QStringLiteral("failed"), tr("Wrong username or password."));
    else if (status == 429)
        setState(QStringLiteral("failed"), tr("Too many attempts. Try again in a few minutes."));
    else if (status == 404 || status == 409)
        setState(QStringLiteral("failed"), tr("The request expired. Try again."));
    else
        setState(QStringLiteral("failed"), tr("Sign-in failed. Try again."));
}

void LoginFlow::start(const QString &serverUrl, const QString &username, const QString &password,
                      const QString &phrase)
{
    cancel();
    const int gen = m_generation;
    m_base = serverUrl.trimmed();
    while (m_base.endsWith(QLatin1Char('/')))
        m_base.chop(1);
    const auto user = vault::normalizeUsername(username.trimmed());
    if (!user) {
        setState(QStringLiteral("failed"), tr("The username only takes letters, digits, dot, dash and underscore (3 to 32)."));
        return;
    }
    QByteArray phraseVk;
    if (!phrase.trimmed().isEmpty()) {
        const auto codec = bip39::Codec::make(bip39::embeddedWordlist());
        const auto vk = codec ? codec->mnemonicToEntropy(phrase.simplified().toLower()) : std::nullopt;
        if (!vk) {
            setState(QStringLiteral("failed"), tr("The phrase is not valid. Check the words and their order."));
            return;
        }
        phraseVk = *vk;
    }
    m_username = *user;
    setState(QStringLiteral("deriving"));
    QUrl url(m_base + QStringLiteral("/v1/auth/prelogin"));
    url.setQuery(QUrlQuery{ { QStringLiteral("username"), m_username } });
    QNetworkRequest req(url);
    req.setTransferTimeout(8000);
    auto *reply = m_nam.get(req);
    connect(reply, &QNetworkReply::finished, this, [this, reply, gen, password, phraseVk] {
        reply->deleteLater();
        if (gen != m_generation)
            return;
        const int status = statusOf(reply);
        const QJsonObject o = QJsonDocument::fromJson(reply->readAll()).object();
        if (status != 200) {
            failFor(status);
            return;
        }
        const QJsonObject k = o.value(QLatin1String("kdf")).toObject();
        const vault::LoginKdf kdf{ k.value(QLatin1String("alg")).toString(), k.value(QLatin1String("m")).toInt(),
                                   k.value(QLatin1String("t")).toInt(), k.value(QLatin1String("p")).toInt() };
        const QByteArray salt = QByteArray::fromBase64(o.value(QLatin1String("salt")).toString().toLatin1(),
                                                       QByteArray::Base64UrlEncoding);
        if (!vault::loginKdfOk(kdf) || salt.size() != 16) {
            setState(QStringLiteral("failed"), tr("The server asked for unsafe parameters; nothing was sent."));
            return;
        }
        stretchAsync(this, password, salt, kdf, [this, gen, phraseVk](const QString &authKey) {
            if (gen != m_generation)
                return;
            if (authKey.isEmpty()) {
                setState(QStringLiteral("failed"), tr("Sign-in failed. Try again."));
                return;
            }
            m_authKey = authKey;
            QJsonObject body{ { QStringLiteral("username"), m_username },
                              { QStringLiteral("auth_key"), m_authKey },
                              { QStringLiteral("name"), QSysInfo::machineHostName() },
                              { QStringLiteral("platform"), QStringLiteral("desktop") } };
            if (!phraseVk.isEmpty()) {
                m_deviceId = QStringLiteral("desktop-") + QString::fromLatin1(vault::randomBytes(4).toHex());
                body.insert(QStringLiteral("recovery_key"), vault::loginRecoveryKey(phraseVk));
                body.insert(QStringLiteral("device_id"), m_deviceId);
            } else {
                m_priv = vault::randomBytes(32);
                body.insert(QStringLiteral("eph_pub"), vault::encodePub(*vault::x25519Pub(m_priv)));
            }
            QNetworkRequest r(QUrl(m_base + QStringLiteral("/v1/auth/login")));
            r.setHeader(QNetworkRequest::ContentTypeHeader, QByteArrayLiteral("application/json"));
            r.setTransferTimeout(8000);
            auto *login = m_nam.post(r, compact(body));
            connect(login, &QNetworkReply::finished, this, [this, login, gen, phraseVk] {
                login->deleteLater();
                if (gen != m_generation)
                    return;
                const int st = statusOf(login);
                const QJsonObject res = QJsonDocument::fromJson(login->readAll()).object();
                if (!phraseVk.isEmpty() && st == 200) {
                    m_vk = phraseVk;
                    m_epoch = 1;
                    m_token = res.value(QLatin1String("token")).toString();
                    setState(QStringLiteral("done"));
                    emit signedIn();
                    return;
                }
                if (st != 201) {
                    failFor(st);
                    return;
                }
                m_loginId = res.value(QLatin1String("login_id")).toString();
                m_ticks = 0;
                setState(QStringLiteral("waiting"));
                m_poll.start();
            });
        });
    });
}

void LoginFlow::poll()
{
    if (m_busy)
        return;
    if (++m_ticks > kMaxTicks) {
        setState(QStringLiteral("failed"), tr("The request expired. Try again."));
        return;
    }
    m_busy = true;
    const int gen = m_generation;
    QNetworkRequest req(QUrl(m_base + QStringLiteral("/v1/auth/login/%1").arg(m_loginId)));
    req.setTransferTimeout(8000);
    auto *reply = m_nam.get(req);
    connect(reply, &QNetworkReply::finished, this, [this, reply, gen] {
        m_busy = false;
        reply->deleteLater();
        if (gen != m_generation)
            return;
        const int status = statusOf(reply);
        const QJsonObject o = QJsonDocument::fromJson(reply->readAll()).object();
        if (status != 200) {
            failFor(status);
            return;
        }
        if (o.value(QLatin1String("state")).toString() == QLatin1String("denied")) {
            setState(QStringLiteral("failed"), tr("This sign-in was denied from another device."));
            return;
        }
        if (m_shared.isEmpty() && o.value(QLatin1String("a_pub")).isString()) {
            const auto aPub = vault::decodePub(o.value(QLatin1String("a_pub")).toString());
            const auto shared = aPub ? vault::x25519Shared(m_priv, *aPub) : std::nullopt;
            if (!shared) {
                setState(QStringLiteral("failed"), tr("Sign-in failed. Try again."));
                return;
            }
            m_shared = *shared;
            m_code = vault::pairingCode(m_shared);
            setState(QStringLiteral("compare"));
        }
        if (!m_shared.isEmpty() && o.value(QLatin1String("has_transfer")).toBool()) {
            m_poll.stop();
            auto *t = m_nam.get(QNetworkRequest(QUrl(m_base + QStringLiteral("/v1/auth/login/%1/transfer").arg(m_loginId))));
            connect(t, &QNetworkReply::finished, this, [this, t, gen] {
                t->deleteLater();
                if (gen != m_generation)
                    return;
                uint32_t epoch = 1;
                const auto vk = statusOf(t) == 200 ? vault::openPairingVk(m_shared, m_loginId, t->readAll(), &epoch)
                                                   : std::nullopt;
                if (!vk) {
                    setState(QStringLiteral("failed"), tr("The transfer could not be verified."));
                    return;
                }
                m_vk = *vk;
                m_epoch = epoch;
                enroll();
            });
        }
    });
}

void LoginFlow::enroll()
{
    const int gen = m_generation;
    m_deviceId = QStringLiteral("desktop-") + QString::fromLatin1(vault::randomBytes(4).toHex());
    const QJsonObject body{ { QStringLiteral("device_id"), m_deviceId },
                            { QStringLiteral("name"), QSysInfo::machineHostName() },
                            { QStringLiteral("enroll_key"), vault::pairingEnrollKey(m_shared) } };
    QNetworkRequest r(QUrl(m_base + QStringLiteral("/v1/auth/login/%1/enroll").arg(m_loginId)));
    r.setHeader(QNetworkRequest::ContentTypeHeader, QByteArrayLiteral("application/json"));
    r.setTransferTimeout(8000);
    auto *reply = m_nam.post(r, compact(body));
    connect(reply, &QNetworkReply::finished, this, [this, reply, gen] {
        reply->deleteLater();
        if (gen != m_generation)
            return;
        const int status = statusOf(reply);
        const QJsonObject o = QJsonDocument::fromJson(reply->readAll()).object();
        if (status != 200) {
            failFor(status);
            return;
        }
        m_token = o.value(QLatin1String("token")).toString();
        m_shared.clear();
        m_priv.clear();
        setState(QStringLiteral("done"));
        emit signedIn();
    });
}

// ---------------------------------------------------------------------------
// LoginApprover: another device asks "is it you?"; Settings account
// ---------------------------------------------------------------------------

LoginApprover::LoginApprover(QObject *parent)
    : QObject(parent)
{
}

QObject *LoginApprover::workspaceObject() const { return m_ws; }

void LoginApprover::setWorkspaceObject(QObject *ws)
{
    if (m_ws)
        disconnect(m_ws, nullptr, this, nullptr);
    m_ws = qobject_cast<Workspace *>(ws);
    if (m_ws)
        connect(m_ws, &Workspace::loginRequested, this, &LoginApprover::refresh);
    emit workspaceChanged();
    refresh();
}

QNetworkReply *LoginApprover::call(const QByteArray &method, const QString &path, const QByteArray &body,
                                   const QByteArray &type, const QByteArray &enrollKey)
{
    QNetworkRequest r(QUrl(m_ws->serverUrl() + path));
    r.setRawHeader("Authorization", "Bearer " + m_ws->bearerToken().trimmed().toUtf8());
    if (!type.isEmpty())
        r.setHeader(QNetworkRequest::ContentTypeHeader, type);
    if (!enrollKey.isEmpty())
        r.setRawHeader("X-YAOP-Enroll-Key", enrollKey);
    r.setTransferTimeout(8000);
    return m_nam.sendCustomRequest(r, method, body);
}

void LoginApprover::clearRequest()
{
    if (!m_loginId.isEmpty())
        m_seen << m_loginId;
    m_shared.fill('\0');
    m_shared.clear();
    m_loginId.clear();
    m_name.clear();
    m_platform.clear();
    m_ephPub.clear();
    m_code.clear();
    m_busy = false;
    emit requestChanged();
}

void LoginApprover::refresh()
{
    if (!m_ws || m_ws->serverUrl().isEmpty() || m_ws->bearerToken().isEmpty() || !m_loginId.isEmpty())
        return;
    auto *reply = call("GET", QStringLiteral("/v1/auth/logins"));
    connect(reply, &QNetworkReply::finished, this, [this, reply] {
        reply->deleteLater();
        if (statusOf(reply) != 200 || !m_loginId.isEmpty())
            return;
        for (const QJsonValue &v : QJsonDocument::fromJson(reply->readAll()).object().value(QLatin1String("logins")).toArray()) {
            const QJsonObject l = v.toObject();
            const QString id = l.value(QLatin1String("login_id")).toString();
            if (id.isEmpty() || m_seen.contains(id))
                continue;
            m_loginId = id;
            m_name = l.value(QLatin1String("name")).toString();
            m_platform = l.value(QLatin1String("platform")).toString();
            m_ephPub = l.value(QLatin1String("eph_pub")).toString();
            emit requestChanged();
            return;
        }
    });
}

void LoginApprover::review()
{
    if (m_loginId.isEmpty() || m_busy || !m_code.isEmpty())
        return;
    const QByteArray priv = vault::randomBytes(32);
    const auto peer = vault::decodePub(m_ephPub);
    const auto shared = peer ? vault::x25519Shared(priv, *peer) : std::nullopt;
    if (!shared) {
        clearRequest();
        return;
    }
    m_busy = true;
    emit requestChanged();
    const QJsonObject body{ { QStringLiteral("a_pub"), vault::encodePub(*vault::x25519Pub(priv)) } };
    auto *reply = call("POST", QStringLiteral("/v1/auth/login/%1/answer").arg(m_loginId), compact(body),
                       "application/json");
    connect(reply, &QNetworkReply::finished, this, [this, reply, shared = *shared] {
        reply->deleteLater();
        m_busy = false;
        if (statusOf(reply) != 202) {
            clearRequest();
            return;
        }
        m_shared = shared;
        m_code = vault::pairingCode(m_shared);
        emit requestChanged();
    });
}

void LoginApprover::approve()
{
    if (m_shared.isEmpty() || m_busy || !m_ws || m_ws->vaultKeyBytes().size() != 32)
        return;
    m_busy = true;
    emit requestChanged();
    const QByteArray env = vault::sealPairingVk(m_shared, m_loginId, m_ws->vaultKeyBytes(), m_ws->vaultEpoch());
    auto *reply = call("POST", QStringLiteral("/v1/auth/login/%1/approve").arg(m_loginId), env,
                       "application/octet-stream", vault::pairingEnrollKey(m_shared).toLatin1());
    connect(reply, &QNetworkReply::finished, this, [this, reply] {
        reply->deleteLater();
        const bool ok = statusOf(reply) == 201;
        clearRequest();
        if (ok)
            emit approved();
    });
}

void LoginApprover::deny()
{
    if (m_loginId.isEmpty())
        return;
    auto *reply = call("POST", QStringLiteral("/v1/auth/login/%1/deny").arg(m_loginId));
    connect(reply, &QNetworkReply::finished, reply, &QObject::deleteLater);
    clearRequest();
}

void LoginApprover::dismiss() { clearRequest(); }

void LoginApprover::setAccount(const QString &user, const QString &message)
{
    m_accountUser = user;
    m_accountMessage = message;
    emit accountChanged();
}

void LoginApprover::loadAccount()
{
    if (!m_ws || m_ws->serverUrl().isEmpty() || m_ws->bearerToken().isEmpty()) {
        setAccount(QString(), tr("Connect a server first."));
        return;
    }
    auto *reply = call("GET", QStringLiteral("/v1/auth/account"));
    connect(reply, &QNetworkReply::finished, this, [this, reply] {
        reply->deleteLater();
        const QJsonObject o = QJsonDocument::fromJson(reply->readAll()).object();
        setAccount(statusOf(reply) == 200 ? o.value(QLatin1String("username")).toString() : QString(), QString());
    });
}

bool LoginApprover::passwordAcceptable(const QString &username, const QString &password) const
{
    const auto user = vault::normalizeUsername(username.trimmed());
    return user && vault::passwordOk(password, *user);
}

QString LoginApprover::generatePassword() const
{
    return vault::loginPassphrase(vault::randomBytes(9), bip39::embeddedWordlist());
}

void LoginApprover::saveAccount(const QString &username, const QString &password)
{
    const auto user = vault::normalizeUsername(username.trimmed());
    if (!user) {
        setAccount(m_accountUser, tr("The username only takes letters, digits, dot, dash and underscore (3 to 32)."));
        return;
    }
    if (!vault::passwordOk(password, *user)) {
        setAccount(m_accountUser, tr("At least 16 characters, 6 different, without your username."));
        return;
    }
    if (!m_ws || m_ws->vaultKeyBytes().size() != 32)
        return;
    const QByteArray salt = vault::randomBytes(16);
    const QString recovery = vault::loginRecoveryKey(m_ws->vaultKeyBytes());
    const vault::LoginKdf kdf;
    stretchAsync(this, password, salt, kdf, [this, user = *user, salt, recovery, kdf](const QString &authKey) {
        if (authKey.isEmpty() || !m_ws)
            return;
        const QJsonObject body{
            { QStringLiteral("username"), user },
            { QStringLiteral("salt"), b64url(salt) },
            { QStringLiteral("kdf"), QJsonObject{ { QStringLiteral("alg"), kdf.alg }, { QStringLiteral("m"), kdf.m },
                                                  { QStringLiteral("t"), kdf.t }, { QStringLiteral("p"), kdf.p } } },
            { QStringLiteral("auth_key"), authKey },
            { QStringLiteral("recovery_key"), recovery },
        };
        auto *reply = call("PUT", QStringLiteral("/v1/auth/account"), compact(body), "application/json");
        connect(reply, &QNetworkReply::finished, this, [this, reply, user] {
            reply->deleteLater();
            if (statusOf(reply) == 204)
                setAccount(user, tr("Saved."));
            else
                setAccount(m_accountUser, tr("Could not save. Try again."));
        });
    });
}

void LoginApprover::turnOffAccount()
{
    if (!m_ws)
        return;
    auto *reply = call("DELETE", QStringLiteral("/v1/auth/account"));
    connect(reply, &QNetworkReply::finished, this, [this, reply] {
        reply->deleteLater();
        if (statusOf(reply) == 204)
            setAccount(QString(), QString());
    });
}

} // namespace pkm

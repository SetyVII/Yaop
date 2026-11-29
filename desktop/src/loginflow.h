#pragma once

// Username + password sign-in (spec/auth.md) over /v1/auth.
//   LoginFlow     — this desktop signs in: Argon2id here, an enrolled device approves and sends
//                   the VK sealed (pairing construction), or the typed phrase replaces the
//                   approval. The password never leaves the machine.
//   LoginApprover — "is it you?" for another device's sign-in (the stream's login_request),
//                   and Settings › password sign-in (create, change, turn off).

#include <QNetworkAccessManager>
#include <QObject>
#include <QTimer>

#include <functional>

namespace pkm {

class Workspace;

class LoginFlow : public QObject {
    Q_OBJECT
    // idle | deriving | waiting | compare | done | failed
    Q_PROPERTY(QString state READ state NOTIFY stateChanged)
    Q_PROPERTY(QString code READ code NOTIFY stateChanged)
    Q_PROPERTY(QString error READ error NOTIFY stateChanged)
public:
    explicit LoginFlow(QObject *parent = nullptr);

    QString state() const { return m_state; }
    QString code() const { return m_code; }
    QString error() const { return m_error; }

    // phrase empty = wait for an enrolled device; otherwise sign in with the 24 words.
    Q_INVOKABLE void start(const QString &serverUrl, const QString &username, const QString &password,
                           const QString &phrase = QString());
    Q_INVOKABLE void cancel();

    // Valid when state == "done".
    Q_INVOKABLE QByteArray receivedVk() const { return m_vk; }
    Q_INVOKABLE quint32 receivedEpoch() const { return m_epoch; }
    Q_INVOKABLE QString serverUrl() const { return m_base; }
    Q_INVOKABLE QString token() const { return m_token; }
    Q_INVOKABLE QString deviceId() const { return m_deviceId; }

signals:
    void stateChanged();
    void signedIn();

private:
    void setState(const QString &s, const QString &err = QString());
    void poll();
    void enroll();
    void failFor(int status);

    QNetworkAccessManager m_nam;
    QTimer m_poll;
    QString m_state = QStringLiteral("idle");
    QString m_code;
    QString m_error;
    QString m_base;
    QString m_username;
    QString m_authKey;
    QString m_loginId;
    QByteArray m_priv;
    QByteArray m_shared;
    QByteArray m_vk;
    quint32 m_epoch = 1;
    QString m_token;
    QString m_deviceId;
    int m_ticks = 0;
    int m_generation = 0;
    bool m_busy = false;
};

class LoginApprover : public QObject {
    Q_OBJECT
    Q_PROPERTY(QObject *workspace READ workspaceObject WRITE setWorkspaceObject NOTIFY workspaceChanged)
    // The request on screen: empty loginId = nothing pending.
    Q_PROPERTY(QString loginId READ loginId NOTIFY requestChanged)
    Q_PROPERTY(QString requestName READ requestName NOTIFY requestChanged)
    Q_PROPERTY(QString requestPlatform READ requestPlatform NOTIFY requestChanged)
    Q_PROPERTY(QString code READ code NOTIFY requestChanged)
    Q_PROPERTY(bool busy READ busy NOTIFY requestChanged)
    // Settings: the account's username, empty when password sign-in is off.
    Q_PROPERTY(QString accountUser READ accountUser NOTIFY accountChanged)
    Q_PROPERTY(QString accountMessage READ accountMessage NOTIFY accountChanged)
public:
    explicit LoginApprover(QObject *parent = nullptr);

    QObject *workspaceObject() const;
    void setWorkspaceObject(QObject *ws);
    QString loginId() const { return m_loginId; }
    QString requestName() const { return m_name; }
    QString requestPlatform() const { return m_platform; }
    QString code() const { return m_code; }
    bool busy() const { return m_busy; }
    QString accountUser() const { return m_accountUser; }
    QString accountMessage() const { return m_accountMessage; }

    Q_INVOKABLE void refresh();
    Q_INVOKABLE void review();
    Q_INVOKABLE void approve();
    Q_INVOKABLE void deny();
    Q_INVOKABLE void dismiss();

    Q_INVOKABLE void loadAccount();
    Q_INVOKABLE void saveAccount(const QString &username, const QString &password);
    Q_INVOKABLE void turnOffAccount();
    Q_INVOKABLE QString generatePassword() const;
    Q_INVOKABLE bool passwordAcceptable(const QString &username, const QString &password) const;

signals:
    void workspaceChanged();
    void requestChanged();
    void accountChanged();
    void approved();

private:
    QNetworkReply *call(const QByteArray &method, const QString &path, const QByteArray &body = QByteArray(),
                        const QByteArray &type = QByteArray(), const QByteArray &enrollKey = QByteArray());
    void clearRequest();
    void setAccount(const QString &user, const QString &message);

    QNetworkAccessManager m_nam;
    Workspace *m_ws = nullptr;
    QString m_loginId;
    QString m_name;
    QString m_platform;
    QString m_ephPub;
    QString m_code;
    QByteArray m_shared;
    QStringList m_seen;
    bool m_busy = false;
    QString m_accountUser;
    QString m_accountMessage;
};

} // namespace pkm

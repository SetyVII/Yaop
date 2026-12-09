#include "e2e.h"
#include "onboarding.h"
#include "model.h"
#include "workspace.h"

#include <QCryptographicHash>
#include <QElapsedTimer>
#include <QEventLoop>
#include <QFile>
#include <QJsonArray>
#include <QJsonObject>
#include <QImage>
#include <QDir>
#include <QSettings>
#include <QTimer>

#include <functional>
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace pkm {

std::optional<Object> e2eObjectById(Workspace *ws, const QString &id)
{
    for (const Object &o : ws->e2eAllObjects()) {
        if (o.id == id)
            return o;
    }
    return std::nullopt;
}

// ===========================================================================
// Headless e2e steps (docs/product.md §22.1)
// ===========================================================================
namespace {

constexpr int kE2eTimeoutMs = 120000;

// --e2e-args "key=value;key=value" — values may contain spaces, never ';'.
QHash<QString, QString> parseE2eArgs(const QString &args)
{
    QHash<QString, QString> out;
    for (const QString &pair : args.split(QLatin1Char(';'), Qt::SkipEmptyParts)) {
        const int eq = pair.indexOf(QLatin1Char('='));
        if (eq <= 0)
            continue;
        out.insert(pair.left(eq).trimmed(), pair.mid(eq + 1).trimmed());
    }
    return out;
}

// Runs the event loop while polling `pred`; returns false on timeout.
bool waitUntil(const std::function<bool()> &pred, int timeoutMs)
{
    QElapsedTimer clock;
    clock.start();
    while (!pred()) {
        if (clock.elapsed() > timeoutMs)
            return false;
        QTimer timer;
        QEventLoop loop;
        QObject::connect(&timer, &QTimer::timeout, &loop, &QEventLoop::quit);
        timer.setSingleShot(true);
        timer.start(100);
        loop.exec();
    }
    return true;
}

// A full bi-directional sync round: push pending ops, pull, and settle idle.
bool e2eFullSyncRound(Workspace *ws)
{
    ws->syncNow(); // queued ops drain, then the pull applies
    if (!waitUntil([ws]() { return !ws->syncing(); }, kE2eTimeoutMs))
        return false;
    // A second round picks up anything merged server-side while we pushed.
    ws->syncNow();
    if (!waitUntil([ws]() { return !ws->syncing(); }, kE2eTimeoutMs))
        return false;
    return true;
}

// ---------------------------------------------------------------------------
// Merged-state digest — MUST match mobile SyncE2ETest.mergedStateDigest exactly.
//
//   wire   = canonical wire export sent to the server: `Object::toJson(true)`
//            (mobile `SyncContractCodec.toServerJson`)
//   merged = { block_hlc, deleted_blocks, field_hlc, id, properties, title, type_id }
//            — the fields the merge considers (spec/merge.md "Fixtures") minus the object-level
//            `hlc`, which does NOT converge between devices today (documented SUPUESTO of the
//            e2e digest): the mobile `SyncContractCodec.fromServerJson` stores
//            `HybridLogicalClock.receive(wire.hlc)` — counter+1 with its own node — as the
//            object's hlc (desktop/server keep the merged hlc verbatim). It is per-device clock
//            noise, not merged content; the real ordering metadata lives in field_hlc /
//            block_hlc / deleted_blocks, which ARE hashed verbatim. On purpose EXCLUDED as
//            well: revision, updated_at, sync_status, sync_error, incarnation, trashed_at,
//            created_at, content, title_runs, links, property_links — per-device/server fields
//            or derived shadows that would make two equivalent merged states hash differently.
//   digest = sha256(canonical_json(merged)) as lowercase hex
//
// canonical_json: object keys sorted lexicographically; arrays keep their order (blocks
// travel in merged order and no block renumbering happens: ordered-list `number` is part
// of the merged block content); strings escape only ", \\, \n, \r, \t and \u00xx for the
// remaining control chars; numbers print as a plain integer when integral and < 2^53,
// otherwise "%.17g" (Locale US).
// ---------------------------------------------------------------------------
void e2eCanonicalString(QString &out, const QString &s)
{
    out += QLatin1Char('"');
    for (const QChar &c : s) {
        if (c == QLatin1Char('"'))
            out += QStringLiteral("\\\"");
        else if (c == QLatin1Char('\\'))
            out += QStringLiteral("\\\\");
        else if (c == QLatin1Char('\n'))
            out += QStringLiteral("\\n");
        else if (c == QLatin1Char('\r'))
            out += QStringLiteral("\\r");
        else if (c == QLatin1Char('\t'))
            out += QStringLiteral("\\t");
        else if (c.unicode() < 0x20)
            out += QStringLiteral("\\u%1").arg(int(c.unicode()), 2, 16, QChar::fromLatin1('0'));
        else
            out += c;
    }
    out += QLatin1Char('"');
}

void e2eCanonicalNumber(QString &out, double d)
{
    const double kMaxSafeInteger = 9007199254740992.0; // 2^53
    if (!std::isfinite(d) || d != std::floor(d) || std::fabs(d) >= kMaxSafeInteger) {
        char buf[40];
        std::snprintf(buf, sizeof(buf), "%.17g", d);
        out += QString::fromLatin1(buf);
    } else {
        out += QString::number(static_cast<qint64>(d));
    }
}

void e2eCanonicalAppend(QString &out, const QJsonValue &v)
{
    if (v.isObject()) {
        out += QLatin1Char('{');
        QStringList keys = v.toObject().keys();
        std::sort(keys.begin(), keys.end());
        for (int i = 0; i < keys.size(); ++i) {
            if (i > 0)
                out += QLatin1Char(',');
            e2eCanonicalString(out, keys.at(i));
            out += QLatin1Char(':');
            e2eCanonicalAppend(out, v.toObject().value(keys.at(i)));
        }
        out += QLatin1Char('}');
    } else if (v.isArray()) {
        out += QLatin1Char('[');
        const QJsonArray arr = v.toArray();
        for (int i = 0; i < arr.size(); ++i) {
            if (i > 0)
                out += QLatin1Char(',');
            e2eCanonicalAppend(out, arr.at(i));
        }
        out += QLatin1Char(']');
    } else if (v.isString()) {
        e2eCanonicalString(out, v.toString());
    } else if (v.isDouble()) {
        e2eCanonicalNumber(out, v.toDouble());
    } else if (v.isBool()) {
        out += v.toBool() ? QStringLiteral("true") : QStringLiteral("false");
    } else {
        out += QStringLiteral("null"); // null and undefined
    }
}

// Canonical merged-equivalent subset of the wire export (no hlc: see the note above).
// Returns the canonical bytes AND the object's wire hlc for the audit trail.
QPair<QByteArray, QString> e2eMergedCanonical(const Object &object)
{
    const QJsonObject wire = object.toJson(true);
    QJsonObject merged;
    merged.insert(QStringLiteral("block_hlc"), wire.value(QLatin1String("block_hlc")).toObject());
    merged.insert(QStringLiteral("deleted_blocks"),
                  wire.value(QLatin1String("deleted_blocks")).toObject());
    merged.insert(QStringLiteral("field_hlc"), wire.value(QLatin1String("field_hlc")).toObject());
    merged.insert(QStringLiteral("id"), wire.value(QLatin1String("id")).toString());
    merged.insert(QStringLiteral("properties"), wire.value(QLatin1String("properties")).toObject());
    merged.insert(QStringLiteral("title"), wire.value(QLatin1String("title")).toString());
    merged.insert(QStringLiteral("type_id"), wire.value(QLatin1String("type_id")).toString());

    QString canonical;
    e2eCanonicalAppend(canonical, QJsonValue(merged));
    return { canonical.toUtf8(), wire.value(QLatin1String("hlc")).toString() };
}

QString e2eMergedStateDigest(const QByteArray &canonical)
{
    return QString::fromLatin1(QCryptographicHash::hash(canonical,
                                                        QCryptographicHash::Sha256).toHex());
}

int e2ePullAssert(Workspace *ws, const QHash<QString, QString> &args)
{
    if (!e2eFullSyncRound(ws)) {
        std::printf("E2E FAIL pull-assert: sync round did not settle in %d ms\n", kE2eTimeoutMs);
        return 4;
    }
    for (auto it = args.constBegin(); it != args.constEnd(); ++it) {
        const QString id = it.key();
        const QString wantTitle = it.value();
        const bool found = waitUntil([ws, id, wantTitle]() {
            const auto obj = e2eObjectById(ws, id);
            if (!obj)
                return false;
            return wantTitle.isEmpty() || plainTitleFor(*obj) == wantTitle;
        }, kE2eTimeoutMs);
        if (!found) {
            const auto obj = e2eObjectById(ws, id);
            std::printf("E2E FAIL pull-assert: %s not received (title %s)\n",
                        qPrintable(id), obj ? qPrintable(plainTitleFor(*obj)) : "<missing>");
            return 5;
        }
        std::printf("E2ESTEP pull-assert ok %s\n", qPrintable(id));
    }
    return 0;
}

int e2eEdit(Workspace *ws, const QHash<QString, QString> &args)
{
    const QString id = args.value(QStringLiteral("id"));
    if (id.isEmpty()) {
        std::printf("E2E FAIL edit: --e2e-args needs id=<objectId>\n");
        return 2;
    }
    if (!waitUntil([ws, id]() { return e2eObjectById(ws, id).has_value(); }, kE2eTimeoutMs)) {
        std::printf("E2E FAIL edit: object %s not present\n", qPrintable(id));
        return 4;
    }

    Object obj = *e2eObjectById(ws, id);
    const QString title = args.value(QStringLiteral("title"));
    if (!title.isEmpty())
        obj.title = title;
    const QString text = args.value(QStringLiteral("text"));
    const QString mention = args.value(QStringLiteral("mention"));
    if (!text.isEmpty()) {
        QVector<Run> runs;
        Run run;
        run.text = text;
        runs.append(run);
        const int at = mention.indexOf(QLatin1Char('='));
        if (at > 0) { // mention=<objectId>:<label> — the appended block carries an inline mention
            Run m;
            m.text = mention.mid(at + 1);
            m.objectId = mention.left(at);
            runs.append(m);
        }
        obj.blocks.append(Block::makeParagraph(newUuid(), runs));
    }
    ws->saveObject(obj);

    // Push the edit and pull the merged result back.
    if (!waitUntil([ws]() { return !ws->syncing(); }, kE2eTimeoutMs) || !e2eFullSyncRound(ws)) {
        std::printf("E2E FAIL edit: sync round did not settle in %d ms\n", kE2eTimeoutMs);
        return 4;
    }
    if (!waitUntil([ws]() { return ws->pendingCount() == 0; }, kE2eTimeoutMs)) {
        std::printf("E2E FAIL edit: %d ops never reached the server\n", ws->pendingCount());
        return 5;
    }
    // One more round so the merged object from the server is applied locally.
    if (!e2eFullSyncRound(ws)) {
        std::printf("E2E FAIL edit: final pull did not settle\n");
        return 6;
    }
    std::printf("E2ESTEP edit ok %s\n", qPrintable(id));
    return 0;
}

int e2eDigest(Workspace *ws, const QString &outPath)
{
    if (outPath.isEmpty()) {
        std::printf("E2E FAIL digest: --e2e-out <path> required\n");
        return 2;
    }
    QList<Object> objects;
    for (const Object &o : ws->e2eAllObjects()) {
        if (o.trashedAt.isEmpty())
            objects.append(o);
    }
    std::sort(objects.begin(), objects.end(),
              [](const Object &a, const Object &b) { return a.id < b.id; });
    QFile f(outPath);
    if (!f.open(QIODevice::WriteOnly | QIODevice::Truncate)) {
        std::printf("E2E FAIL digest: cannot write %s\n", qPrintable(outPath));
        return 3;
    }
    // Audit trail for diffs (tools/doc-diff.sh on the .wire files): "<id>\t<hlc>\t<canonical>".
    QFile wf(outPath + QStringLiteral(".wire"));
    const bool hasWire = wf.open(QIODevice::WriteOnly | QIODevice::Truncate);
    for (const Object &o : objects) {
        const auto canon = e2eMergedCanonical(o);
        f.write(QStringLiteral("E2EDIGEST %1 %2\n")
                    .arg(o.id, e2eMergedStateDigest(canon.first)).toUtf8());
        if (hasWire)
            wf.write(o.id.toUtf8() + QByteArrayLiteral("\t") + canon.second.toUtf8() +
                     QByteArrayLiteral("\t") + canon.first + QByteArrayLiteral("\n"));
    }
    f.write(QStringLiteral("E2EDIGEST_COUNT %1\n").arg(objects.size()).toUtf8());
    f.close();
    wf.close();
    std::printf("E2ESTEP digest %d objects %s\n", int(objects.size()), qPrintable(outPath));
    return 0;
}

} // namespace

// Pairing steps : the harness plays the human who compares the 6 digits.
//   pair-host   writes the QR JSON to <out>, waits for the guest, writes the code to <out>.code,
//               approves and prints the sha256 of the transferred VK.
//   pair-guest  qrfile=<path>: joins, writes its code to <out>, waits for the VK, prints sha256.
int e2ePairHost(Workspace *ws, const QString &outPath)
{
    PairingFlow flow;
    flow.setServerUrl(QSettings().value(QStringLiteral("server/url")).toString());
    flow.setWorkspaceObject(ws);
    flow.hostStart();
    if (!waitUntil([&flow]() { return flow.state() == QLatin1String("waiting") || flow.state() == QLatin1String("failed"); }, 15000)
        || flow.state() == QLatin1String("failed")) {
        std::printf("E2E FAIL pair-host: could not open the pairing (%s)\n", qPrintable(flow.error()));
        return 4;
    }
    QFile(outPath).open(QIODevice::WriteOnly);
    { QFile f(outPath); if (f.open(QIODevice::WriteOnly | QIODevice::Truncate)) f.write(flow.qrPayload().toUtf8()); }
    if (!waitUntil([&flow]() { return flow.state() == QLatin1String("compare") || flow.state() == QLatin1String("failed"); }, 120000)
        || flow.state() != QLatin1String("compare")) {
        std::printf("E2E FAIL pair-host: no guest answered\n");
        return 5;
    }
    { QFile f(outPath + QStringLiteral(".code")); if (f.open(QIODevice::WriteOnly | QIODevice::Truncate)) f.write(flow.code().toUtf8()); }
    flow.hostApprove();
    if (!waitUntil([&flow]() { return flow.state() != QLatin1String("sending"); }, 15000)
        || flow.state() != QLatin1String("done")) {
        std::printf("E2E FAIL pair-host: transfer failed (%s)\n", qPrintable(flow.error()));
        return 6;
    }
    std::printf("E2ESTEP pair-host ok code=%s vk_sha256=%s\n", qPrintable(flow.code()),
                qPrintable(QString::fromLatin1(QCryptographicHash::hash(ws->vaultKeyBytes(), QCryptographicHash::Sha256).toHex())));
    return 0;
}

int e2ePairGuest(const QHash<QString, QString> &args, const QString &outPath)
{
    QFile qrFile(args.value(QStringLiteral("qrfile")));
    if (!qrFile.open(QIODevice::ReadOnly)) {
        std::printf("E2E FAIL pair-guest: needs qrfile=<path>\n");
        return 2;
    }
    PairingFlow flow;
    flow.guestStart(QString::fromUtf8(qrFile.readAll()));
    if (!waitUntil([&flow]() { return flow.state() == QLatin1String("compare") || flow.state() == QLatin1String("failed"); }, 15000)
        || flow.state() != QLatin1String("compare")) {
        std::printf("E2E FAIL pair-guest: could not join (%s)\n", qPrintable(flow.error()));
        return 4;
    }
    { QFile f(outPath); if (f.open(QIODevice::WriteOnly | QIODevice::Truncate)) f.write(flow.code().toUtf8()); }
    if (!waitUntil([&flow]() { return flow.state() == QLatin1String("done") || flow.state() == QLatin1String("failed"); }, 120000)
        || flow.state() != QLatin1String("done")) {
        std::printf("E2E FAIL pair-guest: no VK received (%s)\n", qPrintable(flow.error()));
        return 5;
    }
    std::printf("E2ESTEP pair-guest ok code=%s epoch=%u vk_sha256=%s\n", qPrintable(flow.code()),
                unsigned(flow.receivedEpoch()),
                qPrintable(QString::fromLatin1(QCryptographicHash::hash(flow.receivedVk(), QCryptographicHash::Sha256).toHex())));
    return 0;
}

// backup-roundtrip: seed a note + an image, export a .yaop, restore it over the same vault
// (merge must be idempotent: no object changes, nothing lost) and make sure a corrupted copy
// is refused. Needs no server. args: file=<path.yaop>
int e2eBackupRoundtrip(Workspace *ws, const QHash<QString, QString> &args)
{
    const QString file = args.value(QStringLiteral("file"),
                                    QDir::tempPath() + QStringLiteral("/yaop-e2e.yaop"));
    const QString id = ws->createObject(QStringLiteral("note"), QStringLiteral("Backup roundtrip"));
    QImage img(64, 64, QImage::Format_RGB32);
    img.fill(QColor("#335577"));
    const QString png = QDir::tempPath() + QStringLiteral("/yaop-e2e-backup.png");
    img.save(png, "PNG");
    const QString assetId = ws->importFileAsAsset(png);
    auto digest = [&]() {
        QStringList d;
        for (const Object &o : ws->e2eAllObjects()) {
            const auto canon = e2eMergedCanonical(o);
            d << o.id + QLatin1Char(' ') + e2eMergedStateDigest(canon.first);
        }
        d.sort();
        return d.join(QLatin1Char('\n'));
    };
    const QString before = digest();
    const QString out = ws->exportBackup(file);
    if (!out.startsWith(QLatin1String("ok"))) {
        std::printf("E2E FAIL backup-roundtrip: export: %s\n", qPrintable(out));
        return 3;
    }
    const QString back = ws->restoreBackup(file);
    if (!back.startsWith(QLatin1String("ok")) || digest() != before || assetId.isEmpty()
        || !ws->hasAssetFile(assetId) || id.isEmpty()) {
        std::printf("E2E FAIL backup-roundtrip: restore: %s (digest %s)\n", qPrintable(back),
                    digest() == before ? "same" : "CHANGED");
        return 3;
    }
    QFile f(file);
    f.open(QIODevice::ReadWrite);
    f.seek(f.size() / 2);
    char c = 0;
    f.getChar(&c);
    f.seek(f.size() / 2);
    f.putChar(char(c ^ 0xff));
    f.close();
    if (ws->restoreBackup(file).startsWith(QLatin1String("ok"))) {
        std::printf("E2E FAIL backup-roundtrip: corrupted backup was accepted\n");
        return 3;
    }
    std::printf("E2ESTEP backup-roundtrip ok export=[%s] restore=[%s]\n", qPrintable(out), qPrintable(back));
    return 0;
}

// restore-backup: restores a .yaop (or legacy .facultas) file into this vault and prints the
// result plus how many objects of each type the vault holds afterwards. args: file=<path>
int e2eRestoreBackup(Workspace *ws, const QHash<QString, QString> &args)
{
    const QString out = ws->restoreBackup(args.value(QStringLiteral("file")));
    QMap<QString, int> byType;
    for (const Object &o : ws->e2eAllObjects())
        ++byType[o.typeId];
    QStringList counts;
    for (auto it = byType.constBegin(); it != byType.constEnd(); ++it)
        counts << QStringLiteral("%1=%2").arg(it.key()).arg(it.value());
    std::printf("E2ESTEP restore-backup %s [%s] types=%d\n", qPrintable(out), qPrintable(counts.join(' ')),
                int(ws->allTypes().size()));
    return out.startsWith(QLatin1String("ok")) ? 0 : 3;
}

// media-wire-ids: prints the blind wire id of every media object (to ask the server about its bytes)
int e2eMediaWireIds(Workspace *ws)
{
    for (const Object &o : ws->e2eAllObjects())
        if (o.id.startsWith(QLatin1String("media_")))
            std::printf("MEDIAWIRE %s\n", qPrintable(ws->e2eBlindId(o.id)));
    return 0;
}

int runE2eStep(Workspace *ws, const QString &step, const QString &args, const QString &outPath)
{
    if (step == QLatin1String("pair-host"))
        return e2ePairHost(ws, outPath);
    if (step == QLatin1String("pair-guest"))
        return e2ePairGuest(parseE2eArgs(args), outPath);
    // initialize() already ran a first sync+live connect; steps take it from here.
    if (step == QLatin1String("pull-assert"))
        return e2ePullAssert(ws, parseE2eArgs(args));
    if (step == QLatin1String("edit"))
        return e2eEdit(ws, parseE2eArgs(args));
    if (step == QLatin1String("digest"))
        return e2eDigest(ws, outPath);
    if (step == QLatin1String("media-wire-ids"))
        return e2eMediaWireIds(ws);
    if (step == QLatin1String("backup-roundtrip"))
        return e2eBackupRoundtrip(ws, parseE2eArgs(args));
    if (step == QLatin1String("restore-backup"))
        return e2eRestoreBackup(ws, parseE2eArgs(args));
    std::printf("E2E FAIL: unknown --e2e step %s (pull-assert|edit|digest|backup-roundtrip|restore-backup|pair-host|pair-guest)\n", qPrintable(step));
    return 2;
}

} // namespace pkm

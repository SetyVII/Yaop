#include "searchindex.h"

#include <sqlite3.h>

#include <QDebug>
#include <QHash>
#include <QSet>

#include <algorithm>
#include <cstring>

namespace pkm::search {

namespace {

QString columnText(sqlite3_stmt *st, int col)
{
    const char *raw = reinterpret_cast<const char *>(sqlite3_column_text(st, col));
    if (!raw)
        return {};
    return QString::fromUtf8(raw, int(sqlite3_column_bytes(st, col)));
}

// Weighted score from FTS4 matchinfo('pcx'): higher weight for title (col 1) > body (col 2) > props (col 3).
// Returns negative score so lower rank sorts first (matching FTS5 bm25 convention).
double fts4Rank(const void *blob, int bytes)
{
    if (!blob || bytes < int(2 * sizeof(quint32)))
        return 0.0;
    const auto *v = reinterpret_cast<const quint32 *>(blob);
    const quint32 phrases = v[0];
    const quint32 cols = v[1];
    if (cols < 4 || quint64(bytes) < (2 + quint64(phrases) * cols * 3) * sizeof(quint32))
        return 0.0;
    static constexpr double kWeights[4] = { 0.0, 10.0, 3.0, 1.0 };
    double score = 0.0;
    for (quint32 p = 0; p < phrases; ++p) {
        for (quint32 c = 1; c < 4 && c < cols; ++c) {
            const quint32 hitsThisRow = v[2 + (p * cols + c) * 3];
            if (hitsThisRow > 0)
                score += kWeights[c] * double(std::min<quint32>(hitsThisRow, 5));
        }
    }
    return -score;
}

} // namespace

bool fts5Available(sqlite3 *db)
{
    sqlite3_stmt *stmt = nullptr;
    if (sqlite3_prepare_v2(db, "CREATE VIRTUAL TABLE fts5_probe USING fts5(x)", -1, &stmt,
                           nullptr)
        != SQLITE_OK)
        return false;
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    sqlite3_exec(db, "DROP TABLE IF EXISTS fts5_probe", nullptr, nullptr, nullptr);
    return rc == SQLITE_DONE;
}

bool fts4Available(sqlite3 *db)
{
    sqlite3_stmt *stmt = nullptr;
    if (sqlite3_prepare_v2(
            db,
            "CREATE VIRTUAL TABLE fts4_probe USING fts4(x, tokenize=unicode61 'remove_diacritics=2')",
            -1, &stmt, nullptr)
        != SQLITE_OK)
        return false;
    const int rc = sqlite3_step(stmt);
    sqlite3_finalize(stmt);
    sqlite3_exec(db, "DROP TABLE IF EXISTS fts4_probe", nullptr, nullptr, nullptr);
    return rc == SQLITE_DONE;
}

QStringList tokens(const QString &text)
{
    // unicode61 + remove_diacritics(2): NFKD fold, drop combining marks,
    // lowercase, split on non letter/number codepoints ('_' included).
    QStringList out;
    QString cur;
    const QString norm = text.normalized(QString::NormalizationForm_KD);
    for (const QChar &ch : norm) {
        const QChar::Category c = ch.category();
        if (c == QChar::Mark_NonSpacing || c == QChar::Mark_Enclosing)
            continue; // diacritics out (remove_diacritics 2)
        if (ch.isLetterOrNumber() || ch == QLatin1Char('_')) {
            cur += ch.toLower();
        } else if (!cur.isEmpty()) {
            out.append(cur);
            cur.clear();
        }
    }
    if (!cur.isEmpty())
        out.append(cur);
    return out;
}

bool ensureSchema(sqlite3 *db, Backend *backend)
{
    char *err = nullptr;
    Backend chosen = Backend::Fallback;
    if (fts5Available(db)) {
        chosen = Backend::Fts5;
        sqlite3_exec(db,
                     "CREATE VIRTUAL TABLE IF NOT EXISTS objects_fts USING fts5("
                     " object_id UNINDEXED, title, body, props,"
                     " tokenize = 'unicode61 remove_diacritics 2')",
                     nullptr, nullptr, &err);
    } else if (fts4Available(db)) {
        chosen = Backend::Fts4;
        sqlite3_exec(db,
                     "CREATE VIRTUAL TABLE IF NOT EXISTS objects_fts4 USING fts4("
                     " object_id, title, body, props, notindexed=object_id,"
                     " prefix='2,3', tokenize=unicode61 'remove_diacritics=2')",
                     nullptr, nullptr, &err);
    } else {
        sqlite3_exec(db,
                     "CREATE TABLE IF NOT EXISTS search_tokens ("
                     " token TEXT NOT NULL, object_id TEXT NOT NULL, field INTEGER NOT NULL,"
                     " PRIMARY KEY (token, object_id, field)) WITHOUT ROWID",
                     nullptr, nullptr, &err);
    }
    if (err) {
        qWarning("search: create index schema failed: %s", err);
        sqlite3_free(err);
        err = nullptr;
    }
    sqlite3_exec(db,
                 "CREATE TABLE IF NOT EXISTS backlinks ("
                 " src TEXT NOT NULL, dst TEXT NOT NULL, block_id TEXT NOT NULL,"
                 " PRIMARY KEY (dst, src, block_id)) WITHOUT ROWID",
                 nullptr, nullptr, &err);
    // Every save deletes this object's old rows first: without these indexes each delete scanned
    // the whole table, so saving got slower as the vault grew (O(n) per save).
    sqlite3_exec(db,
                 "CREATE INDEX IF NOT EXISTS backlinks_src ON backlinks(src);"
                 "CREATE TABLE IF NOT EXISTS objects_fts_rowid (object_id TEXT PRIMARY KEY, rid INTEGER NOT NULL)",
                 nullptr, nullptr, nullptr);
    if (chosen == Backend::Fallback)
        sqlite3_exec(db,
                     "CREATE INDEX IF NOT EXISTS search_tokens_obj_tok ON search_tokens(object_id, token);"
                     "CREATE INDEX IF NOT EXISTS search_tokens_field_tok ON search_tokens(field, token, object_id);",
                     nullptr, nullptr, nullptr);
    if (err) {
        qWarning("search: create backlinks schema failed: %s", err);
        sqlite3_free(err);
    }
    if (backend)
        *backend = chosen;
    return true;
}

// FTS5/FTS4 cannot index their unindexed object_id, so deleting by it scans the whole table.
// We keep object_id -> rowid/docid next to it and delete by rowid/docid in O(1).
static void deleteFtsRow(sqlite3 *db, const QByteArray &id, Backend backend)
{
    sqlite3_stmt *st = nullptr;
    sqlite3_int64 rid = -1;
    if (sqlite3_prepare_v2(db, "SELECT rid FROM objects_fts_rowid WHERE object_id = ?", -1, &st, nullptr) == SQLITE_OK) {
        sqlite3_bind_text(st, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        if (sqlite3_step(st) == SQLITE_ROW)
            rid = sqlite3_column_int64(st, 0);
    }
    sqlite3_finalize(st);
    st = nullptr;
    const char *sql = nullptr;
    if (backend == Backend::Fts5) {
        sql = rid >= 0 ? "DELETE FROM objects_fts WHERE rowid = ?" : "DELETE FROM objects_fts WHERE object_id = ?";
    } else {
        sql = rid >= 0 ? "DELETE FROM objects_fts4 WHERE docid = ?" : "DELETE FROM objects_fts4 WHERE object_id = ?";
    }
    if (sqlite3_prepare_v2(db, sql, -1, &st, nullptr) == SQLITE_OK) {
        if (rid >= 0)
            sqlite3_bind_int64(st, 1, rid);
        else
            sqlite3_bind_text(st, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_step(st);
    }
    sqlite3_finalize(st);
    st = nullptr;
    if (sqlite3_prepare_v2(db, "DELETE FROM objects_fts_rowid WHERE object_id = ?", -1, &st, nullptr) == SQLITE_OK) {
        sqlite3_bind_text(st, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_step(st);
    }
    sqlite3_finalize(st);
}

static void rememberFtsRow(sqlite3 *db, const QByteArray &id, sqlite3_int64 rid)
{
    sqlite3_stmt *st = nullptr;
    if (sqlite3_prepare_v2(db, "INSERT OR REPLACE INTO objects_fts_rowid (object_id, rid) VALUES (?, ?)", -1, &st, nullptr) == SQLITE_OK) {
        sqlite3_bind_text(st, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_bind_int64(st, 2, rid);
        sqlite3_step(st);
    }
    sqlite3_finalize(st);
}

bool indexObject(sqlite3 *db, const Doc &doc, const QVector<LinkRef> &links, Backend backend)
{
    struct Scoped {
        sqlite3_stmt *s = nullptr;
        ~Scoped()
        {
            if (s)
                sqlite3_finalize(s);
        }
    } del, ins, delBl, insBl;

    const QByteArray id = doc.objectId.toUtf8();
    const QByteArray title = doc.title.toUtf8();
    const QByteArray body = doc.body.toUtf8();
    const QByteArray props = doc.props.toUtf8();

    if (backend == Backend::Fts5 || backend == Backend::Fts4) {
        deleteFtsRow(db, id, backend);
        const char *insertSql = (backend == Backend::Fts5)
            ? "INSERT INTO objects_fts (object_id, title, body, props) VALUES (?, ?, ?, ?)"
            : "INSERT INTO objects_fts4 (object_id, title, body, props) VALUES (?, ?, ?, ?)";
        if (sqlite3_prepare_v2(db, insertSql, -1, &ins.s, nullptr) != SQLITE_OK)
            return false;
        sqlite3_bind_text(ins.s, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_bind_text(ins.s, 2, title.constData(), int(title.size()), SQLITE_TRANSIENT);
        sqlite3_bind_text(ins.s, 3, body.constData(), int(body.size()), SQLITE_TRANSIENT);
        sqlite3_bind_text(ins.s, 4, props.constData(), int(props.size()), SQLITE_TRANSIENT);
        sqlite3_step(ins.s);
        rememberFtsRow(db, id, sqlite3_last_insert_rowid(db));
    } else {
        if (sqlite3_prepare_v2(db, "DELETE FROM search_tokens WHERE object_id = ?", -1, &del.s,
                               nullptr)
                != SQLITE_OK)
            return false;
        sqlite3_bind_text(del.s, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_step(del.s);
        if (sqlite3_prepare_v2(db,
                                "INSERT OR IGNORE INTO search_tokens (token, object_id, field) "
                                "VALUES (?, ?, ?)",
                                -1, &ins.s, nullptr)
            != SQLITE_OK)
            return false;
        // field: 0 title (best), 1 body, 2 props
        const QPair<QString, int> fields[] = { { doc.title, 0 }, { doc.body, 1 },
                                               { doc.props, 2 } };
        for (const auto &f : fields) {
            for (const QString &tok : tokens(f.first)) {
                const QByteArray tk = tok.toUtf8();
                sqlite3_reset(ins.s);
                sqlite3_clear_bindings(ins.s);
                sqlite3_bind_text(ins.s, 1, tk.constData(), int(tk.size()), SQLITE_TRANSIENT);
                sqlite3_bind_text(ins.s, 2, id.constData(), int(id.size()), SQLITE_TRANSIENT);
                sqlite3_bind_int(ins.s, 3, f.second);
                sqlite3_step(ins.s);
            }
        }
    }

    // Outgoing references of this saved object (spec §4.5).
    if (sqlite3_prepare_v2(db, "DELETE FROM backlinks WHERE src = ?", -1, &delBl.s, nullptr)
            != SQLITE_OK)
        return false;
    sqlite3_bind_text(delBl.s, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
    sqlite3_step(delBl.s);
    if (sqlite3_prepare_v2(db, "INSERT OR IGNORE INTO backlinks (src, dst, block_id) VALUES (?, ?, ?)",
                           -1, &insBl.s, nullptr)
        != SQLITE_OK)
        return false;
    for (const LinkRef &r : links) {
        if (r.dst.isEmpty())
            continue;
        sqlite3_reset(insBl.s);
        sqlite3_clear_bindings(insBl.s);
        const QByteArray dst = r.dst.toUtf8();
        const QByteArray blk = r.blockId.toUtf8();
        sqlite3_bind_text(insBl.s, 1, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_bind_text(insBl.s, 2, dst.constData(), int(dst.size()), SQLITE_TRANSIENT);
        sqlite3_bind_text(insBl.s, 3, blk.constData(), int(blk.size()), SQLITE_TRANSIENT);
        sqlite3_step(insBl.s);
    }
    return true;
}

bool unindexObject(sqlite3 *db, const QString &objectId, Backend backend)
{
    const QByteArray id = objectId.toUtf8();
    auto run = [&id](sqlite3 *db2, const char *sql, int binds) {
        sqlite3_stmt *st = nullptr;
        if (sqlite3_prepare_v2(db2, sql, -1, &st, nullptr) != SQLITE_OK)
            return;
        for (int i = 1; i <= binds; ++i)
            sqlite3_bind_text(st, i, id.constData(), int(id.size()), SQLITE_TRANSIENT);
        sqlite3_step(st);
        sqlite3_finalize(st);
    };
    if (backend == Backend::Fts5 || backend == Backend::Fts4)
        deleteFtsRow(db, id, backend);
    else
        run(db, "DELETE FROM search_tokens WHERE object_id = ?", 1);
    // only the outgoing references die with the object; rows pointing AT it
    // belong to their own sources (removed when those are re-saved or dropped)
    run(db, "DELETE FROM backlinks WHERE src = ?", 1);
    return true;
}

QList<Hit> query(sqlite3 *db, const QString &query_, int limit, Backend backend)
{
    QList<Hit> out;
    const QStringList terms = tokens(query_);
    if (terms.isEmpty() || limit <= 0)
        return out;

    if (backend == Backend::Fts5) {
        // Terms are quoted against FTS5 syntax; the last one matches as a
        // prefix (incremental search while typing).
        QString match;
        for (int i = 0; i < terms.size(); ++i) {
            if (i > 0)
                match += QLatin1Char(' ');
            QString t = terms.at(i);
            t.replace(QLatin1Char('"'), QStringLiteral("\"\""));
            match += QLatin1Char('"') + t + QLatin1Char('"');
            if (i == terms.size() - 1)
                match += QLatin1Char('*');
        }
        sqlite3_stmt *st = nullptr;
        if (sqlite3_prepare_v2(db,
                                "SELECT object_id, bm25(objects_fts, 10.0, 3.0, 1.0) "
                                "FROM objects_fts WHERE objects_fts MATCH ? "
                                "ORDER BY bm25(objects_fts, 10.0, 3.0, 1.0), object_id LIMIT ?",
                                -1, &st, nullptr)
            != SQLITE_OK)
            return out;
        const QByteArray m = match.toUtf8();
        sqlite3_bind_text(st, 1, m.constData(), int(m.size()), SQLITE_TRANSIENT);
        sqlite3_bind_int(st, 2, limit);
        while (sqlite3_step(st) == SQLITE_ROW) {
            Hit h;
            h.objectId = columnText(st, 0);
            h.rank = sqlite3_column_double(st, 1);
            if (!h.objectId.isEmpty())
                out.append(h);
        }
        sqlite3_finalize(st);
        return out;
    }

    if (backend == Backend::Fts4) {
        // FTS4: tokens() produces strictly [alnum/_], so bare tokens + trailing '*' are syntax-safe.
        QString match;
        for (int i = 0; i < terms.size(); ++i) {
            if (i > 0)
                match += QLatin1Char(' ');
            match += terms.at(i);
            if (i == terms.size() - 1)
                match += QLatin1Char('*');
        }
        const int scanLimit = std::max(limit * 8, 500);
        sqlite3_stmt *st = nullptr;
        if (sqlite3_prepare_v2(db,
                                "SELECT object_id, matchinfo(objects_fts4, 'pcx') "
                                "FROM objects_fts4 WHERE objects_fts4 MATCH ? LIMIT ?",
                                -1, &st, nullptr)
            != SQLITE_OK)
            return out;
        const QByteArray m = match.toUtf8();
        sqlite3_bind_text(st, 1, m.constData(), int(m.size()), SQLITE_TRANSIENT);
        sqlite3_bind_int(st, 2, scanLimit);
        QList<Hit> hits;
        while (sqlite3_step(st) == SQLITE_ROW) {
            Hit h;
            h.objectId = columnText(st, 0);
            if (h.objectId.isEmpty())
                continue;
            h.rank = fts4Rank(sqlite3_column_blob(st, 1), sqlite3_column_bytes(st, 1));
            hits.append(h);
        }
        sqlite3_finalize(st);
        std::sort(hits.begin(), hits.end(), [](const Hit &x, const Hit &y) {
            if (x.rank != y.rank)
                return x.rank < y.rank;
            return x.objectId < y.objectId;
        });
        for (int i = 0; i < hits.size() && i < limit; ++i)
            out.append(hits.at(i));
        return out;
    }

    // Fallback: AND over terms, prefix on the last; ranked by best field (0=title, 1=body, 2=props).
    // Drives from the most selective term (longest exact term, or the single prefix term) in field
    // order using search_tokens_field_tok(field, token, object_id), checking remaining terms via
    // EXISTS on search_tokens_obj_tok(object_id, token), and stopping as soon as `limit` hits are found.
    int driveIdx = 0;
    if (terms.size() > 1) {
        for (int i = 1; i < terms.size() - 1; ++i) {
            if (terms.at(i).size() > terms.at(driveIdx).size())
                driveIdx = i;
        }
    }
    const bool driveIsPrefix = (driveIdx == terms.size() - 1);

    QString sql = driveIsPrefix
        ? QStringLiteral("SELECT s0.object_id FROM search_tokens s0 WHERE s0.field = ? AND s0.token >= ? AND s0.token < ?")
        : QStringLiteral("SELECT s0.object_id FROM search_tokens s0 WHERE s0.field = ? AND s0.token = ?");
    for (int i = 0; i < terms.size(); ++i) {
        if (i == driveIdx)
            continue;
        if (i == terms.size() - 1) {
            sql += QStringLiteral(" AND EXISTS (SELECT 1 FROM search_tokens s%1 WHERE s%1.object_id = s0.object_id AND s%1.token >= ? AND s%1.token < ?)").arg(i);
        } else {
            sql += QStringLiteral(" AND EXISTS (SELECT 1 FROM search_tokens s%1 WHERE s%1.object_id = s0.object_id AND s%1.token = ?)").arg(i);
        }
    }

    const QByteArray sqlUtf8 = sql.toUtf8();
    sqlite3_stmt *st = nullptr;
    if (sqlite3_prepare_v2(db, sqlUtf8.constData(), int(sqlUtf8.size()), &st, nullptr) != SQLITE_OK)
        return out;

    QSet<QString> seen;
    seen.reserve(limit);
    for (int field = 0; field <= 2 && out.size() < limit; ++field) {
        sqlite3_reset(st);
        sqlite3_clear_bindings(st);
        int bindIdx = 1;
        sqlite3_bind_int(st, bindIdx++, field);
        const QByteArray driveTok = terms.at(driveIdx).toUtf8();
        sqlite3_bind_text(st, bindIdx++, driveTok.constData(), int(driveTok.size()), SQLITE_TRANSIENT);
        if (driveIsPrefix) {
            QByteArray hi = driveTok;
            hi.append('\xFF');
            sqlite3_bind_text(st, bindIdx++, hi.constData(), int(hi.size()), SQLITE_TRANSIENT);
        }
        for (int i = 0; i < terms.size(); ++i) {
            if (i == driveIdx)
                continue;
            const QByteArray tok = terms.at(i).toUtf8();
            sqlite3_bind_text(st, bindIdx++, tok.constData(), int(tok.size()), SQLITE_TRANSIENT);
            if (i == terms.size() - 1) {
                QByteArray hi = tok;
                hi.append('\xFF');
                sqlite3_bind_text(st, bindIdx++, hi.constData(), int(hi.size()), SQLITE_TRANSIENT);
            }
        }
        while (out.size() < limit && sqlite3_step(st) == SQLITE_ROW) {
            const QString id = columnText(st, 0);
            if (id.isEmpty() || seen.contains(id))
                continue;
            seen.insert(id);
            Hit h;
            h.objectId = id;
            h.rank = double(field);
            out.append(h);
        }
    }
    sqlite3_finalize(st);
    return out;
}

QList<SourceRef> backlinks(sqlite3 *db, const QString &dst)
{
    QList<SourceRef> out;
    sqlite3_stmt *st = nullptr;
    if (sqlite3_prepare_v2(db, "SELECT DISTINCT src, block_id FROM backlinks WHERE dst = ? "
                               "ORDER BY src, block_id",
                           -1, &st, nullptr)
        != SQLITE_OK)
        return out;
    const QByteArray d = dst.toUtf8();
    sqlite3_bind_text(st, 1, d.constData(), int(d.size()), SQLITE_TRANSIENT);
    while (sqlite3_step(st) == SQLITE_ROW) {
        SourceRef r;
        r.src = columnText(st, 0);
        r.blockId = columnText(st, 1);
        if (!r.src.isEmpty())
            out.append(r);
    }
    sqlite3_finalize(st);
    return out;
}

} // namespace pkm::search

#pragma once

// Local search + backlinks of the E2EE desktop (spec §4.5, §17.4): indexes
// updated incrementally IN THE SAME TRANSACTION as the save (never rebuilt on
// startup), stored inside the encrypted SQLite database. Uses SQLite FTS5 when
// available, else FTS4 with unicode61 (remove_diacritics=2, prefix=2,3) when
// available (Fedora's SQLCipher), else an inverted-index fallback with the same
// tokenizer semantics. Backlinks rows (src, dst, block_id) are maintained here
// too — all local, never from the server.

#include <QString>
#include <QStringList>
#include <QVector>

struct sqlite3;

namespace pkm::search {

// What gets indexed for an object.
struct Doc {
    QString objectId;
    QString title;   // plain title
    QString body;    // block texts (concatenated)
    QString props;   // textual properties (summary, aliases, …)
    bool trashed = false;
};

// One outgoing reference of an object (spec §4.5): target id + block that holds
// it ("" for title/property references).
struct LinkRef {
    QString dst;
    QString blockId;
    bool operator==(const LinkRef &o) const = default;
};

enum class Backend {
    Fallback = 0,
    Fts4 = 4,
    Fts5 = 5,
};

// True when the SQLite at hand carries the fts5 / fts4 module.
bool fts5Available(sqlite3 *db);
bool fts4Available(sqlite3 *db);

// Creates the index/backlinks schema (idempotent). Called once on open,
// before any indexer/query. `backend` tells which store is live.
bool ensureSchema(sqlite3 *db, Backend *backend = nullptr);

// Up/replace the doc + its outgoing links; call inside the save transaction.
bool indexObject(sqlite3 *db, const Doc &doc, const QVector<LinkRef> &links, Backend backend);
bool unindexObject(sqlite3 *db, const QString &objectId, Backend backend);

struct Hit {
    QString objectId;
    double rank = 0.0; // lower = better (bm25 on FTS5, negative weighted hits on FTS4)
};
// Tokenizes the query with the same unicode61/remove_diacritics(2) fold: AND
// over the terms, the last term matches as a prefix (incremental typing).
QList<Hit> query(sqlite3 *db, const QString &query_, int limit, Backend backend);

// Backlinks: references pointing at `objectIds`. Row = (src, block_id, doc).
struct SourceRef {
    QString src;
    QString blockId;
    bool operator==(const SourceRef &o) const = default;
};
QList<SourceRef> backlinks(sqlite3 *db, const QString &dst);

// unicode61 + remove_diacritics(2) tokens of a text (NFKD fold, drop the
// combining marks, lowercase, split on non letter/number).
QStringList tokens(const QString &text);

} // namespace pkm::search

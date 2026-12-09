#include "driver.h"
#include "audiorecorder.h"
#include "editormodel.h"
#include "model.h"
#include "workspace.h"

#include <QClipboard>
#include <QCoreApplication>
#include <QGuiApplication>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QKeyEvent>
#include <QMimeData>
#include <QImage>
#include <QQuickItem>
#include <QQuickTextDocument>
#include <QQuickWindow>
#include <QTextBlock>
#include <QTextDocument>
#include <QTimer>
#include <QTest>
#include <QWindow>
#include <QDate>

#include <functional>
#include <memory>

namespace pkm {

namespace {

// --drive-out/YAOP_DRIVE_DIR redirects the drive logs and screenshots out of /tmp.
QString driveOutDir()
{
    const QString env = qEnvironmentVariable("YAOP_DRIVE_DIR");
    return env.isEmpty() ? QStringLiteral("/tmp") : env;
}

void dlog(const QString &line)
{
    QFile f(driveOutDir() + QStringLiteral("/drive.log"));
    if (f.open(QIODevice::WriteOnly | QIODevice::Append))
        f.write(line.toUtf8() + QByteArrayLiteral("\n"));
}

// The item with this objectName that is on screen: several editors (tabs, side pane) may exist,
// and the first one found is often a hidden one.
QQuickItem *visibleNamed(QQuickWindow *window, const QString &name)
{
    QQuickItem *first = nullptr;
    for (QQuickItem *it : window->findChildren<QQuickItem *>(name)) {
        if (it->isVisible())
            return it;
        if (!first)
            first = it;
    }
    return first;
}

QQuickItem *editorPageOf(QQuickWindow *window)
{
    return visibleNamed(window, QStringLiteral("editorPage"));
}

QQuickItem *blocksViewOf(QQuickWindow *window)
{
    return visibleNamed(window, QStringLiteral("blocks"));
}

EditorModel *sessionOf(QQuickWindow *window)
{
    QQuickItem *page = editorPageOf(window);
    if (!page)
        return nullptr;
    const QVariant v = page->property("session");
    if (!v.value<QObject *>())
        return nullptr;
    return qobject_cast<EditorModel *>(v.value<QObject *>());
}

QString shotPath(const QString &name)
{
    return driveOutDir() + QStringLiteral("/shots/") + name;
}

void shot(QQuickWindow *window, const QString &path)
{
    const QImage image = window->grabWindow();
    dlog(QStringLiteral("DRIVE shot %1 %2x%3 ok=%4")
             .arg(path)
             .arg(image.size().width())
             .arg(image.size().height())
             .arg(image.save(path) ? 1 : 0));
}

void sendWindowKey(QQuickWindow *window, int key, const QString &text,
                   Qt::KeyboardModifiers mods = Qt::NoModifier)
{
    QObject *target = window->focusObject();
    if (!target)
        target = window;
    QKeyEvent press(QEvent::KeyPress, key, mods, text);
    QKeyEvent release(QEvent::KeyRelease, key, mods, text);
    QCoreApplication::sendEvent(target, &press);
    QCoreApplication::sendEvent(target, &release);
}

void typeText(QQuickWindow *window, const QString &text)
{
    for (const QChar &ch : text) {
        int key = 0;
        switch (ch.unicode()) {
        case ' ': key = Qt::Key_Space; break;
        case '\n': key = Qt::Key_Return; break;
        case '@': key = Qt::Key_At; break;
        case '#': key = Qt::Key_NumberSign; break;
        case '-': key = Qt::Key_Minus; break;
        default: key = ch.unicode(); break;
        }
        sendWindowKey(window, key, QString(ch));
    }
}

QString firstBlockId(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    const QString snap = model ? model->debugSnapshot() : QString();
    const QJsonArray arr = QJsonDocument::fromJson(snap.toUtf8()).array();
    return arr.size() > 0 ? arr.at(0).toObject().value(QLatin1String("id")).toString() : QString();
}

void dumpState(QQuickWindow *window, const QString &tag)
{
    EditorModel *model = sessionOf(window);
    QQuickItem *blocks = blocksViewOf(window);
    const QString trigger = blocks ? blocks->property("triggerKind").toString()
                                   : QStringLiteral("?");
    const QString query = blocks ? blocks->property("triggerQuery").toString() : QStringLiteral("?");
    QString focusText = QStringLiteral("(no session)");
    if (model) {
        const QJsonArray arr = QJsonDocument::fromJson(model->debugSnapshot().toUtf8()).array();
        for (const QJsonValue &e : arr) {
            if (e.toObject().value(QLatin1String("id")).toString() == model->focusBlockId()) {
                focusText = QJsonDocument(e.toObject().value(QLatin1String("runs")).toArray())
                                .toJson(QJsonDocument::Compact);
            }
        }
    }
    const QList<QQuickItem *> edits = window->findChildren<QQuickItem *>(QStringLiteral("blockEdit"));
    for (QQuickItem *it : edits) {
        const QColor c = it->property("color").value<QColor>();
        const QString text = it->property("text").toString().left(160);
        dlog(QStringLiteral("DRIVE-edit %1 color=%2 len=%3 text=%4")
                 .arg(tag, c.name())
                 .arg(it->property("length").toInt())
                 .arg(text));
    }
    QObject *fo = window->focusObject();
    dlog(QStringLiteral("DRIVE-focusObj %1 cls=%2")
             .arg(tag, fo ? QString::fromLatin1(fo->metaObject()->className()) : QString()));
    const QVariant docV = fo ? fo->property("textDocument") : QVariant();
    if (docV.value<QQuickTextDocument *>()) {
        QTextDocument *td = docV.value<QQuickTextDocument *>()->textDocument();
        dlog(QStringLiteral("DRIVE-doc %1 defaultColor=%2 blockFmtFg=%3")
                 .arg(tag)
                 .arg(td->defaultFont().toString().left(40))
                 .arg(td->firstBlock().charFormat().foreground().color().name()));
        for (QTextBlock b = td->begin(); b.isValid(); b = b.next()) {
            int fragCount = 0;
            for (auto it2 = b.begin(); !it2.atEnd(); ++it2) {
                const QTextFragment fr = it2.fragment();
                if (!fr.isValid())
                    continue;
                ++fragCount;
                const QColor fg = fr.charFormat().foreground().color();
                const QColor bg = fr.charFormat().background().color();
                dlog(QStringLiteral("DRIVE-frag %1 pos=%2 len=%3 text=%4 fg=%5(%6) bg=%7(%8) anchor=%9")
                         .arg(tag)
                         .arg(fr.position())
                         .arg(fr.length())
                         .arg(QString(fr.text()).left(40))
                         .arg(fg.isValid() ? fg.name() : QString("valid_no"))
                         .arg(fg.isValid() ? 1 : 0)
                         .arg(bg.isValid() ? bg.name() : QString("valid_no"))
                         .arg(bg.isValid() ? 1 : 0)
                         .arg(fr.charFormat().isAnchor() ? fr.charFormat().anchorHref() : QString()));
            }
            dlog(QStringLiteral("DRIVE-block %1 fragments=%2 text=%3")
                     .arg(tag).arg(fragCount).arg(QString(b.text()).left(60)));
        }
    }
    dlog(QStringLiteral("DRIVE %1 focus=%2 trigger=%3 query=%4")
             .arg(tag, model ? model->focusBlockId() : focusText, trigger, query));
    dlog(QStringLiteral("DRIVE-snap %1 %2").arg(tag, model ? model->debugSnapshot() : QStringLiteral("(none)")));
}

void blackScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        dlog(QStringLiteral("DRIVE FAIL: no editor session"));
        QCoreApplication::exit(4);
        return;
    }
    shot(window, shotPath(QStringLiteral("drive_black_0_open.png")));
    model->forceFocus(firstBlockId(window), 0);

    QTimer::singleShot(350, window, [window]() {
        typeText(window, QStringLiteral("hola"));
        QTimer::singleShot(250, window, [window]() {
            sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r"));
            QTimer::singleShot(600, window, [window]() {
                typeText(window, QStringLiteral("segundo"));
                QTimer::singleShot(250, window, [window]() {
                    sendWindowKey(window, Qt::Key_Home, QString());
                    QTimer::singleShot(150, window, [window]() {
                        sendWindowKey(window, Qt::Key_Backspace, QString());
                        dumpState(window, QStringLiteral("after-backspace-merge"));
                        QTimer::singleShot(550, window, [window]() {
                            sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r"));
                            dumpState(window, QStringLiteral("after-merge-enter"));
                            QTimer::singleShot(700, window, [window]() {
                                typeText(window, QStringLiteral("post"));
                                QTimer::singleShot(350, window, [window]() {
                                    dumpState(window, QStringLiteral("final"));
                                    shot(window, shotPath(QStringLiteral("drive_black_final.png")));
                                    QCoreApplication::exit(0);
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}

void mentionScenario(QQuickWindow *window, Workspace *ws)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        dlog(QStringLiteral("DRIVE FAIL: no editor session"));
        QCoreApplication::exit(4);
        return;
    }
    model->forceFocus(firstBlockId(window), 0);

    QTimer::singleShot(350, window, [window, model, ws]() {
        typeText(window, QStringLiteral("@ge"));
        QTimer::singleShot(550, window, [window, model, ws]() {
            dumpState(window, QStringLiteral("mention-typed"));
            shot(window, shotPath(QStringLiteral("drive_mention_popup.png")));
            // exercise the real pick path (what the popup click handler calls)
            if (!model) {
                dlog(QStringLiteral("DRIVE FAIL: session vanished at pick"));
                QCoreApplication::exit(4);
                return;
            }
            const QString id = model->objectId();
            // mention a DIFFERENT object so navigation is observable
            QString target = id;
            const QVariantList recent = ws->recentObjects(10);
            for (const QVariant &v : recent) {
                const QVariantMap m = v.toMap();
                if (m.value(QStringLiteral("id")).toString() != id
                    && m.value(QStringLiteral("typeId")).toString() != QLatin1String("journal")) {
                    target = m.value(QStringLiteral("id")).toString();
                    break;
                }
            }
            dlog(QStringLiteral("DRIVE mention target=%1").arg(target));
            QQuickItem *blocks = blocksViewOf(window);
            QMetaObject::invokeMethod(blocks, "applyMentionSelection",
                                      Q_ARG(QVariant, target), Q_ARG(QVariant, QStringLiteral("drive target")));
            QTimer::singleShot(600, window, [window, ws, target]() {
                dumpState(window, QStringLiteral("mention-inserted"));
                shot(window, shotPath(QStringLiteral("drive_mention_inserted.png")));

                // click the chip: press inside the first anchor run viewport
                QObject *focusObj = window->focusObject();
                QQuickItem *edit = qobject_cast<QQuickItem *>(focusObj);
                if (!edit) {
                    dlog(QStringLiteral("DRIVE FAIL: focus object is not an item"));
                    QCoreApplication::exit(5);
                    return;
                }
                const QRectF caretRect = edit->property("cursorRectangle").toRectF();
                const QPointF local = caretRect.center() - QPointF(24, 0);
                const QPoint g = edit->mapToScene(local).toPoint();
                dlog(QStringLiteral("DRIVE-click local=%1,%2 global=%3,%4")
                         .arg(local.x()).arg(local.y()).arg(g.x()).arg(g.y()));
                QMouseEvent move(QEvent::MouseMove, local,
                                 edit->mapToGlobal(local), Qt::NoButton, Qt::NoButton,
                                 Qt::NoModifier);
                QCoreApplication::sendEvent(edit, &move);
                dlog(QStringLiteral("DRIVE-hoveredLink=%1").arg(edit->property("hoveredLink").toString()));
                QMouseEvent press(QEvent::MouseButtonPress, local,
                                  edit->mapToGlobal(local), Qt::LeftButton, Qt::LeftButton,
                                  Qt::NoModifier);
                QMouseEvent release(QEvent::MouseButtonRelease, local,
                                    edit->mapToGlobal(local), Qt::LeftButton, Qt::LeftButton,
                                    Qt::NoModifier);
                QCoreApplication::sendEvent(edit, &press);
                QCoreApplication::sendEvent(edit, &release);
                QTimer::singleShot(500, window, [window, target]() {
                    dumpState(window, QStringLiteral("after-chip-click"));
                    const QString openId = window->property("editorObjectId").toString();
                    dlog(QStringLiteral("DRIVE editorObjectId=%1 navigated=%2")
                             .arg(openId, openId == target ? 1 : 0));
                    shot(window, shotPath(QStringLiteral("drive_mention_click.png")));
                    QCoreApplication::exit(0);
                });
            });
        });
    });
}

// Bug repro: "@hydroge" → create → open it → rename to "hydrogen" → back to the note.
// The note's mention must read "hydrogen" and the object must keep the new title.
void renameScenario(QQuickWindow *window, Workspace *ws)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        dlog(QStringLiteral("DRIVE FAIL: no editor session"));
        QCoreApplication::exit(4);
        return;
    }
    const QString noteId = model->objectId();
    model->forceFocus(firstBlockId(window), 0);
    QTimer::singleShot(350, window, [window, ws, noteId]() {
        typeText(window, QStringLiteral("@hydroge"));
        QTimer::singleShot(550, window, [window, ws, noteId]() {
            dumpState(window, QStringLiteral("rename-typed"));
            shot(window, shotPath(QStringLiteral("drive_rename_popup.png")));
            QQuickItem *blocks = blocksViewOf(window);
            QMetaObject::invokeMethod(blocks, "applyMentionCreate", Q_ARG(QVariant, QStringLiteral("note")),
                                      Q_ARG(QVariant, QStringLiteral("hydroge")));
            QTimer::singleShot(600, window, [window, ws, noteId]() {
                QString targetId;
                for (const QVariant &v : ws->recentObjects(10)) {
                    const QVariantMap m = v.toMap();
                    if (m.value(QStringLiteral("title")).toString() == QLatin1String("hydroge"))
                        targetId = m.value(QStringLiteral("id")).toString();
                }
                dlog(QStringLiteral("DRIVE rename target=%1").arg(targetId));
                QMetaObject::invokeMethod(window, "openObject", Q_ARG(QVariant, targetId));
                QTimer::singleShot(800, window, [window, ws, noteId, targetId]() {
                    if (EditorModel *target = sessionOf(window))
                        target->setTitle(QStringLiteral("hydrogen")); // what the title field does
                    // A sync round now (with a server) brings back the echo of the create
                    // ("hydroge") while the new title is still unsaved: it must not wipe it.
                    ws->syncNow();
                    QTimer::singleShot(1000, window, [window, ws, noteId, targetId]() {
                        QMetaObject::invokeMethod(window, "openObject", Q_ARG(QVariant, noteId));
                        QTimer::singleShot(800, window, [window, ws, noteId, targetId]() {
                            const QString snap = sessionOf(window) ? sessionOf(window)->debugSnapshot() : QString();
                            const bool labelOk = snap.contains(QLatin1String("hydrogen\""));
                            const QString title = ws->objectSummary(targetId).value(QStringLiteral("title")).toString();
                            dlog(QStringLiteral("DRIVE rename label-updated=%1 target-title=%2")
                                     .arg(labelOk ? 1 : 0).arg(title));
                            shot(window, shotPath(QStringLiteral("drive_rename_back.png")));
                            QCoreApplication::exit(labelOk && title == QLatin1String("hydrogen") ? 0 : 6);
                        });
                    });
                });
            });
        });
    });
}

// Clicks the mention chip left of the caret in the focused text block (as a user would).
void clickChipBeforeCaret(QQuickWindow *window, Qt::KeyboardModifiers mods = Qt::NoModifier)
{
    QQuickItem *edit = qobject_cast<QQuickItem *>(window->focusObject());
    if (!edit)
        return;
    const QPointF local = edit->property("cursorRectangle").toRectF().center() - QPointF(24, 0);
    QMouseEvent move(QEvent::MouseMove, local, edit->mapToGlobal(local), Qt::NoButton, Qt::NoButton, mods);
    QCoreApplication::sendEvent(edit, &move);
    QMouseEvent press(QEvent::MouseButtonPress, local, edit->mapToGlobal(local), Qt::LeftButton, Qt::LeftButton, mods);
    QMouseEvent release(QEvent::MouseButtonRelease, local, edit->mapToGlobal(local), Qt::LeftButton, Qt::LeftButton, mods);
    QCoreApplication::sendEvent(edit, &press);
    QCoreApplication::sendEvent(edit, &release);
}

// The same bug report driven only through keys and clicks, with sync rounds in between (run it
// with --server/--token): a line of text, "@patch" + Enter (create from the popup), click the
// chip at once, type "es" in the title, sync, go back, sync, click the chip again.
// The note must keep its block with "@patches" and the object must be titled "patches".
void renameUiScenario(QQuickWindow *window, Workspace *ws);

// YAOP_DRIVE_DAILY=1: the same flow inside today's daily note instead of a scratch note.
void renameUiDailyScenario(QQuickWindow *window, Workspace *ws)
{
    const QString daily = ws->journalFor(QDate::currentDate().toString(Qt::ISODate));
    // Shape of the report: four todos, a divider, then an empty line for the mention.
    for (const Object &o : ws->e2eAllObjects()) {
        if (o.id != daily)
            continue;
        Object seeded = o;
        seeded.blocks.clear();
        for (const char *t : { "Genshin", "Wuwa", "Nikke", "Arknights" }) {
            Run r;
            r.text = QString::fromLatin1(t);
            Block b = Block::makeParagraph(newUuid(), { r });
            b.type = BlockType::Todo;
            seeded.blocks.append(b);
        }
        Block divider = Block::makeParagraph(newUuid());
        divider.type = BlockType::Divider;
        seeded.blocks.append(divider);
        seeded.blocks.append(Block::makeParagraph(newUuid()));
        ws->saveObject(seeded);
    }
    QMetaObject::invokeMethod(window, "openObject", Q_ARG(QVariant, daily));
    QTimer::singleShot(1200, window, [window, ws]() { renameUiScenario(window, ws); });
}

void renameUiScenario(QQuickWindow *window, Workspace *ws)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        QCoreApplication::exit(4);
        return;
    }
    const QString noteId = model->objectId();
    // YAOP_DRIVE_PREFIX: text before the mention ("" = a block holding only the chip).
    const QString prefix = qEnvironmentVariableIsSet("YAOP_DRIVE_PREFIX")
                               ? qEnvironmentVariable("YAOP_DRIVE_PREFIX") : QStringLiteral("ver ");
    QString startBlock = firstBlockId(window);
    if (qEnvironmentVariableIsSet("YAOP_DRIVE_DAILY")) { // the empty last line
        const QJsonArray arr = QJsonDocument::fromJson(model->debugSnapshot().toUtf8()).array();
        startBlock = arr.last().toObject().value(QLatin1String("id")).toString();
    }
    model->forceFocus(startBlock, 0);
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    later(350, [=]() {
        typeText(window, prefix + QStringLiteral("@patch"));
        later(500, [=]() {
            sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r")); // accept the popup entry
            later(150, [=]() {
                dumpState(window, QStringLiteral("ui-mentioned"));
                clickChipBeforeCaret(window);
                later(900, [=]() {
                    const QString targetId = window->property("editorObjectId").toString();
                    dlog(QStringLiteral("DRIVE ui target=%1 note=%2").arg(targetId, noteId));
                    if (auto *title = visibleNamed(window, QStringLiteral("titleInput"))) {
                        title->forceActiveFocus();
                        QMetaObject::invokeMethod(title, "end");
                    }
                    typeText(window, QStringLiteral("es"));
                    {
                        QObject *f = window->focusObject();
                        auto *title = visibleNamed(window, QStringLiteral("titleInput"));
                        dlog(QStringLiteral("DRIVE ui typed focus=%1 title-field=%2 model-title=%3")
                                 .arg(f ? QString::fromLatin1(f->metaObject()->className()) : QStringLiteral("none"),
                                      title ? title->property("text").toString() : QStringLiteral("?"),
                                      sessionOf(window) ? sessionOf(window)->title() : QStringLiteral("?")));
                        shot(window, shotPath(QStringLiteral("drive_rename_ui_title.png")));
                    }
                    ws->syncNow();
                    later(900, [=]() {
                        QMetaObject::invokeMethod(window, "openObject", Q_ARG(QVariant, noteId));
                        later(2500, [=]() {
                            ws->syncNow();
                            later(2500, [=]() {
                                const QString snap = sessionOf(window) ? sessionOf(window)->debugSnapshot() : QString();
                                const QString title = ws->objectSummary(targetId).value(QStringLiteral("title")).toString();
                                const bool blockOk = snap.contains(targetId) && snap.contains(prefix);
                                const bool labelOk = snap.contains(QLatin1String("patches\""));
                                dlog(QStringLiteral("DRIVE ui block-kept=%1 label-updated=%2 target-title=%3 snap=%4")
                                         .arg(blockOk ? 1 : 0).arg(labelOk ? 1 : 0).arg(title, snap));
                                shot(window, shotPath(QStringLiteral("drive_rename_ui.png")));
                                if (!(blockOk && labelOk && title == QLatin1String("patches"))) {
                                    QCoreApplication::exit(6);
                                    return;
                                }
                                // Round 2: put the caret after the chip, click it again, come back.
                                if (EditorModel *m = sessionOf(window))
                                    m->forceFocus(startBlock, int(prefix.size()) + 7);
                                later(400, [=]() {
                                    // YAOP_DRIVE_CTRL=1: the second visit is a Ctrl+click
                                    clickChipBeforeCaret(window, qEnvironmentVariableIsSet("YAOP_DRIVE_CTRL")
                                                                     ? Qt::ControlModifier : Qt::NoModifier);
                                    later(1200, [=]() {
                                        const bool went = window->property("editorObjectId").toString() == targetId;
                                        QMetaObject::invokeMethod(window, "openObject", Q_ARG(QVariant, noteId));
                                        later(1500, [=]() {
                                            ws->syncNow();
                                            later(2500, [=]() {
                                                const QString snap2 = sessionOf(window) ? sessionOf(window)->debugSnapshot() : QString();
                                                const bool kept = snap2.contains(prefix) && snap2.contains(targetId);
                                                dlog(QStringLiteral("DRIVE ui round2 navigated=%1 block-kept=%2 snap=%3")
                                                         .arg(went ? 1 : 0).arg(kept ? 1 : 0).arg(snap2));
                                                QCoreApplication::exit(went && kept ? 0 : 7);
                                            });
                                        });
                                    });
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}

// Mentions are atomic for the caret. With "@patch" alone at the start of a line: "qw" typed right
// after the chip and "q" typed right before it (Home) stay plain text outside it; then one Left
// from after "qw" + "X" never lands inside the chip. The mention must stay "@patch".
void caretScenario(QQuickWindow *window, Workspace *ws)
{
    Q_UNUSED(ws);
    EditorModel *model = sessionOf(window);
    if (!model) {
        QCoreApplication::exit(4);
        return;
    }
    model->forceFocus(firstBlockId(window), 0);
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    later(350, [=]() {
        typeText(window, QStringLiteral("@patch"));
        later(500, [=]() {
            sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r")); // create from the popup
            later(400, [=]() {
                typeText(window, QStringLiteral("qw"));          // right after the chip
                sendWindowKey(window, Qt::Key_Home, QString());
                typeText(window, QStringLiteral("q"));           // right before it
                sendWindowKey(window, Qt::Key_End, QString());
                sendWindowKey(window, Qt::Key_Left, QString());
                sendWindowKey(window, Qt::Key_Left, QString());
                sendWindowKey(window, Qt::Key_Left, QString());  // from the chip's end: jumps over it
                typeText(window, QStringLiteral("X"));
                later(1500, [=]() {
                    const QString snap = sessionOf(window) ? sessionOf(window)->debugSnapshot() : QString();
                    const bool ok = snap.contains(QLatin1String("\"text\":\"qX\""))
                                    && snap.contains(QLatin1String("\"text\":\"@patch\""))
                                    && snap.contains(QLatin1String("\"text\":\"qw\""));
                    dlog(QStringLiteral("DRIVE caret ok=%1 snap=%2").arg(ok ? 1 : 0).arg(snap));
                    QCoreApplication::exit(ok ? 0 : 6);
                });
            });
        });
    });
}

// Keyboard-first F0 (docs/keyboard.md): keys go through the window like real input, so global
// Shortcuts and Keys.onShortcutOverride decide as they do in use (sendWindowKey skips both).
// Voice note from the daily-note header: 2 s through the real recorder, then an audio block.
void journalRecordScenario(QQuickWindow *window, Workspace *ws)
{
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    const QString jid = ws->journalFor(QDate::currentDate().toString(Qt::ISODate));
    QMetaObject::invokeMethod(window, "showObject", Q_ARG(QVariant, jid));
    later(1500, [=]() {
        QObject *rec = nullptr; // the recorder of the header on screen (other editors may exist)
        for (QObject *r : window->findChildren<QObject *>(QStringLiteral("journalRecorder"))) {
            auto *header = qobject_cast<QQuickItem *>(r->parent());
            if (header && header->isVisible())
                rec = r;
        }
        EditorModel *model = sessionOf(window);
        if (!rec || !model) {
            dlog(QStringLiteral("DRIVE record FAIL recorder=%1 session=%2").arg(rec ? 1 : 0).arg(model ? 1 : 0));
            QCoreApplication::exit(1);
            return;
        }
        const int before = model->blockCount();
        QMetaObject::invokeMethod(rec, "start");
        later(1200, [=]() { shot(window, shotPath(QStringLiteral("record-on.png"))); });
        // a discarded take must not report an error
        auto failedCount = std::make_shared<int>(0);
        QObject::connect(qobject_cast<AudioRecorder *>(rec), &AudioRecorder::failed, window, [failedCount](const QString &r) {
            ++*failedCount;
            dlog(QStringLiteral("DRIVE record failed reason=%1").arg(r));
        });
        later(2200, [=]() { QMetaObject::invokeMethod(rec, "stop"); });
        later(3200, [=]() { QMetaObject::invokeMethod(rec, "start"); });
        later(4000, [=]() { QMetaObject::invokeMethod(rec, "cancel"); });
        later(5500, [=]() {
            const int after = model->blockCount();
            if (*failedCount > 0) { QCoreApplication::exit(2); return; }
            dlog(QStringLiteral("DRIVE record blocks %1 -> %2 %3").arg(before).arg(after)
                     .arg(model->debugSnapshot().right(200)));
            shot(window, shotPath(QStringLiteral("record-done.png")));
            QCoreApplication::exit(after == before + 1 ? 0 : 1); // the kept take only
        });
    });
}

// Built-in "Unreviewed" tab on daily notes: three days, one reviewed -> the tab lists two.
void journalUnreviewedScenario(QQuickWindow *window, Workspace *ws)
{
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    const QDate today = QDate::currentDate();
    for (int i = 0; i < 3; ++i)
        ws->journalFor(today.addDays(-i).toString(Qt::ISODate));
    ws->setObjectProperty(ws->journalFor(today.addDays(-1).toString(Qt::ISODate)), QStringLiteral("reviewed"),
                          true, QStringLiteral("checkbox"), QString(), false);
    window->setProperty("libraryType", QStringLiteral("journal"));
    QMetaObject::invokeMethod(window, "navigate", Q_ARG(QVariant, QStringLiteral("library")));
    later(1200, [=]() {
        QObject *lib = nullptr;
        for (QObject *it : window->findChildren<QObject *>())
            if (it->property("unreviewedCount").isValid())
                lib = it;
        if (!lib) { dlog(QStringLiteral("DRIVE unreviewed FAIL no library")); QCoreApplication::exit(1); return; }
        QMetaObject::invokeMethod(lib, "selectView", Q_ARG(QVariant, QStringLiteral("@unreviewed")));
        later(800, [=]() {
            const int n = lib->property("unreviewedCount").toInt();
            const int shown = lib->property("items").toList().size();
            dlog(QStringLiteral("DRIVE unreviewed count=%1 shown=%2").arg(n).arg(shown));
            shot(window, shotPath(QStringLiteral("unreviewed.png")));
            QCoreApplication::exit(n == 2 && shown == 2 ? 0 : 1);
        });
    });
}

// Writing in a daily note (its title field is hidden): type, ↑ from the first line must keep the
// caret in the text, and the typed words must be in the note.
void journalKeysScenario(QQuickWindow *window, Workspace *ws)
{
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    const QString jid = ws->journalFor(QDate::currentDate().toString(Qt::ISODate));
    QMetaObject::invokeMethod(window, "showObject", Q_ARG(QVariant, jid));
    later(1500, [=]() {
        EditorModel *model = sessionOf(window);
        if (!model) { QCoreApplication::exit(4); return; }
        window->requestActivate();
        model->forceFocus(firstBlockId(window), 0);
        later(300, [=]() {
            typeText(window, QStringLiteral("hola diario"));
            later(300, [=]() {
                sendWindowKey(window, Qt::Key_Up, QString());
                later(300, [=]() {
                    QQuickItem *f = window->activeFocusItem();
                    const QString name = f ? f->objectName() : QString();
                    const bool visible = f && f->isVisible();
                    typeText(window, QStringLiteral("!"));
                    later(600, [=]() { // after the editor's 400 ms commit
                        const QString snap = model->debugSnapshot();
                        const bool typed = snap.contains(QLatin1String("hola diario"));
                        const bool bang = snap.contains(QLatin1Char('!'));
                        dlog(QStringLiteral("DRIVE jkeys focus=%1 visible=%2 typed=%3 bang=%4 title=%5 snap=%6")
                                 .arg(name).arg(visible).arg(typed).arg(bang).arg(model->title(), snap.left(200)));
                        shot(window, shotPath(QStringLiteral("journal-keys.png")));
                        if (!(visible && typed && bang)) { QCoreApplication::exit(1); return; }
                        // ‹ to a day without a note: the calendar opens on it and nothing is created
                        const QString yesterday = QDate::currentDate().addDays(-1).toString(Qt::ISODate);
                        QQuickItem *header = visibleNamed(window, QStringLiteral("journalHeader"));
                        QMetaObject::invokeMethod(header, "dayRequested", Q_ARG(QString, yesterday));
                        later(1200, [=]() {
                            const QString page = window->property("page").toString();
                            const bool created = !ws->journalLocalFor(yesterday).isEmpty();
                            dlog(QStringLiteral("DRIVE jkeys prev-missing page=%1 created=%2").arg(page).arg(created));
                            shot(window, shotPath(QStringLiteral("journal-prev-missing.png")));
                            if (page != QLatin1String("calendar") || created) { QCoreApplication::exit(1); return; }
                            // ‹ to a day that has a note: it opens in the editor
                            const QString jy = ws->journalFor(yesterday);
                            QMetaObject::invokeMethod(window, "showObject", Q_ARG(QVariant, jid));
                            later(1200, [=]() {
                                QQuickItem *h = visibleNamed(window, QStringLiteral("journalHeader"));
                                QMetaObject::invokeMethod(h, "dayRequested", Q_ARG(QString, yesterday));
                                later(1200, [=]() {
                                    EditorModel *m = sessionOf(window);
                                    const QString id = m ? m->objectId() : QString();
                                    dlog(QStringLiteral("DRIVE jkeys prev-existing opened=%1").arg(id == jy));
                                    QCoreApplication::exit(id == jy ? 0 : 1);
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}

// Plain writing: split with Enter, join with Backspace, lists, todos and accents. Keys after an
// Enter wait 30 ms (faster than a person) so the new line has the caret, as with a real keyboard.
// Each step logs ok/FAIL with the block order; exit code = number of failures.
void writingScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) { QCoreApplication::exit(4); return; }
    auto order = [model]() {
        QStringList out;
        for (const QJsonValue &v : QJsonDocument::fromJson(model->debugSnapshot().toUtf8()).array()) {
            const QJsonObject o = v.toObject();
            QString text;
            for (const QJsonValue &r : o.value(QLatin1String("runs")).toArray())
                text += r.toObject().value(QLatin1String("text")).toString();
            out << o.value(QLatin1String("type")).toString() + QLatin1Char(':') + text;
        }
        return out.join(QLatin1Char(','));
    };
    auto key = [window](int k, Qt::KeyboardModifiers m = Qt::NoModifier, const QString &t = QString()) {
        sendWindowKey(window, k, t, m);
    };
    struct Step { QString name; std::function<void()> act; std::function<bool(const QString &)> ok; };
    auto steps = std::make_shared<QVector<Step>>();
    auto fails = std::make_shared<int>(0);
    auto ends = [](const QString &tail) { return [tail](const QString &o) { return o.endsWith(tail); }; };
    *steps = {
        { "type a word", [=]() { typeText(window, QStringLiteral("holamundo")); }, ends("paragraph:holamundo") },
        { "enter splits the line", [=]() { for (int i = 0; i < 5; ++i) key(Qt::Key_Left); key(Qt::Key_Return, Qt::NoModifier, "\r"); },
          ends("paragraph:hola,paragraph:mundo") },
        { "backspace at start joins", [=]() { key(Qt::Key_Backspace, Qt::NoModifier, "\b"); }, ends("paragraph:holamundo") },
        { "end goes to line end", [=]() { key(Qt::Key_End); }, ends("paragraph:holamundo") },
        { "enter at the end adds a line", [=]() { key(Qt::Key_Return, Qt::NoModifier, "\r"); }, ends("paragraph:holamundo,paragraph:") },
        { "'- ' starts a bullet", [=]() { typeText(window, QStringLiteral("- uno")); }, ends("paragraph:holamundo,bullet_list:uno") },
        { "enter continues the bullet", [=]() { key(Qt::Key_Return, Qt::NoModifier, "\r");
              QTimer::singleShot(30, window, [=]() { typeText(window, QStringLiteral("dos")); }); },
          ends("bullet_list:uno,bullet_list:dos") },
        { "enter on empty bullet leaves the list", [=]() { key(Qt::Key_Return, Qt::NoModifier, "\r");
              QTimer::singleShot(30, window, [=]() { key(Qt::Key_Return, Qt::NoModifier, "\r"); }); },
          ends("bullet_list:dos,paragraph:") },
        { "accents and ñ", [=]() { typeText(window, QStringLiteral("canción ñandú ¿qué?")); }, ends("paragraph:canción ñandú ¿qué?") },
        { "'[] ' starts a todo", [=]() { key(Qt::Key_Return, Qt::NoModifier, "\r");
              QTimer::singleShot(30, window, [=]() { typeText(window, QStringLiteral("[] tarea")); }); },
          ends("todo:tarea") },
        { "ctrl+z gives '[] ' back as text", [=]() { key(Qt::Key_Z, Qt::ControlModifier); }, ends("paragraph:[] tarea") },
        { "ctrl+shift+z redoes the todo", [=]() { key(Qt::Key_Z, Qt::ControlModifier | Qt::ShiftModifier); }, ends("todo:tarea") },
        { "ctrl+z x3 undoes the line and its Enter", [=]() {
              key(Qt::Key_Z, Qt::ControlModifier);
              QTimer::singleShot(30, window, [=]() { key(Qt::Key_Z, Qt::ControlModifier); });
              QTimer::singleShot(60, window, [=]() { key(Qt::Key_Z, Qt::ControlModifier); }); },
          ends("bullet_list:dos,paragraph:canción ñandú ¿qué?") },
        { "typing goes on at the caret undo left", [=]() { typeText(window, QStringLiteral("!")); },
          ends("bullet_list:dos,paragraph:canción ñandú ¿qué?!") },
        { "ctrl+y after new typing changes nothing", [=]() { key(Qt::Key_Y, Qt::ControlModifier); },
          ends("bullet_list:dos,paragraph:canción ñandú ¿qué?!") },
    };
    auto run = std::make_shared<std::function<void(int)>>();
    *run = [=](int i) {
        if (i >= steps->size()) {
            dlog(QStringLiteral("DRIVE writing done failures=%1").arg(*fails));
            shot(window, shotPath(QStringLiteral("writing.png")));
            QCoreApplication::exit(*fails);
            return;
        }
        (*steps)[i].act();
        // 500 ms: typing reaches the model on the editor's 400 ms commit, as it does for a person
        QTimer::singleShot(500, window, [=]() {
            const QString o = order();
            const bool ok = (*steps)[i].ok(o);
            QObject *f = window->focusObject();
            const int caret = f ? f->property("cursorPosition").toInt() : -1;
            const QString fn = f ? f->objectName() : QString();
            if (!ok) ++*fails;
            dlog(QStringLiteral("DRIVE writing %1 %2 (%3) focus=%4 caret=%5").arg(ok ? QStringLiteral("ok  ") : QStringLiteral("FAIL"), (*steps)[i].name, o, fn).arg(caret));
            (*run)(i + 1);
        });
    };
    window->requestActivate();
    model->forceFocus(firstBlockId(window), 0);
    QTimer::singleShot(400, window, [=]() { (*run)(0); });
}

void keysScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        QCoreApplication::exit(4);
        return;
    }
    auto key = [window](int k, Qt::KeyboardModifiers m = Qt::NoModifier) {
        QTest::keyClick(static_cast<QWindow *>(window), Qt::Key(k), m);
    };
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    window->requestActivate();
    model->forceFocus(firstBlockId(window), 0);
    later(400, [=]() {
        const int before = model->blockCount();
        key(Qt::Key_D, Qt::ControlModifier);                        // editor owns Ctrl+D
        later(400, [=]() {
            const bool duplicated = model->blockCount() == before + 1
                                    && window->property("editorObjectId").toString().size() > 0;
            dlog(QStringLiteral("DRIVE keys blocks %1 -> %2").arg(before).arg(model->blockCount()));
            key(Qt::Key_Escape);                                      // no global Esc any more
            key(Qt::Key_K, Qt::ControlModifier);
            later(400, [=]() {
                const bool paletteOpened = window->property("paletteOpen").toBool();
                key(Qt::Key_Escape);                                  // the popup closes itself
                later(400, [=]() {
                    const bool paletteClosed = !window->property("paletteOpen").toBool();
                    key(Qt::Key_1, Qt::ControlModifier);              // leave the editor (Home)
                    later(600, [=]() {
                    QQuickItem *focused = window->activeFocusItem();      // the page took focus
                    key(Qt::Key_D, Qt::ControlModifier);              // outside the editor: Today
                    later(600, [=]() {
                        QQuickItem *after = window->activeFocusItem();
                        const bool today = window->property("editorObjectId").toString().isEmpty()
                                           && window->property("page").toString() != QLatin1String("home")
                                           && after && after->objectName() == QLatin1String("blockEdit");   // caret in the day note
                        const bool hasFocus = focused && focused != window->contentItem();
                        const bool ok = duplicated && paletteOpened && paletteClosed && today && hasFocus;
                        dlog(QStringLiteral("DRIVE keys ok=%1 duplicated=%2 paletteOpened=%3 paletteClosed=%4 today=%5 focus=%6 (%7)")
                                 .arg(ok).arg(duplicated).arg(paletteOpened).arg(paletteClosed).arg(today)
                                 .arg(hasFocus).arg(focused ? QString::fromLatin1(focused->metaObject()->className()) : QStringLiteral("-")));
                        QCoreApplication::exit(ok ? 0 : 6);
                    });
                    });
                });
            });
        });
    });
}

// Alt+Tab away and back (docs/keyboard.md §3): the caret must be where it was, in the same
// block, so typing goes on there. Runs in a note and in today's daily note (Ctrl+J).
// Exit code = number of failures.
void returnScenario(QQuickWindow *window)
{
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    auto fails = std::make_shared<int>(0);
    auto leaveAndCome = std::make_shared<std::function<void(QString, std::function<void()>)>>();
    // `steal`: on the way back the focus lands on another visible item, as Qt sometimes does
    *leaveAndCome = [=](QString where, std::function<void()> done) {
        const bool steal = where.endsWith(QLatin1String("-lost"));
        QQuickItem *f = window->activeFocusItem();
        const int caret = f ? f->property("cursorPosition").toInt() : -1;
        const QString block = f && f->parentItem() ? f->parentItem()->property("blockId").toString() : QString();
        // another window takes the focus (the browser), then this one gets it back
        static QWindow *other = nullptr;
        if (!other) { other = new QWindow; other->resize(200, 200); other->show(); }
        other->requestActivate();
        later(700, [=]() {
            window->requestActivate();
            // `-lost`: right after coming back something else on screen takes the focus (the page)
            if (steal)
                later(30, [=]() { if (QQuickItem *p = visibleNamed(window, QStringLiteral("navPages"))) p->forceActiveFocus(); });
            later(700, [=]() {
                QQuickItem *g = window->activeFocusItem();
                const int caret2 = g ? g->property("cursorPosition").toInt() : -1;
                const QString block2 = g && g->parentItem() ? g->parentItem()->property("blockId").toString() : QString();
                const bool ok = g && g->objectName() == QLatin1String("blockEdit") && caret2 == caret && block2 == block;
                if (!ok) ++*fails;
                dlog(QStringLiteral("DRIVE return %1 %2 before=%3@%4 after=%5@%6 (%7)")
                         .arg(ok ? QStringLiteral("ok") : QStringLiteral("FAIL"), where, block.left(8)).arg(caret)
                         .arg(block2.left(8)).arg(caret2)
                         .arg(g ? QString::fromLatin1(g->metaObject()->className()) + QLatin1Char('/') + g->objectName() : QStringLiteral("-")));
                done();
            });
        });
    };
    EditorModel *model = sessionOf(window);
    if (!model) { QCoreApplication::exit(4); return; }
    window->requestActivate();
    model->forceFocus(firstBlockId(window), 0);
    later(400, [=]() {
        typeText(window, QStringLiteral("uno dos tres"));
        sendWindowKey(window, Qt::Key_Left, QString());
        sendWindowKey(window, Qt::Key_Left, QString());
        later(700, [=]() {   // after the editor's 400 ms commit
            (*leaveAndCome)(QStringLiteral("note-middle"), [=]() {
                typeText(window, QStringLiteral("X"));
                later(700, [=]() {
                    const QString snap = model->debugSnapshot();
                    const bool typed = snap.contains(QLatin1String("uno dos trXes"));
                    if (!typed) ++*fails;
                    dlog(QStringLiteral("DRIVE return %1 typing-goes-on %2").arg(typed ? QStringLiteral("ok") : QStringLiteral("FAIL"), snap.left(300)));
                    // leave right after typing, before the commit
                    typeText(window, QStringLiteral("Y"));
                    (*leaveAndCome)(QStringLiteral("note-just-typed"), [=]() {
                    (*leaveAndCome)(QStringLiteral("note-lost"), [=]() {
                        QTest::keyClick(static_cast<QWindow *>(window), Qt::Key_J, Qt::ControlModifier);
                        later(900, [=]() {
                            typeText(window, QStringLiteral("diario"));
                            later(700, [=]() {
                                (*leaveAndCome)(QStringLiteral("daily-note"), [=]() {
                                (*leaveAndCome)(QStringLiteral("daily-note-lost"), [=]() {
                                    shot(window, shotPath(QStringLiteral("return.png")));
                                    QCoreApplication::exit(*fails);
                                });
                                });
                            });
                        });
                    });
                    });
                });
            });
        });
    });
}

// Dates after `@` (pkmcore datequery): each query is typed, Enter picks the first row, and the
// block must hold a date span with that ISO value. Exit code = number of failures.
void dateMentionScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) { QCoreApplication::exit(4); return; }
    window->requestActivate();
    model->forceFocus(firstBlockId(window), 0);
    const QDate today = QDate::currentDate();
    const QTime now = QTime::currentTime();
    struct Case { QString typed; QString iso; };
    auto cases = std::make_shared<QList<Case>>(QList<Case> {
        { QStringLiteral("hoy"), today.toString(Qt::ISODate) },
        { QStringLiteral("mañana 9"), today.addDays(1).toString(Qt::ISODate) + QStringLiteral("T09:00") },
        { QStringLiteral("now"), today.toString(Qt::ISODate) + now.toString(QStringLiteral("'T'HH:mm")) },
        { QStringLiteral("+3"), today.addDays(3).toString(Qt::ISODate) },
        { QStringLiteral("15:30"), today.toString(Qt::ISODate) + QStringLiteral("T15:30") },
    });
    auto fails = std::make_shared<int>(0);
    auto step = std::make_shared<std::function<void(int)>>();
    *step = [=](int i) {
        if (i >= cases->size()) {
            QTimer::singleShot(600, window, [=]() {
                shot(window, shotPath(QStringLiteral("date-mentions.png")));
                const QString snap = model->debugSnapshot();
                for (const Case &c : *cases) {
                    const bool ok = snap.contains(QStringLiteral("\"date\":\"%1\"").arg(c.iso));
                    if (!ok) ++*fails;
                    dlog(QStringLiteral("DRIVE date %1 @%2 -> %3").arg(ok ? QStringLiteral("ok") : QStringLiteral("FAIL"), c.typed, c.iso));
                }
                if (*fails) dlog(QStringLiteral("DRIVE date snap=%1").arg(snap.left(1200)));
                QCoreApplication::exit(*fails);
            });
            return;
        }
        typeText(window, QStringLiteral("@") + cases->at(i).typed);
        QTimer::singleShot(500, window, [=]() {
            if (i == 1) shot(window, shotPath(QStringLiteral("date-popup.png")));
            sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r"));
            QTimer::singleShot(300, window, [=]() {
                typeText(window, QStringLiteral(" "));
                QTimer::singleShot(150, window, [=]() { (*step)(i + 1); });
            });
        });
    };
    QTimer::singleShot(400, window, [=]() { (*step)(0); });
}

// Keyboard-first F2/F3 (docs/keyboard.md §5): pages, sidebar and the shortcut sheet by keys only.
// Each step logs ok/FAIL; exit code = number of failures.
void navScenario(QQuickWindow *window)
{
    auto key = [window](int k, Qt::KeyboardModifiers m = Qt::NoModifier) {
        QTest::keyClick(static_cast<QWindow *>(window), Qt::Key(k), m);
    };
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    auto fails = std::make_shared<int>(0);
    auto step = [fails](const QString &name, bool ok, const QString &detail = QString()) {
        if (!ok) ++*fails;
        dlog(QStringLiteral("DRIVE nav %1 %2 %3").arg(ok ? QStringLiteral("ok") : QStringLiteral("FAIL"), name, detail));
    };
    auto focusName = [window]() {
        QQuickItem *f = window->activeFocusItem();
        return f ? QString::fromLatin1(f->metaObject()->className()) + QLatin1Char('/') + f->objectName() : QStringLiteral("-");
    };
    auto inside = [window](const char *id) {
        for (QQuickItem *p = window->activeFocusItem(); p; p = p->parentItem())
            if (p->objectName() == QLatin1String(id)) return true;
        return false;
    };
    window->requestActivate();
    key(Qt::Key_1, Qt::ControlModifier);                                 // Home
    later(600, [=]() {
        key(Qt::Key_Down);
        later(300, [=]() {
            QQuickItem *first = window->activeFocusItem();
            const bool isPage = first && QString::fromLatin1(first->metaObject()->className()).contains(QLatin1String("Page"));
            step(QStringLiteral("down-focuses-an-item"), inside("navPages") && first && !isPage, focusName());
            key(Qt::Key_Down);
            later(300, [=]() {
                step(QStringLiteral("down-moves"), window->activeFocusItem() != first && inside("navPages"), focusName());
                shot(window, shotPath(QStringLiteral("nav-home.png")));
                key(Qt::Key_F6, Qt::ShiftModifier);                      // page -> tabs -> sidebar
                key(Qt::Key_F6, Qt::ShiftModifier);
                later(300, [=]() {
                    step(QStringLiteral("shift-f6-sidebar"), inside("navSidebar"), focusName());
                    key(Qt::Key_Down);
                    key(Qt::Key_Down);
                    later(300, [=]() {
                        const QString before = window->property("page").toString();
                        step(QStringLiteral("sidebar-arrows"), inside("navSidebar"), focusName());
                        shot(window, shotPath(QStringLiteral("nav-sidebar.png")));
                        key(Qt::Key_Return);
                        later(700, [=]() {
                            const QString after = window->property("page").toString();
                            step(QStringLiteral("enter-opens-page"), after != before || !window->property("editorObjectId").toString().isEmpty(),
                                 before + QStringLiteral(" -> ") + after);
                            key(Qt::Key_Slash, Qt::ControlModifier);
                            later(500, [=]() {
                                QQuickItem *f = window->activeFocusItem();
                                step(QStringLiteral("ctrl-slash-sheet"), f && f->objectName() == QLatin1String("shortcutFilter"), focusName());
                                key(Qt::Key_Escape);
                                later(500, [=]() {
                                    QQuickItem *g = window->activeFocusItem();
                                    step(QStringLiteral("esc-closes-sheet"), !g || g->objectName() != QLatin1String("shortcutFilter"), focusName());
                                    key(Qt::Key_J, Qt::ControlModifier);
                                    later(900, [=]() {
                                        QQuickItem *h = window->activeFocusItem();
                                        step(QStringLiteral("ctrl-j-today"), h && h->objectName() == QLatin1String("blockEdit")
                                             && window->property("page").toString() == QLatin1String("calendar"), focusName());
                                        shot(window, shotPath(QStringLiteral("nav-today.png")));
                                        QCoreApplication::exit(*fails);
                                    });
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}

// Keyboard-first F1 (docs/keyboard.md §4): the editor is driven by keys only.
void editorKeysScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        QCoreApplication::exit(4);
        return;
    }
    auto key = [window](int k, Qt::KeyboardModifiers m = Qt::NoModifier) {
        QTest::keyClick(static_cast<QWindow *>(window), Qt::Key(k), m);
    };
    auto type = [window](const char *text) {
        for (const char *c = text; *c; ++c)
            QTest::keyClick(static_cast<QWindow *>(window), *c);
    };
    auto focused = [window]() {
        QQuickItem *f = window->activeFocusItem();
        return f ? (f->objectName().isEmpty() ? QString::fromLatin1(f->metaObject()->className()) : f->objectName())
                 : QStringLiteral("-");
    };
    auto order = [model]() {
        QStringList out;
        for (const QJsonValue &v : QJsonDocument::fromJson(model->debugSnapshot().toUtf8()).array()) {
            const QJsonObject o = v.toObject();
            QString text;
            for (const QJsonValue &r : o.value(QLatin1String("runs")).toArray())
                text += r.toObject().value(QLatin1String("text")).toString();
            out << o.value(QLatin1String("type")).toString() + QLatin1Char(':') + text;
        }
        return out.join(QLatin1Char(','));
    };
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    auto checks = std::make_shared<QStringList>();
    auto check = [checks](bool ok, const QString &what) {
        dlog(QStringLiteral("DRIVE editor-keys %1 %2").arg(ok ? QStringLiteral("ok  ") : QStringLiteral("FAIL"), what));
        if (!ok) checks->append(what);
    };
    window->requestActivate();
    QObject::connect(window, &QQuickWindow::activeFocusItemChanged, window, [=]() {
        QQuickItem *f = window->activeFocusItem();
        QQuickItem *p = f ? f->parentItem() : nullptr;
        dlog(QStringLiteral("DRIVE focus -> %1 / %2 row=%3 sel=%4").arg(focused(), p ? QString::fromLatin1(p->metaObject()->className()) : QString())
                 .arg(p ? p->property("row").toString() : QString()).arg(model->selectedCount()));
    });
    later(300, [=]() {
        check(focused() == QLatin1String("blockEdit"), QStringLiteral("caret in the first block on open (focus=%1)").arg(focused()));
        type("alpha");
        key(Qt::Key_Return);
        type("beta");
        later(500, [=]() {
            model->insertBlockAfter(1, QStringLiteral("code"));
            later(400, [=]() {
                // the block right after the code block takes "delta"
                const QJsonArray arr = QJsonDocument::fromJson(model->debugSnapshot().toUtf8()).array();
                int codeRow = -1;
                for (int i = 0; i < arr.size(); ++i)
                    if (arr.at(i).toObject().value(QLatin1String("type")).toString() == QLatin1String("code")) codeRow = i;
                if (codeRow + 1 >= arr.size())
                    model->insertBlockAfter(codeRow, QStringLiteral("paragraph"));
                else
                    model->forceFocus(arr.at(codeRow + 1).toObject().value(QLatin1String("id")).toString(), 0);
            later(500, [=]() {
                dlog(QStringLiteral("DRIVE editor-keys setup %1 selected=%2 focus=%3").arg(order()).arg(model->selectedCount()).arg(focused()));
                type("delta");
                key(Qt::Key_Up);   // delta -> code block: block mode
                later(300, [=]() {
                    check(model->selectedCount() == 1 && focused() != QLatin1String("blockEdit"),
                          QStringLiteral("up into a code block selects it (selected=%1 focus=%2)").arg(model->selectedCount()).arg(focused()));
                    key(Qt::Key_Up);   // beta
                    key(Qt::Key_Return);
                    later(300, [=]() {
                        check(model->selectedCount() == 0 && focused() == QLatin1String("blockEdit"),
                              QStringLiteral("enter edits the text block (focus=%1)").arg(focused()));
                        key(Qt::Key_Escape);
                        later(200, [=]() {
                            check(model->selectedCount() == 1, QStringLiteral("esc selects the block"));
                            key(Qt::Key_Up, Qt::ControlModifier | Qt::ShiftModifier);
                            later(400, [=]() {
                                check(order().startsWith(QLatin1String("paragraph:beta,paragraph:alpha,code")),
                                      QStringLiteral("ctrl+shift+up moves it (%1)").arg(order()));
                                key(Qt::Key_Return);
                                later(300, [=]() {
                                    key(Qt::Key_1, Qt::ControlModifier | Qt::AltModifier);
                                    later(400, [=]() {
                                        check(order().startsWith(QLatin1String("heading:beta")),
                                              QStringLiteral("ctrl+alt+1 makes a heading (%1)").arg(order()));
                                        key(Qt::Key_Up, Qt::AltModifier);
                                        later(300, [=]() {
                                            check(focused() == QLatin1String("titleInput"), QStringLiteral("alt+up goes to the title (focus=%1)").arg(focused()));
                                            key(Qt::Key_Down);
                                            later(300, [=]() {
                                                check(focused() == QLatin1String("blockEdit"), QStringLiteral("down from the title enters the blocks (focus=%1)").arg(focused()));
                                                key(Qt::Key_End);
                                                key(Qt::Key_Right);   // end of beta -> start of alpha
                                                type("X");
                                                later(600, [=]() {
                                                    check(order().contains(QLatin1String("paragraph:Xalpha")),
                                                          QStringLiteral("right at the end goes to the next block (%1)").arg(order()));
                                                    const int rowsBefore = model->rowCount();
                                                    const qreal yBefore = window->activeFocusItem()
                                                        ? window->activeFocusItem()->property("cursorRectangle").toRectF().y() : -1;
                                                    key(Qt::Key_Return, Qt::ShiftModifier);
                                                    type("Y");
                                                    later(600, [=]() {
                                                        const qreal yAfter = window->activeFocusItem()
                                                            ? window->activeFocusItem()->property("cursorRectangle").toRectF().y() : -1;
                                                        check(model->rowCount() == rowsBefore
                                                                  && order().contains(QLatin1String("paragraph:X\nYalpha"))
                                                                  && yAfter > yBefore,
                                                              QStringLiteral("shift+enter stays in block & moves to next line (rows=%1->%2 y=%3->%4 order=%5)")
                                                                  .arg(rowsBefore).arg(model->rowCount())
                                                                  .arg(yBefore).arg(yAfter).arg(order()));
                                                        key(Qt::Key_Down);      // X\nYalpha -> code: block mode
                                                        key(Qt::Key_Return);    // edit the code
                                                        later(300, [=]() {
                                                        check(model->selectedCount() == 0 && focused() != QLatin1String("blockModeKeys"),
                                                              QStringLiteral("enter on a code block edits it (focus=%1)").arg(focused()));
                                                        key(Qt::Key_Escape);
                                                        later(300, [=]() {
                                                        check(model->selectedCount() == 1 && focused() == QLatin1String("blockModeKeys"),
                                                              QStringLiteral("esc in code goes back to block mode (focus=%1)").arg(focused()));
                                                        dlog(QStringLiteral("DRIVE editor-keys done failures=%1").arg(checks->size()));
                                                        QCoreApplication::exit(checks->isEmpty() ? 0 : 6);
                                                        });
                                                        });
                                                    });
                                                });
                                            });
                                            });
                                        });
                                    });
                                });
                            });
                        });
                    });
                });
            });
        });
    });
}

void dndScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) {
        dlog(QStringLiteral("DRIVE FAIL: no editor session"));
        QCoreApplication::exit(4);
        return;
    }
    model->forceFocus(firstBlockId(window), 0);
    QTimer::singleShot(350, window, [window]() {
        typeText(window, QStringLiteral("alpha"));
        QTimer::singleShot(200, window, [window]() {
            sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r"));
            QTimer::singleShot(500, window, [window]() {
                typeText(window, QStringLiteral("beta"));
                QTimer::singleShot(200, window, [window]() {
                    sendWindowKey(window, Qt::Key_Return, QStringLiteral("\r"));
                    QTimer::singleShot(500, window, [window]() {
                        typeText(window, QStringLiteral("gamma"));
                        QTimer::singleShot(300, window, [window]() {
                            dumpState(window, QStringLiteral("dnd-before"));
                            shot(window, shotPath(QStringLiteral("drive_dnd_before.png")));
                            QQuickItem *blocks = blocksViewOf(window);
                            QQuickItem *content = blocks ? blocks->property("contentItem").value<QQuickItem *>() : nullptr;
                            QList<QQuickItem *> rows;
                            if (content)
                                for (QQuickItem *c : content->childItems())
                                    if (c && c->height() > 10)
                                        rows.append(c);
                            dlog(QStringLiteral("DRIVE rows=%1").arg(rows.size()));
                            if (rows.size() < 3) {
                                QCoreApplication::exit(6);
                                return;
                            }
                            QQuickItem *row0 = rows.at(0);
                            const QPointF start(row0->width() - 13, row0->height() / 2);
                            const QPointF startScene = row0->mapToScene(start);
                            const QPointF endScene = rows.at(2)->mapToScene(
                                QPointF(rows.at(2)->width() - 13, rows.at(2)->height() + 10));
                            QMouseEvent press(QEvent::MouseButtonPress, start, startScene,
                                              startScene.toPoint(), Qt::LeftButton, Qt::LeftButton,
                                              Qt::NoModifier);
                            QCoreApplication::sendEvent(window, &press);
                            for (int i = 1; i <= 8; ++i) {
                                const QPointF p = startScene + (endScene - startScene) * (i / 8.0);
                                const QPointF local = row0->mapFromScene(p);
                                QMouseEvent mv(QEvent::MouseMove, local, p, p.toPoint(),
                                               Qt::NoButton, Qt::LeftButton, Qt::NoModifier);
                                QCoreApplication::sendEvent(window, &mv);
                                QCoreApplication::processEvents();
                            }
                            {
                                const QPointF local = row0->mapFromScene(endScene);
                                QMouseEvent rel(QEvent::MouseButtonRelease, local, endScene,
                                                endScene.toPoint(), Qt::LeftButton, Qt::NoButton,
                                                Qt::NoModifier);
                                QCoreApplication::sendEvent(window, &rel);
                            }
                            QTimer::singleShot(700, window, [window]() {
                                dumpState(window, QStringLiteral("dnd-after"));
                                shot(window, shotPath(QStringLiteral("drive_dnd_after.png")));
                                QCoreApplication::exit(0);
                            });
                        });
                    });
                });
            });
        });
    });
}

} // namespace

// Ctrl+V of a copied image (screenshot, browser "Copy image") lands right after the caret's
// block, not at the end of the note; in block mode right after the selected block.
// YAOP_DRIVE_KEEP_CLIPBOARD=1 pastes what wl-copy/xclip put there. Exit code = failures.
void pasteImageScenario(QQuickWindow *window)
{
    EditorModel *model = sessionOf(window);
    if (!model) { QCoreApplication::exit(4); return; }
    auto key = [window](int k, Qt::KeyboardModifiers m = Qt::NoModifier) {
        QTest::keyClick(static_cast<QWindow *>(window), Qt::Key(k), m);
    };
    auto later = [window](int ms, std::function<void()> f) { QTimer::singleShot(ms, window, std::move(f)); };
    auto types = [model]() {
        QStringList out;
        for (const QJsonValue &v : QJsonDocument::fromJson(model->debugSnapshot().toUtf8()).array())
            out << v.toObject().value(QLatin1String("type")).toString();
        return out.join(QLatin1Char(','));
    };
    auto fails = std::make_shared<int>(0);
    auto check = [fails](bool ok, const QString &what) {
        if (!ok) ++*fails;
        dlog(QStringLiteral("DRIVE paste %1 %2").arg(ok ? QStringLiteral("ok") : QStringLiteral("FAIL"), what));
    };
    if (!qEnvironmentVariableIsSet("YAOP_DRIVE_KEEP_CLIPBOARD")) {
        QImage img(48, 32, QImage::Format_RGB32);
        img.fill(QColor(200, 40, 40));
        QGuiApplication::clipboard()->setImage(img);
    }
    window->requestActivate();
    const QString first = firstBlockId(window);
    model->forceFocus(first, 0);
    later(400, [=]() {
        typeText(window, QStringLiteral("uno\ndos\ntres"));
        later(400, [=]() {
            model->forceFocus(first, 3);
            later(300, [=]() {
                const QMimeData *md = QGuiApplication::clipboard()->mimeData();
                dlog(QStringLiteral("DRIVE paste clipboard formats=%1")
                         .arg(md ? md->formats().join(QLatin1Char(',')) : QStringLiteral("(none)")));
                key(Qt::Key_V, Qt::ControlModifier);
                later(600, [=]() {
                    const QString t = types();
                    check(t == QLatin1String("paragraph,image,paragraph,paragraph"),
                          QStringLiteral("text block, after the caret's block: %1").arg(t));
                    model->forceFocus(first, 0);
                    later(300, [=]() {
                        key(Qt::Key_Escape);                         // block mode on the first block
                        later(400, [=]() {
                            key(Qt::Key_V, Qt::ControlModifier);
                            later(600, [=]() {
                                const QString t2 = types();
                                check(t2 == QLatin1String("paragraph,image,image,paragraph,paragraph"),
                                      QStringLiteral("block mode, after the selected block: %1").arg(t2));
                                QCoreApplication::exit(*fails);
                            });
                        });
                    });
                });
            });
        });
    });
}

int runDrive(QQuickWindow *window, Workspace *ws, const QString &scenario)
{
    QTimer::singleShot(1200, window, [window, ws, scenario]() {
        // Create a scratch note so user data is untouched, then open it.
        const QString id = ws->createObject(QStringLiteral("note"),
                                            QStringLiteral("DRIVE repro scratch"));
        QMetaObject::invokeMethod(window, "openObject", Q_ARG(QVariant, id));
        QTimer::singleShot(1200, window, [window, ws, scenario]() {
            if (!sessionOf(window)) {
                dlog(QStringLiteral("DRIVE FAIL: editor page/session not found"));
                QCoreApplication::exit(4);
                return;
            }
            dlog(QStringLiteral("DRIVE begin %1").arg(scenario));
            if (scenario == QLatin1String("mention"))
                mentionScenario(window, ws);
            else if (scenario == QLatin1String("rename"))
                renameScenario(window, ws);
            else if (scenario == QLatin1String("caret"))
                caretScenario(window, ws);
            else if (scenario == QLatin1String("rename-ui"))
                qEnvironmentVariableIsSet("YAOP_DRIVE_DAILY") ? renameUiDailyScenario(window, ws)
                                                              : renameUiScenario(window, ws);
            else if (scenario == QLatin1String("dnd"))
                dndScenario(window);
            else if (scenario == QLatin1String("keys"))
                keysScenario(window);
            else if (scenario == QLatin1String("journal-unreviewed"))
                journalUnreviewedScenario(window, ws);
            else if (scenario == QLatin1String("journal-keys"))
                journalKeysScenario(window, ws);
            else if (scenario == QLatin1String("writing"))
                writingScenario(window);
            else if (scenario == QLatin1String("journal-record"))
                journalRecordScenario(window, ws);
            else if (scenario == QLatin1String("return"))
                returnScenario(window);
            else if (scenario == QLatin1String("date-mention"))
                dateMentionScenario(window);
            else if (scenario == QLatin1String("nav"))
                navScenario(window);
            else if (scenario == QLatin1String("editor-keys"))
                editorKeysScenario(window);
            else if (scenario == QLatin1String("paste-image"))
                pasteImageScenario(window);
            else
                blackScenario(window);
        });
    });
    return 0;
}

} // namespace pkm

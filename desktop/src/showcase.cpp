#include "showcase.h"
#include "e2e.h"
#include "model.h"
#include "workspace.h"

#include <QFileInfo>
#include <QProcess>
#include <QJsonArray>
#include <QJsonObject>
#include <QImage>
#include <QDir>
#include <QDate>

#include <cmath>

namespace pkm {

QString seedShowcase(Workspace *ws)
{
    auto run = [](const QString &t, bool bold = false, bool code = false) {
        Run r;
        r.text = t;
        r.bold = bold;
        r.code = code;
        return r;
    };
    auto para = [&](const QString &t) { return Block::makeParagraph(newUuid(), { run(t) }); };
    const QString id = ws->createObject(QStringLiteral("note"), QStringLiteral("Showcase of every block"));
    auto obj = e2eObjectById(ws, id);
    if (!obj)
        return id;
    Object o = *obj;

    // A real architectural-style image asset for the media block, book cover, and image viewer.
    QImage img(900, 1200, QImage::Format_RGB32);
    img.fill(QColor("#111318"));
    for (int y = 0; y < img.height(); ++y) {
        for (int x = 0; x < img.width(); ++x) {
            if (y < 420 && x > 140 && x < 760)
                img.setPixelColor(x, y, QColor("#27406b"));
            else if (y >= 460 && y < 780 && x > 140 && x < 460)
                img.setPixelColor(x, y, QColor("#C8F04A"));
            else if (y >= 460 && y < 780 && x >= 500 && x < 760)
                img.setPixelColor(x, y, QColor("#D97A36"));
            else if (y >= 840 && y < 1040 && x > 140 && x < 760)
                img.setPixelColor(x, y, QColor("#1F242D"));
        }
    }
    const QString imgPath = QDir::tempPath() + QStringLiteral("/yaop-showcase.png");
    img.save(imgPath, "PNG");
    const QString assetId = ws->importFileAsAsset(imgPath);

    // Rich specialized objects for Book, Person, Image Viewer, Inbox/Reviewed, Graph & Unlinked Mentions.
    const QString bookId = QStringLiteral("book-showcase");
    const QString personId = QStringLiteral("person-showcase");
    const QString imageId = QStringLiteral("image-showcase");
    const QString nowIso = QDateTime::currentDateTimeUtc().toString(Qt::ISODateWithMs);

    ws->ensureTagObject(QStringLiteral("PKM"));
    ws->ensureTagObject(QStringLiteral("Writing"));
    ws->ensureTagObject(QStringLiteral("Design"));
    ws->ensureTagObject(QStringLiteral("AI"));
    ws->ensureTagObject(QStringLiteral("Coding"));

    {
        Object person;
        person.id = personId;
        person.typeId = TypeId::Person;
        person.title = QStringLiteral("Ana López");
        person.createdAt = nowIso;
        person.updatedAt = nowIso;
        person.properties.insert(QStringLiteral("category"), QStringLiteral("friend"));
        person.properties.insert(QStringLiteral("email"), QStringLiteral("ana@estudionorte.es"));
        person.properties.insert(QStringLiteral("organization"), QStringLiteral("Estudio Norte"));
        person.properties.insert(QStringLiteral("phone"), QStringLiteral("+34 612 345 678"));
        person.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("Design"), QStringLiteral("PKM") });
        Block ph1 = Block::makeParagraph(newUuid(), { run(QStringLiteral("Context")) });
        ph1.type = BlockType::Heading; ph1.level = 2;
        person.blocks = {
            ph1,
            para(QStringLiteral("Product designer collaborating on Swiss grid typography and local-first tools.")),
            para(QStringLiteral("Recommended reading Cómo tomar notas inteligentes for our weekly review workflow.")),
        };
        ws->saveObject(person);
    }

    {
        Object authorPerson;
        authorPerson.id = QStringLiteral("person-author-showcase");
        authorPerson.typeId = TypeId::Person;
        authorPerson.title = QStringLiteral("Sönke Ahrens");
        authorPerson.createdAt = nowIso;
        authorPerson.updatedAt = nowIso;
        authorPerson.properties.insert(QStringLiteral("category"), QStringLiteral("author"));
        authorPerson.blocks = { para(QStringLiteral("Author of How to Take Smart Notes.")) };
        ws->saveObject(authorPerson);

        Object col;
        col.id = QStringLiteral("collection-showcase");
        col.typeId = TypeId::Collection;
        col.title = QStringLiteral("Lecturas 2026");
        col.createdAt = nowIso;
        col.updatedAt = nowIso;
        col.properties.insert(QStringLiteral("items"), QJsonArray{ bookId, personId, QStringLiteral("web-showcase-2") });
        ws->saveObject(col);

        // A whiteboard (spec/whiteboard.md): two objects related by a labelled arrow, a note,
        // a frame and a pen stroke. Open it with --open board-showcase.
        Object boardObj;
        boardObj.id = QStringLiteral("board-showcase");
        boardObj.typeId = QStringLiteral("whiteboard");
        boardObj.title = QStringLiteral("Electromecánica");
        boardObj.createdAt = nowIso;
        boardObj.updatedAt = nowIso;
        auto el = [&](const char *id, const QJsonObject &e) { boardObj.properties.insert(QStringLiteral("wb:") + QLatin1String(id), e); };
        el("f1", QJsonObject{ { "kind", "frame" }, { "x", 20 }, { "y", 10 }, { "w", 640 }, { "h", 330 }, { "z", 0 }, { "title", "Fusión" }, { "color", "gray" } });
        el("o1", QJsonObject{ { "kind", "object" }, { "x", 50 }, { "y", 60 }, { "w", 220 }, { "h", 90 }, { "z", 1 }, { "object_id", bookId }, { "view", "card" } });
        el("o2", QJsonObject{ { "kind", "object" }, { "x", 400 }, { "y", 60 }, { "w", 220 }, { "h", 90 }, { "z", 2 }, { "object_id", personId }, { "view", "card" } });
        el("n1", QJsonObject{ { "kind", "note" }, { "x", 220 }, { "y", 210 }, { "w", 200 }, { "h", 100 }, { "z", 3 }, { "color", "yellow" },
                              { "runs", QJsonArray{ QJsonObject{ { "text", "Su fusión es la electromecánica" } } } } });
        el("e1", QJsonObject{ { "kind", "edge" }, { "from", "o1" }, { "to", "o2" }, { "label", "se fusiona con" }, { "style", "solid" }, { "directed", true }, { "color", "gray" } });
        QJsonArray pts;
        for (int i = 0; i <= 24; ++i)
            pts << i * 6.0 << std::round(18 * std::sin(i / 3.0) * 10) / 10 + 20 << std::round((0.3 + i / 40.0) * 10) / 10;
        el("k1", QJsonObject{ { "kind", "ink" }, { "x", 470 }, { "y", 220 }, { "z", 4 }, { "tool", "pen" }, { "color", "blue" }, { "width", 3 }, { "points", pts } });
        ws->saveObject(boardObj);
    }

    {
        Object book;
        book.id = bookId;
        book.typeId = TypeId::Book;
        book.title = QStringLiteral("Cómo tomar notas inteligentes");
        book.createdAt = nowIso;
        book.updatedAt = nowIso;
        book.properties.insert(QStringLiteral("author"), QStringLiteral("Sönke Ahrens"));
        book.properties.insert(QStringLiteral("status"), QStringLiteral("reading"));
        book.properties.insert(QStringLiteral("genre"), QJsonArray{ QStringLiteral("personal_growth"), QStringLiteral("productivity") });
        book.properties.insert(QStringLiteral("rating"), 4);
        book.properties.insert(QStringLiteral("cover"),
                               QJsonObject{ { "asset_id", assetId }, { "crop_offset_y", 0.5 }, { "is_fit", false } });
        book.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("PKM"), QStringLiteral("Writing") });
        Run mentionAna;
        mentionAna.text = QStringLiteral("Ana López");
        mentionAna.objectId = personId;
        Block bh1 = Block::makeParagraph(newUuid(), { run(QStringLiteral("Key ideas")) });
        bh1.type = BlockType::Heading; bh1.level = 2;
        Block bq = para(QStringLiteral("Writing is not what follows research, learning or studying, it is the medium of all this work."));
        bq.type = BlockType::Quote;
        Block bb1 = Block::makeParagraph(newUuid(), { run(QStringLiteral("Discussed chapter 4 with ")), mentionAna, run(QStringLiteral(" during the sprint review.")) });
        bb1.type = BlockType::BulletList;
        Block bb2 = para(QStringLiteral("Separate fleeting notes, literature notes, and permanent atomic notes."));
        bb2.type = BlockType::BulletList;
        book.blocks = { bh1, bq, bb1, bb2 };
        ws->saveObject(book);
        // one saved version, then an edit, so the history preview has something to compare
        ws->openObject(bookId);
        ws->closeObject(bookId);
        Object edited = *e2eObjectById(ws, bookId);
        edited.blocks.removeAt(3);
        edited.blocks[1].runs = { run(QStringLiteral("Writing is the medium of all this work.")) };
        edited.blocks[1].text = runsToPlainText(edited.blocks[1].runs);
        ws->saveObject(edited);
    }

    {
        Object imObj;
        imObj.id = imageId;
        imObj.typeId = TypeId::Image;
        imObj.title = QStringLiteral("Swiss grid study — composition 04.png");
        imObj.createdAt = nowIso;
        imObj.updatedAt = nowIso;
        imObj.properties.insert(QStringLiteral("asset_id"), assetId);
        imObj.properties.insert(QStringLiteral("file_name"), QStringLiteral("swiss-grid-04.png"));
        imObj.properties.insert(QStringLiteral("mime"), QStringLiteral("image/png"));
        imObj.properties.insert(QStringLiteral("caption"), QStringLiteral("High-contrast poster grid study with lime and amber blocks"));
        imObj.properties.insert(QStringLiteral("source_url"), QStringLiteral("https://yaop.app/studies/grid-04"));
        imObj.properties.insert(QStringLiteral("colors"), QJsonArray{ QStringLiteral("black"), QStringLiteral("blue"), QStringLiteral("green"), QStringLiteral("orange") });
        imObj.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("Design") });
        imObj.blocks = {
            para(QStringLiteral("Reference visual for 0px corners, 1px hairline separation and accent balance.")),
        };
        ws->saveObject(imObj);
    }

    const QString sibling = ws->createObject(QStringLiteral("task"), QStringLiteral("Review the quarterly plan"));
    ws->createObject(QStringLiteral("note"), QStringLiteral("A note with a deliberately long title that must elide or wrap instead of breaking the layout of its card"));

    Run mentionBook;
    mentionBook.text = QStringLiteral("Cómo tomar notas inteligentes");
    mentionBook.objectId = bookId;
    Run mentionPerson;
    mentionPerson.text = QStringLiteral("Ana López");
    mentionPerson.objectId = personId;
    Block linkedIntro = Block::makeParagraph(newUuid(), {
        run(QStringLiteral("Intro paragraph referencing ")), mentionBook,
        run(QStringLiteral(" with notes from ")), mentionPerson, run(QStringLiteral("."))
    });

    Block h1 = Block::makeParagraph(newUuid(), { run(QStringLiteral("Heading one")) });
    h1.type = BlockType::Heading; h1.level = 1;
    Block h2 = h1; h2.id = newUuid(); h2.level = 2; h2.runs = { run(QStringLiteral("Heading two")) };
    Block bullet = para(QStringLiteral("Bullet item with enough text to wrap onto a second line when the window is narrow, to check wrapping")); bullet.type = BlockType::BulletList;
    Block num = para(QStringLiteral("Numbered item")); num.type = BlockType::NumberedList;
    Block todo = para(QStringLiteral("A checked todo")); todo.type = BlockType::Todo; todo.checked = true;
    Block toggle = para(QStringLiteral("Toggle with a child")); toggle.type = BlockType::Toggle;
    Block child = para(QStringLiteral("Hidden child of the toggle")); child.indentLevel = 1;
    Block quote = para(QStringLiteral("A quote that is long enough to need wrapping in a narrow column, just to see it hold together")); quote.type = BlockType::Quote;
    Block callout = para(QStringLiteral("Callout body text")); callout.type = BlockType::Callout; callout.emoji = QStringLiteral("!");
    Block code; code.id = newUuid(); code.type = BlockType::Code; code.language = QStringLiteral("javascript");
    code.text = QStringLiteral("console.log(chi)\nconst veryLongLine = someFunction(argumentNumberOne, argumentNumberTwo, argumentNumberThree);");
    Block math; math.id = newUuid(); math.type = BlockType::Math; math.latex = QStringLiteral("\\int_0^1 x^2\\,dx = \\frac{1}{3}");
    Block table; table.id = newUuid(); table.type = BlockType::Table;
    table.align = { QStringLiteral("left"), QStringLiteral("left"), QStringLiteral("left") };
    table.rows = { { QStringLiteral("Name"), QStringLiteral("Type"), QStringLiteral("Notes") },
                   { QStringLiteral("Alpha"), QStringLiteral("Note"), QStringLiteral("First row") },
                   { QStringLiteral("Beta"), QStringLiteral("Task"), QStringLiteral("Second row, a bit longer") } };
    Block divider; divider.id = newUuid(); divider.type = BlockType::Divider;
    Block bookmark; bookmark.id = newUuid(); bookmark.type = BlockType::Bookmark;
    bookmark.url = QStringLiteral("https://example.com/a/very/long/path/that/keeps/going/and/going");
    bookmark.title = QStringLiteral("Example domain with a long title that has to elide gracefully");
    bookmark.domain = QStringLiteral("example.com");
    Block embed; embed.id = newUuid(); embed.type = BlockType::Embed; embed.objectId = sibling;
    Block image; image.id = newUuid(); image.type = BlockType::Image; image.assetId = assetId;
    image.runs = { run(QStringLiteral("A caption")) };

    o.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("PKM"), QStringLiteral("Design") });
    o.blocks = { linkedIntro, h1, h2, bullet, num, todo, toggle, child,
                 quote, callout, code, math, table, divider, bookmark, embed, image,
                 para(QStringLiteral("Last paragraph after everything.")) };
    ws->saveObject(o);

    // Sets (spec/query.md) so the Sets page has something to show.
    for (const char *t : { "Read the plan", "Call the carpenter", "Renew passport" })
        ws->createObject(QStringLiteral("task"), QString::fromUtf8(t));
    ws->createObject(QStringLiteral("book"), QStringLiteral("The Name of the Wind"));
    {
        // a book template (product §4.3): new books can start from it
        Object tpl;
        tpl.id = QStringLiteral("book-template-showcase");
        tpl.typeId = TypeId::Book;
        tpl.title = QStringLiteral("Reading notes");
        tpl.createdAt = nowIso;
        tpl.updatedAt = nowIso;
        tpl.properties.insert(QStringLiteral("is_template"), true);
        tpl.properties.insert(QStringLiteral("status"), QStringLiteral("to_read"));
        Block h1 = para(QStringLiteral("Why I picked it"));
        h1.type = BlockType::Heading; h1.level = 2;
        Block h2 = para(QStringLiteral("Key ideas"));
        h2.type = BlockType::Heading; h2.level = 2;
        Block b = para(QStringLiteral(""));
        b.type = BlockType::BulletList;
        Block h3 = para(QStringLiteral("Quotes"));
        h3.type = BlockType::Heading; h3.level = 2;
        tpl.blocks = { h1, para(QStringLiteral("")), h2, b, h3 };
        ws->saveObject(tpl);
    }
    {
        Object sapiens;
        sapiens.id = QStringLiteral("book-sapiens-showcase");
        sapiens.typeId = TypeId::Book;
        sapiens.title = QStringLiteral("Sapiens");
        sapiens.createdAt = nowIso;
        sapiens.updatedAt = nowIso;
        sapiens.blocks = { para(QString()) };
        ws->saveObject(sapiens);
    }
    {
        Object wl;
        wl.id = QStringLiteral("web-showcase");
        wl.typeId = TypeId::Web;
        wl.title = QStringLiteral("GLM Coding Plan — AI Coding Powered by GLM-5.1 & GLM-5-Turbo");
        wl.createdAt = nowIso;
        wl.updatedAt = nowIso;
        wl.properties.insert(QStringLiteral("url"), QStringLiteral("https://z.ai/subscribe"));
        wl.properties.insert(QStringLiteral("description"),
                             QStringLiteral("Use GLM models like GLM-5.1 & GLM-5-Turbo for AI coding in Claude Code, Kilo Code, Cline, OpenCode and more."));
        wl.properties.insert(QStringLiteral("cover"),
                             QJsonObject{ { "asset_id", assetId }, { "crop_offset_y", 0.5 }, { "is_fit", false } });
        wl.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("AI"), QStringLiteral("Coding") });
        wl.properties.insert(QStringLiteral("category"), QStringLiteral("tool"));
        wl.properties.insert(QStringLiteral("topics"), QJsonArray{ QStringLiteral("technology"), QStringLiteral("programming") });
        wl.properties.insert(QStringLiteral("reviewed"), false);
        wl.blocks.append(para(QStringLiteral("Notes about this web link and why it is useful.")));
        ws->saveObject(wl);

        Object wl2;
        wl2.id = QStringLiteral("web-showcase-2");
        wl2.typeId = TypeId::Web;
        wl2.title = QStringLiteral("Local-First Software: You Own Your Data, in spite of the Cloud");
        wl2.createdAt = nowIso;
        wl2.updatedAt = nowIso;
        wl2.properties.insert(QStringLiteral("url"), QStringLiteral("https://www.inkandswitch.com/local-first/"));
        wl2.properties.insert(QStringLiteral("description"),
                              QStringLiteral("Seven ideals for local-first software: fast, multi-device, offline, collaborative, long-term, private, and user-controlled."));
        wl2.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("PKM") });
        wl2.properties.insert(QStringLiteral("category"), QStringLiteral("article"));
        wl2.properties.insert(QStringLiteral("topics"), QJsonArray{ QStringLiteral("technology"), QStringLiteral("design") });
        wl2.properties.insert(QStringLiteral("reviewed"), false);
        wl2.blocks.append(para(QStringLiteral("Core inspiration for YAOP's sync and encrypted vault architecture.")));
        ws->saveObject(wl2);

        Object wl3;
        wl3.id = QStringLiteral("web-showcase-reviewed");
        wl3.typeId = TypeId::Web;
        wl3.title = QStringLiteral("Qt 6 QML Best Practices & Scene Graph Architecture");
        wl3.createdAt = nowIso;
        wl3.updatedAt = nowIso;
        wl3.properties.insert(QStringLiteral("url"), QStringLiteral("https://doc.qt.io/qt-6/qtquick-bestpractices.html"));
        wl3.properties.insert(QStringLiteral("description"), QStringLiteral("Performance and declarative structure guidelines for Qt Quick desktop apps."));
        wl3.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("Coding") });
        wl3.properties.insert(QStringLiteral("category"), QStringLiteral("docs"));
        wl3.properties.insert(QStringLiteral("topics"), QJsonArray{ QStringLiteral("programming") });
        wl3.properties.insert(QStringLiteral("reviewed"), true);
        wl3.blocks.append(para(QStringLiteral("Reviewed and filed for desktop reference.")));
        ws->saveObject(wl3);

        const struct { const char *id, *title, *cat; QStringList topics; QStringList tags; } more[] = {
            { "web-yt-1", "Building a QML editor from scratch", "video", { "programming", "design" }, { "Coding" } },
            { "web-yt-2", "Zettelkasten in 10 minutes", "video", { "productivity" }, { "PKM" } },
            { "web-tut-1", "Scene graph tutorial", "tutorial", { "programming" }, { "Coding" } },
            { "web-blog-1", "Why local-first wins", "blog_post", { "technology", "design" }, { "PKM" } },
            { "web-rec-1", "Pan de masa madre", "recipe", { "food" }, {} },
            { "web-info-1", "Color theory infographic", "infographic", { "design" }, { "Design" } },
        };
        for (const auto &m : more) {
            Object w;
            w.id = QString::fromUtf8(m.id);
            w.typeId = TypeId::Web;
            w.title = QString::fromUtf8(m.title);
            w.createdAt = nowIso;
            w.updatedAt = nowIso;
            w.properties.insert(QStringLiteral("url"), QStringLiteral("https://example.org/") + w.id);
            w.properties.insert(QStringLiteral("category"), QString::fromUtf8(m.cat));
            w.properties.insert(QStringLiteral("topics"), QJsonArray::fromStringList(m.topics));
            w.properties.insert(QStringLiteral("tags"), QJsonArray::fromStringList(m.tags));
            w.properties.insert(QStringLiteral("reviewed"), true);
            ws->saveObject(w);
        }
    }
    {
        // An audio object with a real file (when ffmpeg is installed) for the player.
        const QString wavPath = QDir::tempPath() + QStringLiteral("/yaop-showcase.wav");
        QProcess::execute(QStringLiteral("ffmpeg"), { QStringLiteral("-y"), QStringLiteral("-loglevel"), QStringLiteral("quiet"),
                                                      QStringLiteral("-f"), QStringLiteral("lavfi"), QStringLiteral("-i"),
                                                      QStringLiteral("aevalsrc=sin(330*2*PI*t)*(0.2+0.8*abs(sin(t*0.9))*abs(sin(t*2.3))):d=42"), wavPath });
        const QString audioAsset = QFileInfo::exists(wavPath) ? ws->importFileAsAsset(wavPath) : QString();
        Object au;
        au.id = QStringLiteral("audio-showcase");
        au.typeId = TypeId::Audio;
        au.title = QStringLiteral("Nota de voz · 08:10");
        au.createdAt = nowIso;
        au.updatedAt = nowIso;
        au.properties.insert(QStringLiteral("asset_id"), audioAsset);
        au.properties.insert(QStringLiteral("file_name"), QStringLiteral("nota-de-voz.wav"));
        au.properties.insert(QStringLiteral("mime"), QStringLiteral("audio/wav"));
        au.properties.insert(QStringLiteral("tags"), QJsonArray{ QStringLiteral("PKM") });
        au.blocks.append(para(QStringLiteral("Ideas for the weekly review.")));
        ws->saveObject(au);
    }
    {
        const QString h1 = ws->createObject(QStringLiteral("habit"), QStringLiteral("Leer 30 min"));
        const QString h2 = ws->createObject(QStringLiteral("habit"), QStringLiteral("Beber agua"));
        ws->setObjectProperty(h2, QStringLiteral("habit_kind"), QStringLiteral("count"));
        ws->setObjectProperty(h2, QStringLiteral("habit_goal"), QStringLiteral("8"), QStringLiteral("number"));
        for (int i = 0; i < 6; ++i) {
            const QString d = QDate::currentDate().addDays(-i).toString(Qt::ISODate);
            if (i != 2)
                ws->setHabitDay(h1, d, true);
            ws->setHabitDay(h2, d, 3 + i);
        }
    }
    const QString openTasksSet = ws->createSet(QStringLiteral("Open tasks"),
                  QVariantMap{ { "types", QVariantList{ "task" } },
                               { "filters", QVariantList{ QVariantMap{ { "prop", "status" }, { "op", "neq" }, { "value", "done" } } } },
                               { "sort", QVariantList{ QVariantMap{ { "prop", "@title" }, { "dir", "asc" } } } } });
    const QString booksSet = ws->createSet(QStringLiteral("Books"), QVariantMap{ { "types", QVariantList{ "book" } } });
    ws->setSetActiveView(booksSet, QStringLiteral("gallery"));
    ws->setSetActiveView(openTasksSet, QStringLiteral("list"));
    {
        // a page with two queries in it (spec/query.md "Query in a page")
        Object dash;
        dash.id = QStringLiteral("dashboard-showcase");
        dash.typeId = TypeId::Note;
        dash.title = QStringLiteral("Reading dashboard");
        dash.createdAt = nowIso;
        dash.updatedAt = nowIso;
        Block q1 = Block::makeParagraph(newUuid());
        q1.type = BlockType::Embed;
        q1.objectId = openTasksSet;
        Block q2 = Block::makeParagraph(newUuid());
        q2.type = BlockType::Embed;
        q2.objectId = booksSet;
        dash.blocks = { para(QStringLiteral("What is open this week:")), q1, para(QStringLiteral("Books on the shelf:")), q2 };
        ws->saveObject(dash);
    }
    ws->createTypeView(QStringLiteral("web"), QStringLiteral("Videos"),
                       QVariantMap{ { "filters", QVariantList{ QVariantMap{ { "prop", "category" }, { "op", "eq" }, { "value", "video" } } } } },
                       QStringLiteral("list"));
    ws->createTypeView(QStringLiteral("web"), QStringLiteral("To read"),
                       QVariantMap{ { "filters", QVariantList{ QVariantMap{ { "prop", "reviewed" }, { "op", "is_false" } } } } },
                       QStringLiteral("gallery"));
    return id;
}

} // namespace pkm

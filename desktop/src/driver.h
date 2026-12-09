#pragma once

#include <QString>

class QQuickWindow;

namespace pkm {

class Workspace;

// Hidden diagnostics: --drive <scenario> runs a scripted sequence against the
// live UI (synthetic key events), capturing per-step screenshots and model
// snapshots. Scenarios: "black" (block merge + enter, the invisible-text
// repro), "mention" ("@" inline trigger). Creates its own scratch object.
// Output dir defaults to /tmp; YAOP_DRIVE_DIR redirects it.
int runDrive(QQuickWindow *window, Workspace *ws, const QString &scenario);

} // namespace pkm

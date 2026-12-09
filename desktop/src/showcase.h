#pragma once

#include <QString>

namespace pkm {

class Workspace;

// Visual-QA fixture (--showcase): one object holding EVERY block type plus a few sibling
// objects (task, journal-like note, image) so each page has content to lay out. Returns the
// showcase object's id.
QString seedShowcase(Workspace *ws);

} // namespace pkm

#pragma once

#include "model.h"

#include <QString>
#include <optional>

namespace pkm {

class Workspace;

// Headless e2e steps (--e2e): CLI steps without UI over a live
// Workspace. `args` is "key=value;key=value" (values may contain spaces).
//   pull-assert : sync and assert every "id=title" pair from args exists locally
//                 (empty title → existence only; titles are never hardcoded here)
//   edit        : edit one object (title + appended block + mention per args), push, pull
//   digest      : write "E2EDIGEST <objectId> <sha256>" per object (and
//                 "E2EDIGEST_COUNT n") to outPath using the merged-state digest
// Returns the process exit code (0 = ok).
int runE2eStep(Workspace *ws, const QString &step, const QString &args, const QString &outPath);

// The object as stored locally (no open editor overlay), for the CLI fixtures.
std::optional<Object> e2eObjectById(Workspace *ws, const QString &id);

} // namespace pkm

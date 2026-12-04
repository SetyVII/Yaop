#pragma once

// Codec/ops self-test battery and performance budgets (§17.2).
// Run with: ./yaop --selftest  or  ./yaop --bench
namespace pkm::selftest {
int runAll();
int runBench();
}

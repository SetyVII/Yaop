//go:build !(linux || darwin || freebsd)

package api

func diskFree(string) (uint64, bool) { return 0, false }

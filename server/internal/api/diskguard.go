package api

import (
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"
)

// DefaultMinFreeBytes is the disk reserve below which the server refuses new
// writes with 507 insufficient_storage: SQLite out of disk fails every route,
// reads included, so writes stop while there is still room to serve pulls.
const DefaultMinFreeBytes = 512 << 20

// diskGuard answers "is there room to write?" from a statfs cached for a few
// seconds, so a push costs no syscall on the hot path.
type diskGuard struct {
	dir     string
	minFree uint64

	mu        sync.Mutex
	checkedAt time.Time
	free      uint64
	known     bool
	warned    bool
}

const diskGuardTTL = 5 * time.Second

// room reports the free bytes and whether writes may go on. An unknown free
// size (unsupported OS, statfs error) never blocks.
func (g *diskGuard) room() (uint64, bool) {
	if g == nil || g.dir == "" {
		return 0, true
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if time.Since(g.checkedAt) > diskGuardTTL {
		g.free, g.known = diskFree(g.dir)
		g.checkedAt = time.Now()
	}
	if !g.known || g.free >= g.minFree {
		g.warned = false
		return g.free, true
	}
	if !g.warned {
		log.Printf("Warning: data disk low (%d MiB free, reserve %d MiB): refusing pushes and uploads", g.free>>20, g.minFree>>20)
		g.warned = true
	}
	return g.free, false
}

// isStorageWrite marks the requests that grow the database.
func isStorageWrite(r *http.Request) bool {
	switch r.Method {
	case http.MethodPost:
		return r.URL.Path == "/v1/sync/push" || r.URL.Path == "/v1/sync/bootstrap"
	case http.MethodPut, http.MethodPatch:
		return strings.HasPrefix(r.URL.Path, "/v1/assets/")
	}
	return false
}

func writeInsufficientStorage(w http.ResponseWriter, free uint64) {
	writeJSONMessage(w, http.StatusInsufficientStorage, "insufficient_storage",
		fmt.Sprintf("The server is out of disk space (%d MiB free): free space on the server and sync will resume", free>>20))
}

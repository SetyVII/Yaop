package api

import (
	"net/http"
	"os"
	"strings"
	"testing"
)

// Below the reserve, writes get 507 insufficient_storage and reads keep working.
func TestDiskGuard_RefusesWritesKeepsReads(t *testing.T) {
	srv, _, token, cleanup := setupTestServer(t)
	defer cleanup()
	srv.SetDataDir(os.TempDir(), 1<<62) // no disk has this much free
	h := srv.Handler()

	rec := doRequest(t, h, "POST", "/v1/sync/push", token, []byte(`{"ops":[]}`), "application/json")
	if rec.Code != http.StatusInsufficientStorage || !strings.Contains(rec.Body.String(), "insufficient_storage") {
		t.Fatalf("push: %d %s", rec.Code, rec.Body.String())
	}
	rec = doRequestRaw(t, h, "PUT", "/v1/assets/w1/upload", token, []byte("x"), "Upload-Offset", "0", "Upload-Length", "1")
	if rec.Code != http.StatusInsufficientStorage {
		t.Fatalf("upload: %d %s", rec.Code, rec.Body.String())
	}
	rec = doRequest(t, h, "POST", "/v1/sync/pull", token, []byte(`{"since_seq":0}`), "application/json")
	if rec.Code != http.StatusOK {
		t.Fatalf("pull must keep working: %d %s", rec.Code, rec.Body.String())
	}
}

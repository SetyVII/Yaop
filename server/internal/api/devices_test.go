package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDevices_EnrollUseRevoke(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()

	rec := doRequest(t, h, "POST", "/v1/devices/enroll", master, []byte(`{"device_id":"android-1","name":"Tablet"}`), "application/json")
	if rec.Code != http.StatusOK {
		t.Fatalf("enroll: %d %s", rec.Code, rec.Body.String())
	}
	var enrolled struct{ Token string }
	_ = json.Unmarshal(rec.Body.Bytes(), &enrolled)
	if len(enrolled.Token) != 64 {
		t.Fatalf("token: %q", enrolled.Token)
	}
	if rec := doRequest(t, h, "GET", "/v1/sync/status", enrolled.Token, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("device token must sync: %d", rec.Code)
	}
	if rec := doRequest(t, h, "POST", "/v1/devices/enroll", enrolled.Token, []byte(`{"device_id":"evil"}`), "application/json"); rec.Code != http.StatusForbidden {
		t.Fatalf("a device must not enroll others: %d", rec.Code)
	}
	if rec := doRequest(t, h, "DELETE", "/v1/devices/android-1", enrolled.Token, nil, ""); rec.Code != http.StatusForbidden {
		t.Fatalf("a device must not revoke: %d", rec.Code)
	}
	if rec := doRequest(t, h, "DELETE", "/v1/devices/android-1", master, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("revoke: %d", rec.Code)
	}
	if rec := doRequest(t, h, "GET", "/v1/sync/status", enrolled.Token, nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked token must fail: %d", rec.Code)
	}
	list := doRequest(t, h, "GET", "/v1/devices", master, nil, "")
	if list.Code != http.StatusOK || !json.Valid(list.Body.Bytes()) || containsHash(list.Body.String()) {
		t.Fatalf("list: %d %s", list.Code, list.Body.String())
	}
}

func TestDevices_ReEnrollRotatesTokenAndSurvivesRestart(t *testing.T) {
	server, st, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()
	var a, b struct{ Token string }
	_ = json.Unmarshal(doRequest(t, h, "POST", "/v1/devices/enroll", master, []byte(`{"device_id":"pc"}`), "application/json").Body.Bytes(), &a)
	_ = json.Unmarshal(doRequest(t, h, "POST", "/v1/devices/enroll", master, []byte(`{"device_id":"pc"}`), "application/json").Body.Bytes(), &b)
	if rec := doRequest(t, h, "GET", "/v1/sync/status", a.Token, nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("old token must stop working after re-enroll: %d", rec.Code)
	}
	restarted := NewServer(st, "test-server-id", "supersecretbearertokenwiththirtytwocharsmin", nil, "")
	if rec := doRequest(t, restarted.Handler(), "GET", "/v1/sync/status", b.Token, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("device token must survive a restart: %d", rec.Code)
	}
}

func TestAuth_RateLimitsFailedAttempts(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()
	for i := 0; i < authMaxFailures; i++ {
		if rec := doRequest(t, h, "GET", "/v1/sync/status", "wrong-token", nil, ""); rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: %d", i, rec.Code)
		}
	}
	if rec := doRequest(t, h, "GET", "/v1/sync/status", "wrong-token", nil, ""); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("after %d failures invalid tokens get 429: %d", authMaxFailures, rec.Code)
	}
	// Another device of the same household (same public IP) keeps working.
	if rec := doRequest(t, h, "GET", "/v1/sync/status", master, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("valid tokens must pass even from a blocked IP: %d", rec.Code)
	}
}

func TestDevices_EnrolledDeviceCanRevokeAnotherDevice(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()

	var devA, devB struct{ Token string }
	_ = json.Unmarshal(doRequest(t, h, "POST", "/v1/devices/enroll", master, []byte(`{"device_id":"dev-a","name":"Laptop"}`), "application/json").Body.Bytes(), &devA)
	_ = json.Unmarshal(doRequest(t, h, "POST", "/v1/devices/enroll", master, []byte(`{"device_id":"dev-b","name":"Phone"}`), "application/json").Body.Bytes(), &devB)

	// Device A cannot revoke itself (prevents accidental lockout).
	if rec := doRequest(t, h, "DELETE", "/v1/devices/dev-a", devA.Token, nil, ""); rec.Code != http.StatusForbidden {
		t.Fatalf("device must not revoke itself: %d", rec.Code)
	}
	// Device A can revoke device B.
	if rec := doRequest(t, h, "DELETE", "/v1/devices/dev-b", devA.Token, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("device A revoking device B: %d %s", rec.Code, rec.Body.String())
	}
	// Revoked device B immediately loses access and cannot revoke device A.
	if rec := doRequest(t, h, "GET", "/v1/sync/status", devB.Token, nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked device B must fail: %d", rec.Code)
	}
	if rec := doRequest(t, h, "DELETE", "/v1/devices/dev-a", devB.Token, nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("revoked device B must not revoke A: %d", rec.Code)
	}
}

func TestDevices_LocalFirstRunBootstrap(t *testing.T) {
	server, _, _, cleanup := setupTestServer(t)
	defer cleanup()

	postBootstrap := func(h http.Handler, host, remote, origin, secFetch, xff string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "http://"+host+"/v1/devices/bootstrap", bytes.NewReader([]byte(`{"device_id":"web-1","name":"Browser"}`)))
		req.Host = host
		req.RemoteAddr = remote
		req.Header.Set("Content-Type", "application/json")
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if secFetch != "" {
			req.Header.Set("Sec-Fetch-Site", secFetch)
		}
		if xff != "" {
			req.Header.Set("X-Forwarded-For", xff)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	// Without -serve-web, bootstrap is always forbidden and /health stays blind.
	h := server.Handler()
	if rec := postBootstrap(h, "localhost:8765", "127.0.0.1:54321", "http://localhost:8765", "same-origin", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("bootstrap without webRoot must be 403, got %d", rec.Code)
	}

	// Enable bundled web root.
	server.SetWebRoot(t.TempDir())
	h = server.Handler()

	// Cross-origin, proxy-forwarded, or non-local host requests must all be rejected.
	if rec := postBootstrap(h, "localhost:8765", "127.0.0.1:54321", "https://evil.example", "cross-site", ""); rec.Code != http.StatusForbidden || rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("cross-origin bootstrap must be 403 without ACAO: %d acao=%q", rec.Code, rec.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec := postBootstrap(h, "localhost:8765", "127.0.0.1:54321", "http://localhost:8765", "same-origin", "203.0.113.1"); rec.Code != http.StatusForbidden {
		t.Fatalf("proxied bootstrap must be 403, got %d", rec.Code)
	}
	if rec := postBootstrap(h, "yaop.example.com", "127.0.0.1:54321", "https://yaop.example.com", "same-origin", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("non-local host bootstrap must be 403, got %d", rec.Code)
	}

	// Local /health reports needs_setup: true before the first device.
	healthReq := httptest.NewRequest("GET", "http://localhost:8765/health", nil)
	healthReq.Host = "localhost:8765"
	healthReq.RemoteAddr = "172.18.0.1:54321" // Docker bridge private IP
	healthRec := httptest.NewRecorder()
	h.ServeHTTP(healthRec, healthReq)
	var health map[string]any
	_ = json.Unmarshal(healthRec.Body.Bytes(), &health)
	if health["needs_setup"] != true {
		t.Fatalf("expected needs_setup=true on fresh local server, got %v", health)
	}

	// First same-origin local bootstrap succeeds once.
	rec := postBootstrap(h, "localhost:8765", "172.18.0.1:54321", "http://localhost:8765", "same-origin", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("first bootstrap failed: %d %s", rec.Code, rec.Body.String())
	}
	var boot struct {
		DeviceID string `json:"device_id"`
		Token    string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &boot)
	if boot.DeviceID != "web-1" || len(boot.Token) != 64 {
		t.Fatalf("unexpected bootstrap payload: %+v", boot)
	}
	if statusRec := doRequest(t, h, "GET", "/v1/sync/status", boot.Token, nil, ""); statusRec.Code != http.StatusOK {
		t.Fatalf("bootstrapped device token must sync: %d", statusRec.Code)
	}

	// Immediately after, /health no longer advertises needs_setup and second bootstrap gets 409.
	healthRec2 := httptest.NewRecorder()
	h.ServeHTTP(healthRec2, healthReq)
	var health2 map[string]any
	_ = json.Unmarshal(healthRec2.Body.Bytes(), &health2)
	if health2["needs_setup"] == true {
		t.Fatalf("needs_setup must clear after bootstrap, got %v", health2)
	}
	if rec2 := postBootstrap(h, "localhost:8765", "172.18.0.1:54321", "http://localhost:8765", "same-origin", ""); rec2.Code != http.StatusConflict {
		t.Fatalf("second bootstrap must be 409, got %d %s", rec2.Code, rec2.Body.String())
	}
}

func containsHash(body string) bool {
	var v struct {
		Devices []map[string]any `json:"devices"`
	}
	_ = json.Unmarshal([]byte(body), &v)
	for _, d := range v.Devices {
		if h, ok := d["token_hash"].(string); ok && h != "" {
			return true
		}
	}
	return false
}

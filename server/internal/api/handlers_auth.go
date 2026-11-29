package api

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	syncengine "yaop-server/internal/sync"
)

// Username + password sign-in (spec/auth.md). The password only proves who
// asks: the VK still travels sealed by the enrolled device that approves, so
// nothing stored here opens the vault. Pending logins live in memory (5 min).
//
//	GET    /v1/auth/prelogin?username=     {salt, kdf}            public
//	POST   /v1/auth/login                  {login_id} | {token}   public
//	GET    /v1/auth/login/{id}             {state, a_pub}         public (login_id = capability)
//	GET    /v1/auth/login/{id}/transfer    <envelope>             public
//	POST   /v1/auth/login/{id}/enroll      {device_id, token}     public
//	GET    /v1/auth/logins                 pending list           device
//	POST   /v1/auth/login/{id}/answer      {a_pub}                device
//	POST   /v1/auth/login/{id}/approve     <envelope> + enroll    device
//	POST   /v1/auth/login/{id}/deny                               device
//	GET|PUT|DELETE /v1/auth/account                               device

// LoginTTL bounds a pending sign-in.
const LoginTTL = 5 * time.Minute

// MaxPendingLogins caps sign-ins waiting for approval at once.
const MaxPendingLogins = 3

type loginKdf struct {
	Alg string `json:"alg"`
	M   uint32 `json:"m"`
	T   uint32 `json:"t"`
	P   uint8  `json:"p"`
}

var defaultLoginKdf = loginKdf{Alg: "argon2id", M: 65536, T: 3, P: 1}

func (k loginKdf) ok() bool {
	return k.Alg == "argon2id" && k.M >= defaultLoginKdf.M && k.T >= defaultLoginKdf.T && k.P == 1
}

// loginAccount is the stored account: verifiers only, never auth_key itself.
type loginAccount struct {
	Username       string   `json:"username"`
	Salt           string   `json:"salt"`
	Kdf            loginKdf `json:"kdf"`
	AuthVerifier   string   `json:"auth_verifier"`
	RecoveryVerify string   `json:"recovery_verifier"`
}

type pendingLogin struct {
	id, ephPub, name, platform, createdAt string
	expires                               time.Time
	aPub, answeredBy                      string
	state                                 string // pending | answered | approved | denied
	transfer                              []byte
	enrollHash                            string
}

type loginBook struct {
	mu sync.Mutex
	m  map[string]*pendingLogin
}

// liveLocked drops expired rows and returns the rest; the caller holds mu.
func (b *loginBook) liveLocked() map[string]*pendingLogin {
	now := time.Now()
	for id, l := range b.m {
		if now.After(l.expires) {
			delete(b.m, id)
		}
	}
	return b.m
}

var usernameRe = regexp.MustCompile(`^[a-z0-9._-]{3,32}$`)

func normalizeUsername(s string) (string, bool) {
	b := []byte(s)
	for i, c := range b {
		if c >= 'A' && c <= 'Z' {
			b[i] = c + ('a' - 'A')
		}
	}
	return string(b), usernameRe.Match(b)
}

// SetLoginPepper sets the secret mixed into the stored verifiers; it lives in
// a file next to the database, never inside it.
func (s *Server) SetLoginPepper(p []byte) { s.pepper = append([]byte(nil), p...) }

func (s *Server) verifier(key string) string {
	raw, _ := hex.DecodeString(key)
	m := hmac.New(sha256.New, s.pepper)
	m.Write(raw)
	return hex.EncodeToString(m.Sum(nil))
}

func (s *Server) loadAccount() (loginAccount, bool) {
	var a loginAccount
	if err := s.store.Get("system", "account", &a); err != nil || a.Username == "" {
		return loginAccount{}, false
	}
	return a, true
}

func requireDevice(w http.ResponseWriter, r *http.Request) (string, bool) {
	id, _ := r.Context().Value(ctxDevice).(string)
	if r.Context().Value(ctxRole) != roleDevice || id == "" {
		writeJSONMessage(w, http.StatusForbidden, "forbidden_device", "a device token is required")
		return "", false
	}
	return id, true
}

// isPublicAuth lists the sign-in endpoints a device without a token reaches.
func isPublicAuth(r *http.Request) bool {
	p := r.URL.Path
	switch r.Method {
	case http.MethodGet:
		return p == "/v1/auth/prelogin" || strings.HasPrefix(p, "/v1/auth/login/")
	case http.MethodPost:
		return p == "/v1/auth/login" || (strings.HasPrefix(p, "/v1/auth/login/") && strings.HasSuffix(p, "/enroll"))
	}
	return false
}

// --- account (enrolled device) ---

func (s *Server) handleAccountPut(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireDevice(w, r); !ok {
		return
	}
	var req struct {
		Username    string   `json:"username"`
		Salt        string   `json:"salt"`
		Kdf         loginKdf `json:"kdf"`
		AuthKey     string   `json:"auth_key"`
		RecoveryKey string   `json:"recovery_key"`
	}
	if serr := decodeJSON(w, r, &req, 4096); serr != nil {
		writeSyncError(w, serr)
		return
	}
	u, okU := normalizeUsername(req.Username)
	salt, errSalt := base64.RawURLEncoding.DecodeString(req.Salt)
	switch {
	case !okU:
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "username must match [a-z0-9._-]{3,32}")
	case errSalt != nil || len(salt) != 16:
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "salt must be 16 bytes in base64url without padding")
	case !req.Kdf.ok():
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "kdf must be argon2id with m>=65536, t>=3, p=1")
	case !validEnrollKey(req.AuthKey) || !validEnrollKey(req.RecoveryKey):
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "auth_key and recovery_key must be 64 lowercase hex")
	default:
		acc := loginAccount{Username: u, Salt: req.Salt, Kdf: req.Kdf,
			AuthVerifier: s.verifier(req.AuthKey), RecoveryVerify: s.verifier(req.RecoveryKey)}
		if err := s.store.Put("system", "account", acc); err != nil {
			writeJSONMessage(w, http.StatusInternalServerError, "internal", "could not store the account")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *Server) handleAccountGet(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireDevice(w, r); !ok {
		return
	}
	acc, ok := s.loadAccount()
	if !ok {
		writeJSONMessage(w, http.StatusNotFound, "not_found", "password sign-in is off")
		return
	}
	jsonResponse(w, http.StatusOK, map[string]any{"username": acc.Username, "kdf": acc.Kdf})
}

func (s *Server) handleAccountDelete(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireDevice(w, r); !ok {
		return
	}
	if err := s.store.Delete("system", "account"); err != nil {
		writeJSONMessage(w, http.StatusInternalServerError, "internal", "could not delete the account")
		return
	}
	s.logins.mu.Lock()
	s.logins.m = map[string]*pendingLogin{}
	s.logins.mu.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

// --- the new device ---

func (s *Server) handlePrelogin(w http.ResponseWriter, r *http.Request) {
	u, ok := normalizeUsername(r.URL.Query().Get("username"))
	if !ok {
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "username must match [a-z0-9._-]{3,32}")
		return
	}
	if acc, found := s.loadAccount(); found && acc.Username == u {
		jsonResponse(w, http.StatusOK, map[string]any{"salt": acc.Salt, "kdf": acc.Kdf})
		return
	}
	// Unknown name: a stable fake salt, so the answer does not reveal it.
	m := hmac.New(sha256.New, s.pepper)
	m.Write([]byte("salt/" + u))
	fake := base64.RawURLEncoding.EncodeToString(m.Sum(nil)[:16])
	jsonResponse(w, http.StatusOK, map[string]any{"salt": fake, "kdf": defaultLoginKdf})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username    string `json:"username"`
		AuthKey     string `json:"auth_key"`
		RecoveryKey string `json:"recovery_key"`
		EphPub      string `json:"eph_pub"`
		DeviceID    string `json:"device_id"`
		Name        string `json:"name"`
		Platform    string `json:"platform"`
	}
	if serr := decodeJSON(w, r, &req, 4096); serr != nil {
		writeSyncError(w, serr)
		return
	}
	u, okU := normalizeUsername(req.Username)
	req.Name = strings.TrimSpace(req.Name)
	recovery := req.RecoveryKey != ""
	switch {
	case !okU || !validEnrollKey(req.AuthKey):
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "username and a 64-hex auth_key are required")
		return
	case req.Platform != "web" && req.Platform != "desktop" && req.Platform != "android":
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "platform must be web, desktop or android")
		return
	case req.Name == "" || len([]rune(req.Name)) > 64:
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "name is required (at most 64 characters)")
		return
	case recovery && (!validEnrollKey(req.RecoveryKey) || req.DeviceID == "" || len(req.DeviceID) > 200):
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "recovery sign-in needs a 64-hex recovery_key and a device_id")
		return
	case !recovery && !validPubKey(req.EphPub):
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "eph_pub must be a 32-byte X25519 public key in base64url without padding")
		return
	}

	ip := clientIP(r)
	if s.loginUserLimit.blocked(u) || s.loginIPLimit.blocked(ip) {
		w.Header().Set("Retry-After", "900")
		writeJSONMessage(w, http.StatusTooManyRequests, "rate_limited", "too many failed sign-ins, try again later")
		return
	}
	acc, found := s.loadAccount()
	good := found && acc.Username == u &&
		subtle.ConstantTimeCompare([]byte(s.verifier(req.AuthKey)), []byte(acc.AuthVerifier)) == 1
	if good && recovery {
		good = subtle.ConstantTimeCompare([]byte(s.verifier(req.RecoveryKey)), []byte(acc.RecoveryVerify)) == 1
	}
	if !good {
		s.loginUserLimit.fail(u)
		s.loginIPLimit.fail(ip)
		writeJSONMessage(w, http.StatusUnauthorized, "bad_credentials", "wrong username or password")
		return
	}

	if recovery {
		s.devices.mu.Lock()
		defer s.devices.mu.Unlock()
		if _, exists := s.devices.devices[req.DeviceID]; exists {
			writeJSONMessage(w, http.StatusConflict, "conflict", "a device with this id already exists")
			return
		}
		token, err := s.mintDeviceTokenLocked(req.DeviceID, req.Name)
		if err != nil {
			writeJSONMessage(w, http.StatusInternalServerError, "internal", err.Error())
			return
		}
		writeJSONResponse(w, http.StatusOK, map[string]string{"device_id": req.DeviceID, "token": token})
		return
	}

	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		writeJSONMessage(w, http.StatusInternalServerError, "internal", "rng failure")
		return
	}
	now := nowUTC()
	l := &pendingLogin{id: hex.EncodeToString(raw), ephPub: req.EphPub, name: req.Name, platform: req.Platform,
		createdAt: now.Format(timeFormat), expires: time.Now().Add(LoginTTL), state: "pending"}
	s.logins.mu.Lock()
	if len(s.logins.liveLocked()) >= MaxPendingLogins {
		s.logins.mu.Unlock()
		w.Header().Set("Retry-After", itoa(int(LoginTTL/time.Second)))
		writeJSONMessage(w, http.StatusTooManyRequests, "rate_limited", "too many sign-ins waiting for approval")
		return
	}
	s.logins.m[l.id] = l
	s.logins.mu.Unlock()
	s.hub.BroadcastLogin(syncengine.LoginNotice{LoginID: l.id, Name: l.name, Platform: l.platform, CreatedAt: l.createdAt})
	jsonResponse(w, http.StatusCreated, map[string]any{
		"login_id": l.id, "expires_at": now.Add(LoginTTL).Format(timeFormat),
	})
}

// withLogin runs fn on a live pending login under the book lock.
func (s *Server) withLogin(w http.ResponseWriter, r *http.Request, fn func(l *pendingLogin)) {
	id := r.PathValue("id")
	if !validPairingID(id) {
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "login_id must be 16 bytes in lowercase hex (32 chars)")
		return
	}
	s.logins.mu.Lock()
	defer s.logins.mu.Unlock()
	l, ok := s.logins.liveLocked()[id]
	if !ok {
		writeJSONMessage(w, http.StatusNotFound, "not_found", "no such sign-in (it may have expired)")
		return
	}
	fn(l)
}

func (s *Server) handleLoginGet(w http.ResponseWriter, r *http.Request) {
	s.withLogin(w, r, func(l *pendingLogin) {
		var aPub any
		if l.aPub != "" {
			aPub = l.aPub
		}
		jsonResponse(w, http.StatusOK, map[string]any{
			"login_id": l.id, "state": l.state, "a_pub": aPub, "has_transfer": l.transfer != nil,
		})
	})
}

func (s *Server) handleLoginTransfer(w http.ResponseWriter, r *http.Request) {
	s.withLogin(w, r, func(l *pendingLogin) {
		if l.transfer == nil {
			writeJSONMessage(w, http.StatusNotFound, "not_found", "the sign-in has not been approved yet")
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", itoa(len(l.transfer)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(l.transfer)
	})
}

func (s *Server) handleLoginEnroll(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DeviceID  string `json:"device_id"`
		Name      string `json:"name"`
		EnrollKey string `json:"enroll_key"`
	}
	if serr := decodeJSON(w, r, &req, 4096); serr != nil {
		writeSyncError(w, serr)
		return
	}
	req.DeviceID = strings.TrimSpace(req.DeviceID)
	if req.DeviceID == "" || len(req.DeviceID) > 200 {
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "device_id is required")
		return
	}
	s.withLogin(w, r, func(l *pendingLogin) {
		if l.state != "approved" {
			writeJSONMessage(w, http.StatusNotFound, "not_found", "the sign-in has not been approved")
			return
		}
		if subtle.ConstantTimeCompare([]byte(hashToken(req.EnrollKey)), []byte(l.enrollHash)) != 1 {
			writeJSONMessage(w, http.StatusForbidden, "forbidden_device", "wrong enroll key")
			return
		}
		s.devices.mu.Lock()
		defer s.devices.mu.Unlock()
		if _, exists := s.devices.devices[req.DeviceID]; exists {
			writeJSONMessage(w, http.StatusConflict, "conflict", "a device with this id already exists")
			return
		}
		token, err := s.mintDeviceTokenLocked(req.DeviceID, req.Name)
		if err != nil {
			writeJSONMessage(w, http.StatusInternalServerError, "internal", err.Error())
			return
		}
		delete(s.logins.m, l.id) // redeemed once
		writeJSONResponse(w, http.StatusOK, map[string]string{"device_id": req.DeviceID, "token": token})
	})
}

// --- the approving device ---

func (s *Server) handleLoginList(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireDevice(w, r); !ok {
		return
	}
	s.logins.mu.Lock()
	out := []map[string]any{}
	for _, l := range s.logins.liveLocked() {
		if l.state == "pending" || l.state == "answered" {
			out = append(out, map[string]any{"login_id": l.id, "name": l.name, "platform": l.platform,
				"eph_pub": l.ephPub, "created_at": l.createdAt})
		}
	}
	s.logins.mu.Unlock()
	jsonResponse(w, http.StatusOK, map[string]any{"logins": out})
}

func (s *Server) handleLoginAnswer(w http.ResponseWriter, r *http.Request) {
	dev, ok := requireDevice(w, r)
	if !ok {
		return
	}
	var req struct {
		APub string `json:"a_pub"`
	}
	if serr := decodeJSON(w, r, &req, 4096); serr != nil {
		writeSyncError(w, serr)
		return
	}
	if !validPubKey(req.APub) {
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "a_pub must be a 32-byte X25519 public key in base64url without padding")
		return
	}
	s.withLogin(w, r, func(l *pendingLogin) {
		if l.state != "pending" && !(l.state == "answered" && l.answeredBy == dev && l.aPub == req.APub) {
			writeJSONMessage(w, http.StatusConflict, "conflict", "another device already answered this sign-in")
			return
		}
		l.aPub, l.answeredBy, l.state = req.APub, dev, "answered"
		jsonResponse(w, http.StatusAccepted, map[string]any{"login_id": l.id, "eph_pub": l.ephPub})
	})
}

func (s *Server) handleLoginApprove(w http.ResponseWriter, r *http.Request) {
	dev, ok := requireDevice(w, r)
	if !ok {
		return
	}
	enrollKey := r.Header.Get("X-YAOP-Enroll-Key")
	if !validEnrollKey(enrollKey) {
		writeJSONMessage(w, http.StatusBadRequest, "bad_request", "X-YAOP-Enroll-Key must be 32 bytes in lowercase hex (64 chars)")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, MaxPairingTransferBytes+1)
	blob, err := io.ReadAll(r.Body)
	if err != nil || len(blob) == 0 || len(blob) > MaxPairingTransferBytes {
		writeJSONMessage(w, http.StatusRequestEntityTooLarge, "too_large",
			"the transfer envelope exceeds "+itoa(MaxPairingTransferBytes)+" bytes or is empty")
		return
	}
	s.withLogin(w, r, func(l *pendingLogin) {
		if l.state != "answered" || l.answeredBy != dev {
			writeJSONMessage(w, http.StatusConflict, "conflict", "answer the sign-in from this device first")
			return
		}
		l.transfer, l.enrollHash, l.state = blob, hashToken(enrollKey), "approved"
		jsonResponse(w, http.StatusCreated, map[string]any{"login_id": l.id, "state": l.state})
	})
}

func (s *Server) handleLoginDeny(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireDevice(w, r); !ok {
		return
	}
	s.withLogin(w, r, func(l *pendingLogin) {
		if l.state == "approved" {
			writeJSONMessage(w, http.StatusConflict, "conflict", "the sign-in was already approved")
			return
		}
		l.state, l.transfer = "denied", nil
		jsonResponse(w, http.StatusOK, map[string]any{"login_id": l.id, "state": l.state})
	})
}

package api

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"yaop-server/internal/simclient"
)

// testAccount is one Argon2id run shared by the tests (64 MiB each is slow).
func testAccount() (salt []byte, authKey string) {
	salt = bytes.Repeat([]byte{7}, 16)
	st, err := simclient.LoginStretch("tribe-ozone-ladder-cousin-vivid-sauce", salt, simclient.DefaultLoginKdf)
	if err != nil {
		panic(err)
	}
	return salt, simclient.LoginAuthKey(st)
}

var testVK = bytes.Repeat([]byte{0x11}, 32)

func jsonBody(v any) []byte { b, _ := json.Marshal(v); return b }

func decode(t *testing.T, b []byte) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("json %q: %v", b, err)
	}
	return m
}

// setupAccount enrolls device A and creates the account from it.
func setupAccount(t *testing.T, h http.Handler, master string) (tokenA, authKey string) {
	t.Helper()
	tokenA = enroll(t, h, master, "dev_a")
	salt, authKey := testAccount()
	rec := doRequest(t, h, "PUT", "/v1/auth/account", tokenA, jsonBody(map[string]any{
		"username": "Sety", "salt": base64.RawURLEncoding.EncodeToString(salt),
		"kdf": simclient.DefaultLoginKdf, "auth_key": authKey, "recovery_key": simclient.LoginRecoveryKey(testVK),
	}), "application/json")
	if rec.Code != http.StatusNoContent {
		t.Fatalf("account put: %d %s", rec.Code, rec.Body.String())
	}
	return tokenA, authKey
}

func keyPair(t *testing.T) (priv, pub []byte) {
	priv = make([]byte, 32)
	_, _ = rand.Read(priv)
	pub, err := simclient.PubFromScalar(priv)
	if err != nil {
		t.Fatal(err)
	}
	return priv, pub
}

func startLogin(t *testing.T, h http.Handler, authKey string, nPub []byte) string {
	t.Helper()
	rec := doRequest(t, h, "POST", "/v1/auth/login", "", jsonBody(map[string]string{
		"username": "sety", "auth_key": authKey, "eph_pub": simclient.EncodePub(nPub), "name": "Firefox on Linux", "platform": "web",
	}), "application/json")
	if rec.Code != http.StatusCreated {
		t.Fatalf("login: %d %s", rec.Code, rec.Body.String())
	}
	return decode(t, rec.Body.Bytes())["login_id"].(string)
}

// The whole sign-in, driven by the reference client: N types the password, A
// answers, both see the same code, A seals the VK, N gets its own token.
func TestLoginApprovedByDevice(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()
	tokenA, _ := setupAccount(t, h, master)

	// N: prelogin gives the real salt, then derives auth_key itself.
	rec := doRequest(t, h, "GET", "/v1/auth/prelogin?username=SETY", "", nil, "")
	pre := decode(t, rec.Body.Bytes())
	salt, _ := base64.RawURLEncoding.DecodeString(pre["salt"].(string))
	st, err := simclient.LoginStretch("tribe-ozone-ladder-cousin-vivid-sauce", salt, simclient.DefaultLoginKdf)
	if err != nil {
		t.Fatal(err)
	}
	nPriv, nPub := keyPair(t)
	id := startLogin(t, h, simclient.LoginAuthKey(st), nPub)

	// A sees it and answers.
	rec = doRequest(t, h, "GET", "/v1/auth/logins", tokenA, nil, "")
	list := decode(t, rec.Body.Bytes())["logins"].([]any)
	if len(list) != 1 || list[0].(map[string]any)["login_id"] != id {
		t.Fatalf("pending list: %s", rec.Body.String())
	}
	ePub, _ := simclient.DecodePub(list[0].(map[string]any)["eph_pub"].(string))
	aPriv, aPub := keyPair(t)
	rec = doRequest(t, h, "POST", "/v1/auth/login/"+id+"/answer", tokenA, jsonBody(map[string]string{"a_pub": simclient.EncodePub(aPub)}), "application/json")
	if rec.Code != http.StatusAccepted {
		t.Fatalf("answer: %d %s", rec.Code, rec.Body.String())
	}

	// N polls, gets a_pub; both codes match.
	rec = doRequest(t, h, "GET", "/v1/auth/login/"+id, "", nil, "")
	state := decode(t, rec.Body.Bytes())
	if state["state"] != "answered" {
		t.Fatalf("state: %v", state)
	}
	gotA, _ := simclient.DecodePub(state["a_pub"].(string))
	sharedN, _ := simclient.X25519Shared(nPriv, gotA)
	sharedA, _ := simclient.X25519Shared(aPriv, ePub)
	if simclient.PairingCode(sharedN) != simclient.PairingCode(sharedA) {
		t.Fatal("codes differ")
	}

	// Enroll before approval is refused.
	enrollBody := jsonBody(map[string]string{"device_id": "dev_n", "name": "Firefox", "enroll_key": simclient.PairingEnrollKey(sharedN)})
	if rec := doRequest(t, h, "POST", "/v1/auth/login/"+id+"/enroll", "", enrollBody, "application/json"); rec.Code != http.StatusNotFound {
		t.Fatalf("enroll before approval: %d", rec.Code)
	}

	// A approves with the sealed VK.
	env, _ := simclient.SealPairingVK(sharedA, id, testVK, 1, nil)
	req := approveReq(id, tokenA, simclient.PairingEnrollKey(sharedA), env)
	if rec := serve(h, req); rec.Code != http.StatusCreated {
		t.Fatalf("approve: %d %s", rec.Code, rec.Body.String())
	}

	// N opens the VK and enrolls once.
	rec = doRequest(t, h, "GET", "/v1/auth/login/"+id+"/transfer", "", nil, "")
	vk, _, err := simclient.OpenPairingVK(sharedN, id, rec.Body.Bytes())
	if err != nil || !bytes.Equal(vk, testVK) {
		t.Fatalf("open vk: %v", err)
	}
	bad := jsonBody(map[string]string{"device_id": "dev_n", "enroll_key": hex.EncodeToString(make([]byte, 32))})
	if rec := doRequest(t, h, "POST", "/v1/auth/login/"+id+"/enroll", "", bad, "application/json"); rec.Code != http.StatusForbidden {
		t.Fatalf("wrong enroll key: %d", rec.Code)
	}
	rec = doRequest(t, h, "POST", "/v1/auth/login/"+id+"/enroll", "", enrollBody, "application/json")
	if rec.Code != http.StatusOK {
		t.Fatalf("enroll: %d %s", rec.Code, rec.Body.String())
	}
	tokenN := decode(t, rec.Body.Bytes())["token"].(string)
	if rec := doRequest(t, h, "GET", "/v1/sync/status", tokenN, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("new token: %d", rec.Code)
	}
	if rec := doRequest(t, h, "POST", "/v1/auth/login/"+id+"/enroll", "", enrollBody, "application/json"); rec.Code != http.StatusNotFound {
		t.Fatalf("second enroll: %d", rec.Code)
	}
}

func approveReq(id, token, enrollKey string, env []byte) *http.Request {
	req, _ := http.NewRequest("POST", "/v1/auth/login/"+id+"/approve", bytes.NewReader(env))
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("X-YAOP-Enroll-Key", enrollKey)
	return req
}

func TestLoginDeniedAndGuards(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()
	tokenA, authKey := setupAccount(t, h, master)
	tokenB := enroll(t, h, master, "dev_b")

	// Approver endpoints need a device token; master and nobody get no further.
	if rec := doRequest(t, h, "GET", "/v1/auth/logins", "", nil, ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous list: %d", rec.Code)
	}
	if rec := doRequest(t, h, "GET", "/v1/auth/logins", master, nil, ""); rec.Code != http.StatusForbidden {
		t.Fatalf("master list: %d", rec.Code)
	}

	_, nPub := keyPair(t)
	id := startLogin(t, h, authKey, nPub)
	_, aPub := keyPair(t)
	_, bPub := keyPair(t)
	doRequest(t, h, "POST", "/v1/auth/login/"+id+"/answer", tokenA, jsonBody(map[string]string{"a_pub": simclient.EncodePub(aPub)}), "application/json")
	if rec := doRequest(t, h, "POST", "/v1/auth/login/"+id+"/answer", tokenB, jsonBody(map[string]string{"a_pub": simclient.EncodePub(bPub)}), "application/json"); rec.Code != http.StatusConflict {
		t.Fatalf("second answer: %d", rec.Code)
	}
	if rec := serve(h, approveReq(id, tokenB, hex.EncodeToString(make([]byte, 32)), []byte{1, 2, 3})); rec.Code != http.StatusConflict {
		t.Fatalf("approve by a device that did not answer: %d", rec.Code)
	}
	if rec := doRequest(t, h, "POST", "/v1/auth/login/"+id+"/deny", tokenB, nil, ""); rec.Code != http.StatusOK {
		t.Fatalf("deny: %d", rec.Code)
	}
	rec := doRequest(t, h, "GET", "/v1/auth/login/"+id, "", nil, "")
	if decode(t, rec.Body.Bytes())["state"] != "denied" {
		t.Fatalf("state after deny: %s", rec.Body.String())
	}

	// At most 3 pending at once (the denied one still counts until it expires).
	startLogin(t, h, authKey, nPub)
	startLogin(t, h, authKey, nPub)
	rec = doRequest(t, h, "POST", "/v1/auth/login", "", jsonBody(map[string]string{
		"username": "sety", "auth_key": authKey, "eph_pub": simclient.EncodePub(nPub), "name": "x", "platform": "web",
	}), "application/json")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("4th pending: %d", rec.Code)
	}

	// A weak kdf is refused on account creation.
	rec = doRequest(t, h, "PUT", "/v1/auth/account", tokenA, jsonBody(map[string]any{
		"username": "sety", "salt": base64.RawURLEncoding.EncodeToString(make([]byte, 16)),
		"kdf": map[string]any{"alg": "argon2id", "m": 1024, "t": 1, "p": 1}, "auth_key": authKey, "recovery_key": authKey,
	}), "application/json")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("weak kdf: %d", rec.Code)
	}
}

func TestLoginBadCredentialsRateLimitAndPrelogin(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()
	_, authKey := setupAccount(t, h, master)
	_, nPub := keyPair(t)

	// Unknown names get a stable fake salt, indistinguishable in shape.
	a := decode(t, doRequest(t, h, "GET", "/v1/auth/prelogin?username=nobody", "", nil, "").Body.Bytes())
	b := decode(t, doRequest(t, h, "GET", "/v1/auth/prelogin?username=nobody", "", nil, "").Body.Bytes())
	if a["salt"] != b["salt"] || a["kdf"] == nil {
		t.Fatalf("fake salt not stable: %v %v", a, b)
	}

	wrong := hex.EncodeToString(bytes.Repeat([]byte{9}, 32))
	try := func(key string) int {
		return doRequest(t, h, "POST", "/v1/auth/login", "", jsonBody(map[string]string{
			"username": "sety", "auth_key": key, "eph_pub": simclient.EncodePub(nPub), "name": "x", "platform": "android",
		}), "application/json").Code
	}
	for i := 0; i < 5; i++ {
		if c := try(wrong); c != http.StatusUnauthorized {
			t.Fatalf("attempt %d: %d", i, c)
		}
	}
	if c := try(authKey); c != http.StatusTooManyRequests {
		t.Fatalf("after 5 failures even the right password waits: %d", c)
	}
}

func TestLoginWithRecoveryPhrase(t *testing.T) {
	server, _, master, cleanup := setupTestServer(t)
	defer cleanup()
	h := server.Handler()
	_, authKey := setupAccount(t, h, master)
	body := func(rk string) []byte {
		return jsonBody(map[string]string{"username": "sety", "auth_key": authKey, "recovery_key": rk,
			"device_id": "dev_new", "name": "Pixel", "platform": "android"})
	}
	if rec := doRequest(t, h, "POST", "/v1/auth/login", "", body(hex.EncodeToString(make([]byte, 32))), "application/json"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong phrase: %d", rec.Code)
	}
	rec := doRequest(t, h, "POST", "/v1/auth/login", "", body(simclient.LoginRecoveryKey(testVK)), "application/json")
	if rec.Code != http.StatusOK {
		t.Fatalf("recovery login: %d %s", rec.Code, rec.Body.String())
	}
	if tok := decode(t, rec.Body.Bytes())["token"].(string); doRequest(t, h, "GET", "/v1/sync/status", tok, nil, "").Code != http.StatusOK {
		t.Fatal("recovery token does not work")
	}
}

func serve(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

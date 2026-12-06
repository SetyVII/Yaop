# Sign-in contract — username + password + device approval

How a new device (web, desktop or phone) joins a vault by typing the server URL, a username and a
password, and how an enrolled device approves it (product §15.3). It is law for every platform;
the reference lives in `server/internal/simclient/login.go` and the vectors in
`spec/fixtures/auth/login.json`.

Principle: **the password authenticates to the server; it never unlocks the vault.** The VK only
reaches the new device sealed by a device that already holds it (same construction as QR
pairing, `spec/crypto.md` §Pairing) or typed as the 24-word phrase. The server stores nothing
derived from the VK that it could open, and never sees the password.

## The account

One account per server (product §13: single-user). It is created or changed from an **enrolled
device** (it already has a device token and the VK); the first device of a server still comes
from the setup QR (`spec/crypto.md` §First device).

### Username

- ASCII only, lowercased by the client before anything else (`A-Z` → `a-z`; nothing else is
  folded).
- After lowercasing it must match `^[a-z0-9._-]{3,32}$`; otherwise the client refuses it and the
  server answers `400 bad_request`.

### Password rule

A pure function `password_ok(password, username)`, the same on every platform. The password is
used **as typed** (UTF-8 bytes, no Unicode normalization: the generated passphrase is ASCII).

- At least **16 code points** (Unicode scalar values, not bytes, not UTF-16 units).
- At least **6 distinct** code points.
- It must not contain the username (compared on the ASCII-lowercased password).

The app offers a **generated passphrase** as the default and suggested choice:

```
passphrase(r) = 6 words from spec/fixtures/crypto/bip39_english.txt joined with "-"
                word i = list[ 11-bit big-endian chunk i of r ]   (r = 9 random bytes; the last 6 bits are unused)
```

6 × 11 = 66 bits. Vectors: `login.json` → `passphrase`.

### Derivation (client side)

```
salt      = 16 random bytes, chosen when the account is created or the password changes
stretched = Argon2id(password_utf8, salt, m = 65536 KiB, t = 3, p = 1, version 0x13, len 32)
auth_key  = hex( HKDF-SHA256(ikm = stretched, salt = "yaop-login/1", info = "auth") )   // 32 bytes → 64 lowercase hex
```

- The parameters travel with the account as `kdf` (below) so they can be raised later; a client
  refuses `m` < 65536, `t` < 3 or `p` ≠ 1 (a malicious server must not be able to make the
  password cheap to guess).
- `p = 1` because libsodium's `crypto_pwhash` (C++) only does one lane.
- Libraries: Go `golang.org/x/crypto/argon2.IDKey`; Kotlin BouncyCastle
  `Argon2BytesGenerator` (`ARGON2_id`, `ARGON2_VERSION_13`); C++ libsodium `crypto_pwhash`
  (`crypto_pwhash_ALG_ARGON2ID13`, opslimit 3, memlimit 67108864); web `hash-wasm` `argon2id`
  (WASM, bundled, never from a CDN).

### Recovery key (no device at hand)

```
recovery_key = hex( HKDF-SHA256(ikm = VK of the current epoch, salt = "yaop-vault/1", info = "login") )
```

A new domain of `spec/crypto.md` §Subkeys that never encrypts: it proves to the server that the
device typed the phrase. It is an HKDF output, so the server learns nothing about the VK. A key
rotation (`spec/crypto.md` §Rotation) must upload the new one.

### Wire

```json
{"username":"sety","salt":"<base64url-no-padding 16B>","kdf":{"alg":"argon2id","m":65536,"t":3,"p":1},"auth_key":"<64 hex>","recovery_key":"<64 hex>"}
```

`PUT /v1/auth/account` with the device's own token. Creates the account or replaces it (new
password = new salt). `DELETE /v1/auth/account` turns password sign-in off. `GET
/v1/auth/account` → `{username, kdf}` or `404`, for Settings.

**What the server stores**: `username`, `salt`, `kdf`, and `HMAC-SHA256(pepper, auth_key)` and
`HMAC-SHA256(pepper, recovery_key)`, where `pepper` is 32 random bytes in a file next to the
database (not inside it). Never the password, never `auth_key` itself.

## Signing in on a new device (N)

```
N                               server                          A (enrolled)
GET  /v1/auth/prelogin?username ─▶ {salt, kdf}
derive auth_key; X25519 (n, N_pub)
POST /v1/auth/login ────────────▶ verify auth_key ─ stream ─────▶ "login_request"
                                  201 {login_id}                 user taps it
                                                    ◀─ answer ── X25519 (a, A_pub)
GET  /v1/auth/login/{id} ───────▶ {a_pub}                        shows code + "is it you?"
shows the same code                                 ◀─ approve ─ sealed VK + enroll key
GET  /v1/auth/login/{id}/transfer ▶ envelope
POST /v1/auth/login/{id}/enroll ─▶ {device_id, token}
```

1. **Prelogin**: `GET /v1/auth/prelogin?username=<u>` → `{salt, kdf}`. For an unknown username
   the server answers a fake but stable salt (`HMAC-SHA256(pepper, "salt/" + u)[0:16]`) with the
   default `kdf`, so the endpoint does not reveal whether the account exists.
2. **Login**: N derives `auth_key`, generates an ephemeral X25519 pair and sends
   `POST /v1/auth/login {username, auth_key, eph_pub, name, platform}` (`eph_pub` base64url
   without padding as in pairing; `name` ≤ 64 chars, e.g. "Firefox on Linux"; `platform` ∈
   `web|desktop|android`).
   - Bad username or `auth_key` → `401 bad_credentials` (same answer for both).
   - Rate limit: 5 failures per username **and** 20 per IP per 15 minutes, then `429` with
     `Retry-After`. A success does not reset the IP counter.
   - At most 3 pending logins at once; a 4th → `429`.
   - Success → `201 {login_id, expires_at}`: `login_id` is 16 random bytes in lowercase hex,
     generated by the server, and is N's only capability (like `pairing_id`). TTL 5 minutes;
     pending logins live only in the server's memory, so a restart drops them and N starts over.
3. **Announce**: the server pushes to every enrolled device's stream
   `{"v":1,"event":"login_request","login":{"login_id":"…","name":"…","platform":"…","created_at":"…"}}`
   (`spec/sync.md` §Stream; best effort, never replayed). A device that was closed sees it with
   `GET /v1/auth/logins` (device token) → `{logins:[{login_id, name, platform, eph_pub,
   created_at}]}`.
4. **Answer**: when the user opens the request on A, A generates its ephemeral pair and sends
   `POST /v1/auth/login/{id}/answer {a_pub}` (device token). The first answer wins; another
   device answering later → `409`.
5. **Code**: both compute `shared = X25519(own_priv, other_pub)` and the 6-digit `code` exactly
   as in pairing step 5. N polls `GET /v1/auth/login/{id}` → `{state, a_pub}` and shows the
   code; A shows the same code, N's `name` and `platform`, and **Approve / Deny**.
   `state` ∈ `pending | answered | approved | denied`.
6. **Approve**: A seals the VK as in pairing step 6 with `pairing_id = login_id` (AAD
   `"pairing/<login_id>"`) and sends the envelope as the raw body of
   `POST /v1/auth/login/{id}/approve` with its token and `X-YAOP-Enroll-Key: <enroll_key>`
   (pairing step 7). Only the device that answered may approve (`409` otherwise). **Deny**
   (any device): `POST /v1/auth/login/{id}/deny`; N then gets `state: denied` and
   says so.
7. **Enroll**: N fetches `GET /v1/auth/login/{id}/transfer` (raw envelope), opens it, checks the
   VK, and calls `POST /v1/auth/login/{id}/enroll {device_id, name, enroll_key}` →
   `{device_id, token}`, with the same answers as `/v1/pairing/{id}/enroll` (`403` wrong key,
   `409` redeemed or existing `device_id`). The login row is deleted.

The new device is an ordinary device from then on: it appears in the devices list and is revoked
the same way.

### Without a device: the phrase

`POST /v1/auth/login {username, auth_key, recovery_key, device_id, name, platform}` (no
`eph_pub`), after N decoded the typed phrase and derived `recovery_key`. Both keys valid →
`200 {device_id, token}` at once; any wrong → `401 bad_credentials`, counted by the same rate
limit.

## Client rules

- The new device never stores the password or `auth_key`; it keeps its device token like a
  paired one.
- N shows "waiting for approval on another device" with the code and a hint to open YAOP on the
  phone, and offers "use my 24-word phrase instead".
- A shows the request as a notification when the app is running (stream) and as a banner on
  open (`GET /v1/auth/logins`). Approve is never the default button.
- The server URL must pass `server_url_ok` (`spec/sync.md` §Server URL, product §22.3).

## Fixtures

`spec/fixtures/auth/login.json`:

| Key | What it checks |
|---|---|
| `username` | lowercasing, accepted and rejected names |
| `password_rule` | accepted and rejected passwords (length in code points, distinct, contains username) |
| `passphrase` | random bytes → 6-word passphrase |
| `kdf` | Argon2id + HKDF: password + salt → `stretched` and `auth_key` (exact hex); weak `kdf` rejected |
| `recovery_key` | test VK → `recovery_key` |
| `transcript` | the login steps 4–7 with fixed keys: `shared`, `code`, envelope, `enroll_key` |

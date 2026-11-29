package simclient

// Username + password sign-in (spec/auth.md). The password only
// authenticates to the server; the VK still arrives sealed by an enrolled
// device (pairing construction) or typed as the phrase.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	"golang.org/x/crypto/hkdf"
)

// LoginSalt is the HKDF salt that turns the Argon2id output into auth_key.
const LoginSalt = "yaop-login/1"

// DomainLogin is the never-encrypting vault subkey sent as recovery_key.
const DomainLogin = "login"

// LoginKdf are the Argon2id parameters travelling with the account.
type LoginKdf struct {
	Alg string `json:"alg"`
	M   uint32 `json:"m"` // KiB
	T   uint32 `json:"t"`
	P   uint8  `json:"p"`
}

// DefaultLoginKdf is the minimum and default: 64 MiB, 3 passes, 1 lane.
var DefaultLoginKdf = LoginKdf{Alg: "argon2id", M: 65536, T: 3, P: 1}

// CheckLoginKdf refuses parameters a malicious server could use to make
// the password cheap to guess.
func CheckLoginKdf(k LoginKdf) error {
	if k.Alg != "argon2id" || k.M < DefaultLoginKdf.M || k.T < DefaultLoginKdf.T || k.P != 1 {
		return fmt.Errorf("simclient: login: weak or unknown kdf %+v", k)
	}
	return nil
}

var usernameRe = regexp.MustCompile(`^[a-z0-9._-]{3,32}$`)

// NormalizeUsername lowercases ASCII and checks the allowed shape.
func NormalizeUsername(s string) (string, error) {
	b := []byte(s)
	for i, c := range b {
		if c >= 'A' && c <= 'Z' {
			b[i] = c + ('a' - 'A')
		}
	}
	u := string(b)
	if !usernameRe.MatchString(u) {
		return "", fmt.Errorf("simclient: login: bad username %q", s)
	}
	return u, nil
}

// PasswordOK is the password rule: ≥ 16 code points, ≥ 6 distinct, and it
// must not contain the (normalized) username.
func PasswordOK(password, username string) bool {
	if !utf8.ValidString(password) || utf8.RuneCountInString(password) < 16 {
		return false
	}
	distinct := map[rune]bool{}
	for _, r := range password {
		distinct[r] = true
	}
	if len(distinct) < 6 {
		return false
	}
	lower := []byte(password)
	for i, c := range lower {
		if c >= 'A' && c <= 'Z' {
			lower[i] = c + ('a' - 'A')
		}
	}
	return username == "" || !strings.Contains(string(lower), username)
}

// Passphrase turns 9 random bytes into 6 BIP39 words joined with "-"
// (the first 66 bits, 11 per word, big-endian).
func (b *Bip39) Passphrase(r []byte) (string, error) {
	if len(r) != 9 {
		return "", fmt.Errorf("simclient: login: passphrase needs 9 random bytes, has %d", len(r))
	}
	words := make([]string, 6)
	for i := range words {
		idx := 0
		for k := 0; k < 11; k++ {
			bit := i*11 + k
			if r[bit/8]&(1<<uint(7-bit%8)) != 0 {
				idx |= 1 << uint(10-k)
			}
		}
		words[i] = b.words[idx]
	}
	return strings.Join(words, "-"), nil
}

// LoginStretch is Argon2id(password, salt) with the account parameters.
func LoginStretch(password string, salt []byte, k LoginKdf) ([]byte, error) {
	if err := CheckLoginKdf(k); err != nil {
		return nil, err
	}
	if len(salt) != 16 {
		return nil, fmt.Errorf("simclient: login: salt must be 16 bytes, has %d", len(salt))
	}
	return argon2.IDKey([]byte(password), salt, k.T, k.M, k.P, 32), nil
}

// LoginAuthKey derives the 64-hex auth_key the server verifies.
func LoginAuthKey(stretched []byte) string {
	r := hkdf.New(sha256.New, stretched, []byte(LoginSalt), []byte("auth"))
	out := make([]byte, 32)
	if _, err := io.ReadFull(r, out); err != nil {
		panic("simclient: login: hkdf: " + err.Error())
	}
	return hex.EncodeToString(out)
}

// LoginRecoveryKey proves to the server that the device typed the phrase.
func LoginRecoveryKey(vk []byte) string {
	return hex.EncodeToString(Subkey(vk, DomainLogin))
}

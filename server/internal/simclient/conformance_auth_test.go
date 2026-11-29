package simclient

// Runs spec/fixtures/auth/login.json against the reference (spec/auth.md).

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

type loginFixture struct {
	Username struct {
		Accepted []struct{ In, Out string } `json:"accepted"`
		Rejected []string                   `json:"rejected"`
	} `json:"username"`
	PasswordRule struct {
		Username string   `json:"username"`
		Accepted []string `json:"accepted"`
		Rejected []struct {
			Password string `json:"password"`
			Why      string `json:"why"`
		} `json:"rejected"`
	} `json:"password_rule"`
	Passphrase []struct{ Random, Passphrase string } `json:"passphrase"`
	Kdf        struct {
		Params  LoginKdf `json:"params"`
		Salt    string   `json:"salt"`
		Vectors []struct {
			Password  string `json:"password"`
			Stretched string `json:"stretched"`
			AuthKey   string `json:"auth_key"`
		} `json:"vectors"`
		RejectedParams []LoginKdf `json:"rejected_params"`
	} `json:"kdf"`
	RecoveryKey struct {
		Vk          string `json:"vk"`
		RecoveryKey string `json:"recovery_key"`
	} `json:"recovery_key"`
	Transcript struct {
		PrivN    string `json:"priv_n"`
		PubN     string `json:"pub_n_b64url"`
		PrivA    string `json:"priv_a"`
		PubA     string `json:"pub_a_b64url"`
		LoginID  string `json:"login_id"`
		Shared   string `json:"shared_hex"`
		Code     string `json:"code"`
		Vk       string `json:"vk"`
		Epoch    uint32 `json:"key_epoch"`
		Nonce    string `json:"nonce"`
		Envelope string `json:"envelope_v1_hex"`
		Enroll   string `json:"enroll_key"`
	} `json:"transcript"`
}

func TestConformanceAuthLogin(t *testing.T) {
	raw, err := os.ReadFile("../../../spec/fixtures/auth/login.json")
	if err != nil {
		t.Fatal(err)
	}
	var f loginFixture
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}

	for _, c := range f.Username.Accepted {
		if got, err := NormalizeUsername(c.In); err != nil || got != c.Out {
			t.Errorf("username %q → %q, %v; want %q", c.In, got, err, c.Out)
		}
	}
	for _, u := range f.Username.Rejected {
		if _, err := NormalizeUsername(u); err == nil {
			t.Errorf("username %q accepted", u)
		}
	}

	for _, p := range f.PasswordRule.Accepted {
		if !PasswordOK(p, f.PasswordRule.Username) {
			t.Errorf("password %q rejected", p)
		}
	}
	for _, c := range f.PasswordRule.Rejected {
		if PasswordOK(c.Password, f.PasswordRule.Username) {
			t.Errorf("password %q accepted (%s)", c.Password, c.Why)
		}
	}

	words, err := os.ReadFile(fixturesDir + "/bip39_english.txt")
	if err != nil {
		t.Fatal(err)
	}
	b, err := NewBip39(strings.Fields(string(words)))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range f.Passphrase {
		if got, err := b.Passphrase(hx(c.Random)); err != nil || got != c.Passphrase {
			t.Errorf("passphrase %s → %q, %v; want %q", c.Random, got, err, c.Passphrase)
		}
	}

	for _, v := range f.Kdf.Vectors {
		st, err := LoginStretch(v.Password, hx(f.Kdf.Salt), f.Kdf.Params)
		if err != nil {
			t.Fatal(err)
		}
		if he(st) != v.Stretched {
			t.Errorf("stretched(%q)\n got  %s\n want %s", v.Password, he(st), v.Stretched)
		}
		if got := LoginAuthKey(st); got != v.AuthKey {
			t.Errorf("auth_key(%q)\n got  %s\n want %s", v.Password, got, v.AuthKey)
		}
	}
	for _, k := range f.Kdf.RejectedParams {
		if CheckLoginKdf(k) == nil {
			t.Errorf("kdf %+v accepted", k)
		}
	}

	if got := LoginRecoveryKey(hx(f.RecoveryKey.Vk)); got != f.RecoveryKey.RecoveryKey {
		t.Errorf("recovery_key\n got  %s\n want %s", got, f.RecoveryKey.RecoveryKey)
	}

	tr := f.Transcript
	pubN, _ := PubFromScalar(hx(tr.PrivN))
	pubA, _ := PubFromScalar(hx(tr.PrivA))
	if EncodePub(pubN) != tr.PubN || EncodePub(pubA) != tr.PubA {
		t.Fatalf("public keys do not match the fixture")
	}
	sharedN, _ := X25519Shared(hx(tr.PrivN), pubA)
	sharedA, _ := X25519Shared(hx(tr.PrivA), pubN)
	if he(sharedN) != tr.Shared || he(sharedA) != tr.Shared {
		t.Fatalf("shared mismatch")
	}
	if PairingCode(sharedN) != tr.Code || PairingEnrollKey(sharedN) != tr.Enroll {
		t.Errorf("code/enroll mismatch: %s %s", PairingCode(sharedN), PairingEnrollKey(sharedN))
	}
	env, err := SealPairingVK(sharedA, tr.LoginID, hx(tr.Vk), tr.Epoch, hx(tr.Nonce))
	if err != nil || he(env) != tr.Envelope {
		t.Fatalf("envelope\n got  %s\n want %s (%v)", he(env), tr.Envelope, err)
	}
	vk, epoch, err := OpenPairingVK(sharedN, tr.LoginID, env)
	if err != nil || he(vk) != tr.Vk || epoch != tr.Epoch {
		t.Errorf("open: %v", err)
	}
	if _, _, err := OpenPairingVK(sharedN, "00000000000000000000000000000000", env); err == nil {
		t.Errorf("envelope opened under another login_id")
	}
}

package sync

import "testing"

// A sign-in request reaches every live stream, including the master's.
func TestHubBroadcastLogin(t *testing.T) {
	h := NewHub()
	phone := h.register("dev_phone", nil)
	pc := h.register("dev_pc", nil)
	h.BroadcastLogin(LoginNotice{LoginID: "c4ca4238a0b923820dcc509a6f75849b", Name: "Firefox", Platform: "web"})
	for _, st := range []*hubStream{phone, pc} {
		f := <-st.sink
		if len(f) != 1 || f[0].Event != "login_request" || f[0].Login == nil || f[0].Login.Name != "Firefox" {
			t.Fatalf("bad frame: %+v", f)
		}
	}
}

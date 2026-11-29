package sync

import "testing"

// A device never gets its own pushes back on the stream; the others do.
func TestHubSkipsOwnEcho(t *testing.T) {
	h := NewHub()
	phone := h.register("dev_phone", nil)
	pc := h.register("dev_pc", nil)

	h.BroadcastOps([]LoggedOp{{Seq: 1, DeviceID: "dev_phone"}, {Seq: 2, DeviceID: "dev_pc"}})

	got := <-pc.sink
	if len(got) != 1 || got[0].Op.Seq != 1 {
		t.Fatalf("pc must see only the phone's op: %+v", got)
	}
	got = <-phone.sink
	if len(got) != 1 || got[0].Op.Seq != 2 {
		t.Fatalf("phone must see only the pc's op: %+v", got)
	}

	h.BroadcastOps([]LoggedOp{{Seq: 3, DeviceID: "dev_phone"}})
	select {
	case f := <-phone.sink:
		t.Fatalf("own echo delivered: %+v", f)
	default:
	}
	if f := <-pc.sink; f[0].Op.Seq != 3 {
		t.Fatalf("pc missed seq 3: %+v", f)
	}
}

// A consumer that cannot keep up is disconnected (it reconnects and catches
// up) instead of silently losing ops.
func TestHubDropsSlowConsumer(t *testing.T) {
	h := NewHub()
	killed := false
	slow := h.register("dev_slow", func() { killed = true })

	for i := 0; i <= cap(slow.sink); i++ {
		h.BroadcastOps([]LoggedOp{{Seq: uint64(i + 1), DeviceID: "dev_other"}})
	}
	select {
	case <-slow.kill:
	default:
		t.Fatal("a full stream must be closed")
	}
	if !killed {
		t.Fatal("onKill must unblock the handler")
	}
	if _, live := h.streams["dev_slow"]; live {
		t.Fatal("the dropped stream is still registered")
	}
	h.unregister(slow)                                            // the handler's deferred cleanup must not panic
	h.BroadcastOps([]LoggedOp{{Seq: 999, DeviceID: "dev_other"}}) // nor later broadcasts
}

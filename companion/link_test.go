package main

import (
	"context"
	"encoding/json"
	"google.golang.org/protobuf/encoding/protowire"
	"net"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func wrap(data []byte, fields ...protowire.Number) []byte {
	for i := len(fields) - 1; i >= 0; i-- {
		data = protowire.AppendBytes(protowire.AppendTag(nil, fields[i], protowire.BytesType), data)
	}
	return data
}
func TestTelemetry(t *testing.T) {
	c := append(wrap([]byte("Freight"), 2), wrap([]byte("Unload"), 4, 1)...)
	c = append(c, 40, 1, 48, 3)
	actor := append(wrap([]byte("Nyx"), 6, 1, 2), wrap([]byte("Levski"), 6, 1, 2)...)
	actor = append(actor, wrap(c, 7, 2)...)
	frame := append(wrap(actor, 6, 2), wrap([]byte("Ironclad"), 3, 2, 1)...)
	var result map[string]any
	if err := json.Unmarshal([]byte(telemetry(frame)), &result); err != nil {
		t.Fatal(err)
	}
	for k, v := range map[string]any{"ship": "Ironclad", "location": "Levski", "title": "Freight", "done": float64(1), "total": float64(3), "objective": "Unload"} {
		if result[k] != v {
			t.Fatal(k, result)
		}
	}
}
func TestDeny(t *testing.T) {
	local := &net.IPNet{IP: net.ParseIP("192.168.10.3"), Mask: net.CIDRMask(24, 32)}
	for _, test := range []struct {
		host, remote string
		want         int
	}{
		{"192.168.10.3:48261", "192.168.10.9:5000", 200},
		{"192.168.10.3:48261", "192.168.11.9:5000", 404},
		{"192.168.10.3:48261", "8.8.8.8:5000", 404},
		{"unexpected.test", "192.168.10.9:5000", 404},
	} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "http://"+test.host+"/pair", nil)
		r.RemoteAddr = test.remote
		new(pairing).handler(local)(w, r)
		if w.Code != test.want {
			t.Fatal(w.Code, test)
		}
	}
}

func TestGameLifecycle(t *testing.T) {
	var pid atomic.Uint32
	passwords := make(chan string)
	events := make(chan string, 8)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go watchGame(ctx, pid.Load, passwords, func(ctx context.Context, pass string) error {
		events <- pass
		<-ctx.Done()
		events <- "stop"
		return ctx.Err()
	}, 5*time.Millisecond)
	wait := func(want string) {
		t.Helper()
		select {
		case got := <-events:
			if got != want {
				t.Fatalf("got %s, expected %s", got, want)
			}
		case <-time.After(time.Second):
			t.Fatal("timed out waiting for", want)
		}
	}
	passwords <- "demo"
	if running.Load() {
		t.Fatal("running before launch")
	}
	pid.Store(1)
	wait("demo")
	pid.Store(0)
	wait("stop")
	pid.Store(2)
	wait("demo")
	pid.Store(3)
	wait("stop")
	wait("demo")
	cancel()
	wait("stop")
}

func TestShortcutGate(t *testing.T) {
	for _, notificationFirst := range []bool{false, true} {
		var g shortcutGate
		now := time.Now()
		if notificationFirst {
			if !g.press(now) || g.sample(now.Add(25*time.Millisecond), true) {
				t.Fatal("duplicate after WM_HOTKEY")
			}
		} else if !g.sample(now, true) || g.press(now.Add(25*time.Millisecond)) {
			t.Fatal("duplicate after foreground check")
		}
		if g.sample(now.Add(2*time.Second), true) {
			t.Fatal("repeated while held")
		}
		if g.sample(now.Add(3*time.Second), false) || !g.sample(now.Add(4*time.Second), true) {
			t.Fatal("release and press")
		}
	}
}

func TestCapturePermission(t *testing.T) {
	sessionNumber.Store(42)
	defer sessionNumber.Store(0)
	defer listening.Store(false)
	if _, ok := remoteRequest(42, "capture:0"); ok {
		t.Fatal("unpaired")
	}
	listening.Store(true)
	for _, cmd := range []string{"capture:0", "capture:5"} {
		if _, ok := remoteRequest(41, cmd); ok {
			t.Fatal("old session")
		}
		if req, ok := remoteRequest(42, cmd); !ok || req.session != 42 || ((req.delay == 0) != (cmd == "capture:0")) {
			t.Fatal(cmd)
		}
	}
	for _, cmd := range []string{"capture:1", "capture:9", "start", "screen", ""} {
		if _, ok := remoteRequest(42, cmd); ok {
			t.Fatal(cmd)
		}
	}
}

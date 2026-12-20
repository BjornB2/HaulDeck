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

func TestCapturePermission(t *testing.T) {
	sessionNumber.Store(42)
	defer sessionNumber.Store(0)
	defer listening.Store(false)
	if _, ok := remoteRequest(42, "capture:0"); ok {
		t.Fatal("unpaired")
	}
	listening.Store(true)
	if _, ok := remoteRequest(41, "capture:0"); ok {
		t.Fatal("old session")
	}
	if req, ok := remoteRequest(42, "capture:0"); !ok || req.session != 42 {
		t.Fatal("paired capture")
	}
	for _, cmd := range []string{"capture:5", "/shot", "capture:1", "capture:9", "start", "screen", ""} {
		if _, ok := remoteRequest(42, cmd); ok {
			t.Fatal(cmd)
		}
	}
}

func TestLocalOnly(t *testing.T) {
	local := &net.IPNet{IP: net.IPv4(127, 0, 0, 1), Mask: net.CIDRMask(8, 32)}
	for _, c := range []struct {
		origin, remote string
		code           int
	}{{site, "127.0.0.1", 204}, {"", "127.0.0.1", 404}, {"https://example.com", "127.0.0.1", 404}, {site, "192.168.1.1", 404}} {
		r := httptest.NewRequest("OPTIONS", "http://127.0.0.1:48261/offer", nil)
		r.RemoteAddr = c.remote + ":5000"
		r.Header.Set("Origin", c.origin)
		w := httptest.NewRecorder()
		new(pairing).handler(local)(w, r)
		if w.Code != c.code {
			t.Fatal(c, w.Code)
		}
	}
}
func TestSparseFrames(t *testing.T) {
	var tr tracker
	for _, c := range []struct {
		data []byte
		want string
	}{{append([]byte{8, 1}, wrap([]byte("Freight"), 2, 2)...), "Freight"}, {[]byte{8, 1}, "Freight"}, {[]byte{8, 2}, ""}, {nil, ""}} {
		var result map[string]any
		json.Unmarshal([]byte(tr.read(wrap(c.data, 6, 2, 7))), &result)
		if result["title"] != c.want {
			t.Fatal(result)
		}
	}
}

func TestOnFootStation(t *testing.T) {
	var hierarchy []byte
	for _, name := range []string{"Stanton", "microTech", "Port Tressler", "Habs"} {
		hierarchy = append(hierarchy, wrap([]byte(name), 1, 2)...)
	}
	var data struct {
		Locations []string
		Ship      string
	}
	if err := json.Unmarshal([]byte(telemetry(wrap(hierarchy, 6, 2, 6))), &data); err != nil || len(data.Locations) != 4 || data.Locations[2] != "Port Tressler" || data.Ship != "" {
		t.Fatalf("%v %v", data, err)
	}
}

func TestSavedPassphrase(t *testing.T) {
	path := t.TempDir() + "/HaulDeck/link.json"
	for _, value := range []string{"example", "replaced", "", ""} {
		if err := storePass(path, value); err != nil || loadPass(path) != value {
			t.Fatalf("config round trip failed: %v", err)
		}
	}
}
func TestReconnectScope(t *testing.T) {
	ip := net.ParseIP("192.168.1.10")
	key := string(make([]byte, 64))
	p := pairing{resumeToken: key, resumeIP: ip.String(), expires: time.Now().Add(time.Minute)}
	if !p.canResume(ip, key) || p.canResume(net.ParseIP("192.168.1.11"), key) || p.canResume(ip, "invalid") {
		t.Fatal("incorrect reconnect scope")
	}
	p.expires = time.Now().Add(-time.Second)
	if p.canResume(ip, key) {
		t.Fatal("expired key accepted")
	}
}

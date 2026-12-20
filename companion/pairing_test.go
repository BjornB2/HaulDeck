package main

import (
	"github.com/pion/webrtc/v4"
	"net"
	"net/http/httptest"
	"testing"
	"time"
)

func TestLocalPairingOrigin(t *testing.T) {
	ip := net.IPv4(127, 0, 0, 1)
	p := new(pairing)
	handler := p.handler(&net.IPNet{IP: ip, Mask: net.CIDRMask(8, 32)})
	for _, test := range []struct {
		origin, remote string
		want           int
	}{
		{site, "127.0.0.1:5000", 204}, {"", "127.0.0.1:5000", 404}, {"https://example.org", "127.0.0.1:5000", 404}, {site, "192.168.1.5:5000", 404},
	} {
		r := httptest.NewRequest("OPTIONS", "http://127.0.0.1:"+port+"/offer", nil)
		r.RemoteAddr = test.remote
		r.Header.Set("Origin", test.origin)
		w := httptest.NewRecorder()
		handler(w, r)
		if w.Code != test.want {
			t.Fatalf("%v got %d", test, w.Code)
		}
	}
}

func TestLocalDataChannel(t *testing.T) {
	if testing.Short() {
		t.Skip("requires local UDP")
	}
	ip := net.IPv4(127, 0, 0, 1)
	var settings webrtc.SettingEngine
	settings.SetIncludeLoopbackCandidate(true)
	settings.SetIPFilter(ip.Equal)
	pc, err := webrtc.NewAPI(webrtc.WithSettingEngine(settings)).NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	defer pc.Close()
	dc, err := pc.CreateDataChannel("hauldeck", nil)
	if err != nil {
		t.Fatal(err)
	}
	msg := make(chan string, 1)
	dc.OnOpen(func() { dc.SendText("local!") })
	dc.OnMessage(func(m webrtc.DataChannelMessage) {
		select {
		case msg <- string(m.Data):
		default:
		}
	})
	offer, err := pc.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = pc.SetLocalDescription(offer); err != nil {
		t.Fatal(err)
	}
	p := pairing{pin: "123456"}
	answer, err := p.connect(ip, ip, offer)
	if err != nil {
		t.Fatal(err)
	}
	if err = pc.SetRemoteDescription(*answer); err != nil {
		t.Fatal(err)
	}
	select {
	case <-time.After(5 * time.Second):
		t.Fatal("no telemetry over loopback")
	case data := <-msg:
		if !listening.Load() {
			t.Fatal(data)
		}
	}
}

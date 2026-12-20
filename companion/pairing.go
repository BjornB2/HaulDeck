package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"github.com/pion/ice/v4"
	"github.com/pion/webrtc/v4"
)

const port = "48261"
const site = "https://bjornb2.github.io"

var running atomic.Bool
var sessionNumber atomic.Uint64

type captureRequest struct {
	session uint64
}
type captureResult struct {
	session uint64
	jpeg    []byte
	failure string
}

var requests = make(chan captureRequest, 1)
var results = make(chan captureResult)

func remoteRequest(id uint64, command string) (captureRequest, bool) {
	if id == 0 || !listening.Load() || id != sessionNumber.Load() {
		return captureRequest{}, false
	}
	return captureRequest{session: id}, command == "capture:0"
}

type pairing struct {
	busy        atomic.Bool
	pin         string
	failures    int
	addresses   []string
	resumeToken string
	resumeIP    string
	expires     time.Time
}

// Only accessed by the peer holding busy. A reload has one minute to
// present the previous tab's random key from the same LAN address.
func (p *pairing) canResume(ip net.IP, token string) bool {
	return len(token) == 64 && time.Now().Before(p.expires) && ip.String() == p.resumeIP && subtle.ConstantTimeCompare([]byte(token), []byte(p.resumeToken)) == 1
}
func (p *pairing) renew() {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		panic(err)
	}
	p.pin = fmt.Sprintf("%06d", n)
	p.failures = 0
	fmt.Println("\n  HAULDECK LINK   /   Game PC")
	fmt.Println("  Pair only your own display. It can request captures of the active game, including overlays.")
	for _, address := range p.addresses {
		fmt.Printf("  Address   %-32s Code   %s\n", address, p.pin)
	}
	fmt.Println("  Enter the address and code under Link. Keep this window open.")
}

func onLAN(local *net.IPNet, remote net.IP) bool {
	ones, bits := local.Mask.Size()
	return bits == 32 && ones > 0 && local.IP.To4() != nil && local.IP.IsPrivate() && remote.To4() != nil && remote.IsPrivate() && local.Contains(remote)
}

func (p *pairing) handler(local *net.IPNet) http.HandlerFunc {
	host := net.JoinHostPort(local.IP.String(), port)
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		addr, _, err := net.SplitHostPort(r.RemoteAddr)
		remote := net.ParseIP(addr)
		loop := local.IP.Equal(net.IPv4(127, 0, 0, 1)) && remote.Equal(local.IP)
		if loop && (r.Header.Get("Origin") != site || r.URL.Path != "/offer") {
			http.NotFound(w, r)
			return
		}
		if err != nil || r.Host != host || (!loop && !onLAN(local, remote)) {
			http.NotFound(w, r)
			return
		}
		origin := r.Header.Get("Origin")
		if origin != "" && origin != site && origin != "http://"+host {
			http.NotFound(w, r)
			return
		}
		if r.URL.Path == "/pair" && r.Method == "GET" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
			fmt.Fprint(w, bridge)
			return
		}
		if r.URL.Path != "/offer" {
			http.NotFound(w, r)
			return
		}
		if origin == site {
			w.Header().Set("Access-Control-Allow-Origin", site)
			w.Header().Set("Access-Control-Allow-Private-Network", "true")
			w.Header().Set("Access-Control-Allow-Methods", "POST")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			if r.Method == "OPTIONS" {
				w.WriteHeader(204)
				return
			}
		}
		if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
			http.NotFound(w, r)
			return
		}
		var offer webrtc.SessionDescription
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&offer) != nil || offer.Type != webrtc.SDPTypeOffer ||
			strings.Count("\n"+offer.SDP, "\nm=") != 1 || !strings.Contains(offer.SDP, "\nm=application ") {
			http.Error(w, "Invalid offer", 400)
			return
		}
		if !p.busy.CompareAndSwap(false, true) {
			http.Error(w, "Busy", 409)
			return
		}
		answer, err := p.connect(local.IP, remote, offer)
		if err != nil {
			p.busy.Store(false)
			http.Error(w, "Pairing failed", 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(answer)
	}
}

// HTTPS browsers that disallow local fetch can use a separate LAN window.
// Only SDP goes through this window. The PIN travels on the data channel.
const bridge = `<!doctype html><meta charset="utf-8"><title>HaulDeck Link</title>
<body>Connecting to HaulDeck…
<script>
const origin="https://bjornb2.github.io";
onmessage=async e=>{
 if(!opener||e.source!==opener||e.origin!==origin||e.data?.type!=="offer")return;
 onmessage=null;
 try{
 const r=await fetch("/offer",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(e.data)});
 opener.postMessage(r.ok?await r.json():{type:"failed"},origin);
 }catch{opener.postMessage({type:"failed"},origin)}
};
opener?.postMessage({type:"ready"},origin);
</script>`

func (p *pairing) connect(local, remote net.IP, offer webrtc.SessionDescription) (*webrtc.SessionDescription, error) {
	var settings webrtc.SettingEngine
	settings.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4})
	settings.SetIncludeLoopbackCandidate(local.IsLoopback())
	settings.SetIPFilter(local.Equal)
	settings.SetRemoteIPFilter(remote.Equal)
	settings.SetICEMulticastDNSMode(ice.MulticastDNSModeDisabled)
	pc, err := webrtc.NewAPI(webrtc.WithSettingEngine(settings)).NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	ok := false
	defer func() {
		if !ok {
			cancel()
			pc.Close()
		}
	}()
	received := make(chan string, 1)
	channel := make(chan *webrtc.DataChannel, 1)
	var claimed, attempted atomic.Bool
	var authenticated atomic.Uint64
	pc.OnConnectionStateChange(func(s webrtc.PeerConnectionState) {
		if s == webrtc.PeerConnectionStateFailed || s == webrtc.PeerConnectionStateClosed || s == webrtc.PeerConnectionStateDisconnected {
			cancel()
		}
	})
	pc.OnDataChannel(func(dc *webrtc.DataChannel) {
		if dc.Label() != "hauldeck" || !claimed.CompareAndSwap(false, true) {
			dc.Close()
			return
		}
		dc.OnClose(cancel)
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			if !attempted.CompareAndSwap(false, true) {
				if msg.IsString && len(msg.Data) == 9 && ctx.Err() == nil {
					if req, valid := remoteRequest(authenticated.Load(), string(msg.Data)); valid {
						select {
						case requests <- req:
						default:
						}
					}
				}
				return
			}
			if !msg.IsString || (len(msg.Data) != 6 && len(msg.Data) != 64) {
				cancel()
				return
			}
			received <- string(msg.Data)
		})
		channel <- dc
	})
	if err = pc.SetRemoteDescription(offer); err != nil {
		return nil, err
	}
	answer, err := pc.CreateAnswer(nil)
	if err != nil {
		return nil, err
	}
	done := webrtc.GatheringCompletePromise(pc)
	if err = pc.SetLocalDescription(answer); err != nil {
		return nil, err
	}
	select {
	case <-done:
	case <-time.After(4 * time.Second):
		return nil, fmt.Errorf("ICE timeout")
	}
	result := pc.LocalDescription()
	ok = true
	go func() {
		defer p.busy.Store(false)
		defer cancel()
		defer pc.Close()
		select {
		case <-ctx.Done():
			return
		case <-time.After(15 * time.Second):
			return
		case code := <-received:
			dc := <-channel
			pair, err := pc.SCTP().Transport().ICETransport().GetSelectedCandidatePair()
			if err != nil || pair == nil || !remote.Equal(net.ParseIP(pair.Remote.Address)) {
				return
			}
			wantsResume := dc.Protocol() == "hauldeck-resume-v1" && !local.IsLoopback()
			resumed := p.canResume(remote, code)
			if !resumed && !(local.IsLoopback() && local.Equal(remote) && code == "local!") && subtle.ConstantTimeCompare([]byte(code), []byte(p.pin)) != 1 {
				p.failures++
				dc.SendText(`{"type":"denied"}`)
				time.Sleep(time.Second)
				if p.failures >= 5 {
					p.renew()
					time.Sleep(10 * time.Second)
				}
				return
			}
			fmt.Println("  Paired with", remote)
			id := sessionNumber.Add(1)
			authenticated.Store(id)
			listening.Store(true)
			p.resumeToken = ""
			if wantsResume || resumed {
				var nonce [32]byte
				rand.Read(nonce[:])
				p.resumeToken = hex.EncodeToString(nonce[:])
				p.resumeIP = remote.String()
				dc.SendText(`{"type":"resume","token":"` + p.resumeToken + `"}`)
			}
			stream(ctx, dc, id)
			p.expires = time.Now().Add(time.Minute)
			listening.Store(false)
			fmt.Println("  Disconnected.")
			p.renew()
		}
	}()
	return result, nil
}

func stream(ctx context.Context, dc *webrtc.DataChannel, id uint64) {
	tick := time.NewTicker(500 * time.Millisecond)
	defer tick.Stop()
	previous := ""
	for {
		current, _ := latest.Load().(string)
		if !running.Load() {
			current = `{"type":"game","remoteCapture":true,"running":false}`
		} else if current == "" {
			reason, _ := telemetryReason.Load().(string)
			current = fmt.Sprintf(`{"type":"game","remoteCapture":true,"running":true,"reason":%q}`, reason)
		}
		if current != previous {
			if dc.SendText(current) != nil {
				return
			}
			previous = current
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case result := <-results:
			if result.session != id {
				continue
			}
			if result.failure != "" {
				data, _ := json.Marshal(map[string]string{"type": "captureError", "message": result.failure})
				if dc.SendText(string(data)) != nil {
					return
				}
				continue
			}
			img := result.jpeg
			if dc.SendText(fmt.Sprintf(`{"type":"image","size":%d}`, len(img))) != nil {
				return
			}
			for len(img) > 0 {
				for dc.BufferedAmount() > 524288 {
					select {
					case <-ctx.Done():
						return
					case <-time.After(25 * time.Millisecond):
					}
				}
				n := min(len(img), 16384)
				if dc.Send(img[:n]) != nil {
					return
				}
				img = img[n:]
			}
			fmt.Println("  Game capture sent to the WebRTC channel.")
		}
	}
}

package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"sync/atomic"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/types/known/emptypb"
)

//go:embed notices.txt
var notices []byte
var listening atomic.Bool

var latest atomic.Value
var telemetryReason atomic.Value

// Decode only the public fields needed by HaulDeck. For repeated locations
// the last element is the most specific entry in the star map hierarchy.
func field(p []byte, path ...protowire.Number) []byte {
	for _, want := range path {
		var match []byte
		for len(p) > 0 {
			n, t, k := protowire.ConsumeTag(p)
			if k < 0 {
				return nil
			}
			p = p[k:]
			nbytes := protowire.ConsumeFieldValue(n, t, p)
			if nbytes < 0 {
				return nil
			}
			if n == want {
				switch t {
				case protowire.BytesType:
					match, _ = protowire.ConsumeBytes(p)
				case protowire.Fixed32Type, protowire.Fixed64Type, protowire.VarintType:
					match = p[:nbytes]
				}
			}
			p = p[nbytes:]
		}
		p = match
	}
	return p
}

type tracker struct {
	revision uint64
	details  []byte
}

func number(p []byte, path ...protowire.Number) uint64 {
	n, _ := protowire.ConsumeVarint(field(p, path...))
	return n
}
func telemetry(frame []byte) string { return new(tracker).read(frame) }
func (t *tracker) read(frame []byte) string {
	state := field(frame, 6, 2)
	tracked := field(state, 7)
	rev := number(tracked, 1)
	if tracked == nil || t.revision != rev {
		*t = tracker{revision: rev}
	}
	if c := field(tracked, 2); c != nil {
		t.details = append([]byte(nil), c...)
	}
	c := t.details
	vehicle := field(frame, 3, 2)
	qt := field(vehicle, 13)
	var locations []string
	for p := field(state, 6); len(p) > 0; {
		n, typ, k := protowire.ConsumeTag(p)
		if k < 0 {
			break
		}
		p = p[k:]
		count := protowire.ConsumeFieldValue(n, typ, p)
		if count < 0 {
			break
		}
		if n == 1 && typ == protowire.BytesType {
			entry, _ := protowire.ConsumeBytes(p)
			locations = append(locations, string(field(entry, 2)))
		}
		p = p[count:]
	}
	report := map[string]any{"type": "telemetry", "remoteCapture": true, "ship": string(field(vehicle, 1)), "location": string(field(state, 6, 1, 2)), "locations": locations, "title": string(field(c, 2)), "issuer": string(field(c, 3)), "objective": string(field(c, 4, 1)), "done": number(c, 5), "total": number(c, 6), "deadline": number(c, 7), "destination": string(field(qt, 4, 2))}
	if n, k := protowire.ConsumeFixed32(field(qt, 5)); k > 0 {
		v := math.Float32frombits(n)
		if v >= 0 && v < 1e8 {
			report["eta"] = math.Round(float64(v))
		}
	}
	if n, k := protowire.ConsumeFixed64(field(qt, 6)); k > 0 {
		v := math.Float64frombits(n)
		if v >= 0 && v < 1e20 {
			report["km"] = math.Round(v / 1000)
		}
	}
	data, _ := json.Marshal(report)
	return string(data)
}
func monitor(parent context.Context, pass string) error {
	conn, err := grpc.NewClient("passthrough:///127.0.0.1:2942", grpc.WithTransportCredentials(insecure.NewCredentials()), grpc.WithNoProxy())
	if err != nil {
		return err
	}
	defer conn.Close()
	ctx := metadata.AppendToOutgoingContext(parent, "authorization", "Bearer "+pass)
	stream, err := conn.NewStream(ctx, &grpc.StreamDesc{ServerStreams: true}, "/sc.game.telemetry.v1.GameTelemetryService/TelemetryStream")
	if err != nil {
		return err
	}
	if err = stream.SendMsg(&emptypb.Empty{}); err != nil {
		return err
	}
	stream.CloseSend()
	defer latest.Store("")
	var cache tracker
	first := true
	for {
		msg := new(emptypb.Empty)
		if err := stream.RecvMsg(msg); err != nil {
			return err
		}
		if first {
			first = false
			fmt.Println("\n  SC telemetry connected.")
			if path, err := configPath(); err != nil || loadPass(path) != pass && storePass(path, pass) != nil {
				fmt.Println("  Could not save passphrase. It will only be used this session.")
			}
		}
		latest.Store(cache.read(msg.ProtoReflect().GetUnknown()))
	}
}

// A process change invalidates both the current stream and its last frame.
func watchGame(parent context.Context, pid func() uint32, passwords <-chan string, read func(context.Context, string) error, interval time.Duration) {
	t := time.NewTicker(interval)
	defer t.Stop()
	current := uint32(0)
	pass := ""
	var stop context.CancelFunc
	var done chan error
	var retry time.Time
	fmt.Println("  Waiting for Star Citizen…")
	for {
		id := pid()
		changed := id != current
		if changed {
			current = id
			running.Store(id != 0)
			if id == 0 {
				fmt.Println("  Game closed. Waiting for Star Citizen…")
			} else {
				fmt.Println("  Star Citizen detected.")
			}
			if done != nil {
				stop()
				<-done
				done = nil
			}
			latest.Store("")
			telemetryReason.Store("password")
			retry = time.Time{}
		}
		if id != 0 && pass != "" && done == nil && time.Now().After(retry) {
			telemetryReason.Store("connecting")
			ctx, cancel := context.WithCancel(parent)
			stop = cancel
			done = make(chan error, 1)
			go func(ch chan error, secret string) { ch <- read(ctx, secret) }(done, pass)
		}
		select {
		case <-parent.Done():
			if done != nil {
				stop()
				<-done
			}
			return
		case <-t.C:
		case pass = <-passwords:
			if done != nil {
				stop()
				<-done
				done = nil
			}
			retry = time.Time{}
			if pass == "" {
				telemetryReason.Store("password")
				latest.Store("")
				if path, err := configPath(); err != nil || storePass(path, "") != nil {
					fmt.Println("  Could not remove local file.")
				} else {
					fmt.Println("  Saved passphrase removed.")
				}
			} else {
				fmt.Println("  Passphrase received. Waiting for SC telemetry.")
			}
		case err := <-done:
			stop()
			done = nil
			retry = time.Now().Add(5 * time.Second)
			telemetryReason.Store("retry")
			if status.Code(err) == codes.Unauthenticated || status.Code(err) == codes.PermissionDenied {
				telemetryReason.Store("rejected")
				fmt.Println("  SC rejected the passphrase. Enter it again. Screenshots remain available.")
				pass = ""
			}
		}
	}
}

package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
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
var images = make(chan []byte)
var latest atomic.Value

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
				case protowire.VarintType:
					match = p[:nbytes]
				}
			}
			p = p[nbytes:]
		}
		p = match
	}
	return p
}
func telemetry(frame []byte) string {
	state := field(frame, 6, 2)
	c := field(state, 7, 2)
	done, _ := protowire.ConsumeVarint(field(c, 5))
	total, _ := protowire.ConsumeVarint(field(c, 6))
	data, _ := json.Marshal(map[string]any{"type": "telemetry", "ship": string(field(frame, 3, 2, 1)), "location": string(field(state, 6, 1, 2)), "title": string(field(c, 2)), "issuer": string(field(c, 3)), "objective": string(field(c, 4, 1)), "done": done, "total": total})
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
	for {
		msg := new(emptypb.Empty)
		if err := stream.RecvMsg(msg); err != nil {
			return err
		}
		latest.Store(telemetry(msg.ProtoReflect().GetUnknown()))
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
			retry = time.Time{}
		}
		if id != 0 && pass != "" && done == nil && time.Now().After(retry) {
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
			fmt.Println("  Telemetry enabled. Enter a replacement passphrase here if needed.")
		case err := <-done:
			stop()
			done = nil
			retry = time.Now().Add(5 * time.Second)
			if status.Code(err) == codes.Unauthenticated || status.Code(err) == codes.PermissionDenied {
				fmt.Println("  SC rejected the passphrase. Enter it again. Screenshots remain available.")
				pass = ""
			}
		}
	}
}

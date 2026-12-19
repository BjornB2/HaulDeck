package main

import (
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/types/known/emptypb"
	"net/http"
	"sync/atomic"
	"time"
)

//go:embed sender.html
var sender []byte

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
func monitor(pass string) error {
	conn, err := grpc.NewClient("passthrough:///127.0.0.1:2942", grpc.WithTransportCredentials(insecure.NewCredentials()), grpc.WithNoProxy())
	if err != nil {
		return err
	}
	defer conn.Close()
	ctx := metadata.AppendToOutgoingContext(context.Background(), "authorization", "Bearer "+pass)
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
func handler(host, key string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.Host != host || r.Method != "GET" {
			http.NotFound(w, r)
			return
		}
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(sender)
		case "/licenses":
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.Write(notices)
		case "/events":
			if r.Header.Get("Authorization") != "Bearer "+key || !listening.CompareAndSwap(false, true) {
				http.Error(w, "Unavailable", 403)
				return
			}
			defer listening.Store(false)
			w.Header().Set("Content-Type", "application/x-ndjson")
			t := time.NewTicker(500 * time.Millisecond)
			defer t.Stop()
			for {
				var value string
				select {
				case <-r.Context().Done():
					return
				case img := <-images:
					value = `{"jpeg":"` + base64.StdEncoding.EncodeToString(img) + `"}`
				case <-t.C:
					value, _ = latest.Load().(string)
					if value == "" {
						value = "null"
					}
				}
				if _, err := fmt.Fprintln(w, value); err != nil {
					return
				}
				w.(http.Flusher).Flush()
			}
		default:
			http.NotFound(w, r)
		}
	}
}

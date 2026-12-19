package main

import (
	"encoding/json"
	"google.golang.org/protobuf/encoding/protowire"
	"net/http/httptest"
	"testing"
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
	for _, host := range []string{"127.0.0.1:1234", "unexpected.test"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "http://"+host+"/events", nil)
		handler("127.0.0.1:1234", "secret")(w, r)
		if w.Code < 400 {
			t.Fatal(w.Code)
		}
	}
}

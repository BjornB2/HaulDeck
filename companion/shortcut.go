package main

import "time"

// Merge Windows notifications and the foreground shortcut check into a
// single press. Retain only a latch and the time of the last capture.
type shortcutGate struct {
	held bool
	last time.Time
}

func (g *shortcutGate) press(now time.Time) bool {
	if !g.last.IsZero() && now.Sub(g.last) < 600*time.Millisecond {
		return false
	}
	g.last = now
	return true
}

func (g *shortcutGate) sample(now time.Time, active bool) bool {
	rising := active && !g.held
	g.held = active
	return rising && g.press(now)
}

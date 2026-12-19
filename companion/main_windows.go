package main

import (
	"bytes"
	"crypto/rand"
	"fmt"
	"github.com/kbinani/screenshot"
	"github.com/lxn/win"
	"golang.org/x/sys/windows"
	"golang.org/x/term"
	"image/jpeg"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

func capture() {
	if !listening.Load() {
		fmt.Println("Pair a receiver first.")
		return
	}
	h := win.GetForegroundWindow()
	var pid uint32
	if h == 0 || win.GetWindowThreadProcessId(h, &pid) == 0 {
		return
	}
	p, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return
	}
	defer windows.CloseHandle(p)
	buf := make([]uint16, 32768)
	n := uint32(len(buf))
	if windows.QueryFullProcessImageName(p, 0, &buf[0], &n) != nil || !strings.EqualFold(filepath.Base(windows.UTF16ToString(buf[:n])), "StarCitizen.exe") {
		fmt.Println("Ignored. Focus Star Citizen.")
		return
	}
	var rect win.RECT
	var origin win.POINT
	if !win.GetClientRect(h, &rect) || !win.ClientToScreen(h, &origin) || rect.Right <= 0 || rect.Bottom <= 0 || int64(rect.Right)*int64(rect.Bottom) > 40000000 {
		return
	}
	if win.GetForegroundWindow() != h {
		return
	}
	img, err := screenshot.Capture(int(origin.X), int(origin.Y), int(rect.Right), int(rect.Bottom))
	var after win.POINT
	var bounds win.RECT
	if err != nil || win.GetForegroundWindow() != h || !win.ClientToScreen(h, &after) || after != origin || !win.GetClientRect(h, &bounds) || bounds != rect {
		return
	}
	var b bytes.Buffer
	if jpeg.Encode(&b, img, &jpeg.Options{Quality: 92}) != nil || b.Len() > 16<<20 {
		fmt.Println("Image too large.")
		return
	}
	select {
	case images <- b.Bytes():
		fmt.Println("Game capture sent.")
	case <-time.After(time.Second):
		fmt.Println("Receiver busy. Try again.")
	}
}
func main() {
	runtime.LockOSThread()
	u := windows.NewLazySystemDLL("user32.dll")
	u.NewProc("SetProcessDpiAwarenessContext").Call(^uintptr(3))
	fmt.Println("HaulDeck Link  |  Ctrl+Alt+F8 captures the active Star Citizen client area, including visible overlays.")
	fmt.Println("Start SC first. Optional Game Telemetry passphrase (hidden). Press Enter for screenshots only.")
	password, err := term.ReadPassword(int(os.Stdin.Fd()))
	fmt.Println()
	if err == nil && len(password) > 0 {
		go func() {
			if monitor(string(password)) != nil {
				fmt.Println("Telemetry stopped. Check game settings and restart Link. Screenshots remain available.")
			}
		}()
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	key := rand.Text()
	server := &http.Server{Handler: handler(l.Addr().String(), key), ReadHeaderTimeout: 5 * time.Second}
	go server.Serve(l)
	url := "http://" + l.Addr().String() + "/#" + key
	fmt.Println("Keep this window open. Close it to stop. Local sender URL (private):", url)
	sys, _ := windows.GetSystemDirectory()
	exec.Command(filepath.Join(sys, "rundll32.exe"), "url.dll,FileProtocolHandler", url).Start()
	ok, _, _ := u.NewProc("RegisterHotKey").Call(0, 1, 0x4003, 0x77)
	if ok == 0 {
		fmt.Println("Hotkey unavailable. Close conflicting apps and restart Link.")
		select {}
	}
	defer u.NewProc("UnregisterHotKey").Call(0, 1)
	var msg win.MSG
	for win.GetMessage(&msg, 0, 0, 0) > 0 {
		if msg.Message == 0x312 && msg.WParam == 1 {
			capture()
		}
	}
}

package main

import (
	"bytes"
	"context"
	"fmt"
	"image/jpeg"
	"log"
	"net"
	"net/http"
	"os"
	"runtime"
	"strings"
	"time"
	"unsafe"

	"github.com/kbinani/screenshot"
	"github.com/lxn/win"
	"golang.org/x/sys/windows"
	"golang.org/x/term"
)

// Use the same process snapshot for launch detection and for matching the
// foreground PID. No process handle is needed for either check.
func gameProcess(match uint32) (uint32, error) {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return 0, err
	}
	defer windows.CloseHandle(snap)
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if (match == 0 || match == e.ProcessID) && strings.EqualFold(windows.UTF16ToString(e.ExeFile[:]), "StarCitizen.exe") {
			return e.ProcessID, nil
		}
	}
	if err == windows.ERROR_NO_MORE_FILES {
		return 0, nil
	}
	return 0, err
}

func gamePID() uint32 {
	pid, _ := gameProcess(0)
	return pid
}

func foregroundPID(h win.HWND) uint32 {
	var pid uint32
	if h == 0 || win.GetForegroundWindow() != h || win.GetWindowThreadProcessId(h, &pid) == 0 {
		return 0
	}
	return pid
}

func capture() error {
	if !listening.Load() {
		return fmt.Errorf("pair a receiver first")
	}
	h := win.GetForegroundWindow()
	pid := foregroundPID(h)
	if pid == 0 {
		return fmt.Errorf("cannot identify the foreground window")
	}
	verified, err := gameProcess(pid)
	if err != nil {
		return fmt.Errorf("cannot verify the game process: %w", err)
	}
	if verified != pid {
		return fmt.Errorf("focus Star Citizen and try again")
	}
	var rect win.RECT
	var origin win.POINT
	if !win.GetClientRect(h, &rect) || !win.ClientToScreen(h, &origin) {
		return fmt.Errorf("cannot read the game window bounds")
	}
	if rect.Right <= 0 || rect.Bottom <= 0 || int64(rect.Right)*int64(rect.Bottom) > 40000000 {
		return fmt.Errorf("unsupported game window size %d x %d", rect.Right, rect.Bottom)
	}
	if foregroundPID(h) != pid {
		return fmt.Errorf("game lost focus before capture")
	}
	img, err := screenshot.Capture(int(origin.X), int(origin.Y), int(rect.Right), int(rect.Bottom))
	if err != nil {
		return fmt.Errorf("Windows capture failed: %w. Try borderless mode", err)
	}
	var after win.POINT
	var bounds win.RECT
	if foregroundPID(h) != pid || !win.ClientToScreen(h, &after) || after != origin || !win.GetClientRect(h, &bounds) || bounds != rect {
		return fmt.Errorf("focus or window size changed during capture. Keep SC active")
	}
	var b bytes.Buffer
	if err := jpeg.Encode(&b, img, &jpeg.Options{Quality: 92}); err != nil {
		return fmt.Errorf("JPEG encoding failed: %w", err)
	}
	if b.Len() > 16<<20 {
		return fmt.Errorf("capture exceeds 16 MiB")
	}
	select {
	case images <- b.Bytes():
		fmt.Printf("  Game capture queued: %d x %d, %d KiB.\n", rect.Right, rect.Bottom, b.Len()/1024)
		return nil
	case <-time.After(time.Second):
		return fmt.Errorf("receiver busy or disconnected. Check Link")
	}
}

func main() {
	runtime.LockOSThread()
	if len(os.Args) > 1 && os.Args[1] == "--licenses" {
		os.Stdout.Write(notices)
		return
	}
	u := windows.NewLazySystemDLL("user32.dll")
	u.NewProc("SetProcessDpiAwarenessContext").Call(^uintptr(3))
	var p pairing
	interfaces, _ := net.Interfaces()
	var servers []*http.Server
	var listeners []net.Listener
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 {
			continue
		}
		addrs, _ := iface.Addrs()
		for _, addr := range addrs {
			local, ok := addr.(*net.IPNet)
			if !ok || !onLAN(local, local.IP) {
				continue
			}
			l, err := net.Listen("tcp4", net.JoinHostPort(local.IP.String(), port))
			if err != nil {
				fmt.Println(err)
				continue
			}
			p.addresses = append(p.addresses, local.IP.String()+"  ("+iface.Name+")")
			listeners = append(listeners, l)
			servers = append(servers, &http.Server{Handler: p.handler(local), ReadTimeout: 6 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192})
		}
	}
	if len(listeners) == 0 {
		log.Fatal("No private IPv4 address available. Connect to your LAN and check port " + port + ".")
	}
	p.renew()
	for i, l := range listeners {
		go servers[i].Serve(l)
	}
	fmt.Println("  Link 2.2.1 · Capture only the active SC window, including overlays.")
	fmt.Println("  Optional: type your SC telemetry passphrase here (hidden) and press Enter.")
	fmt.Println("  No input needed for screenshots. Close this window to stop.")
	passwords := make(chan string)
	go func() {
		for {
			password, err := term.ReadPassword(int(os.Stdin.Fd()))
			if err != nil {
				return
			}
			if len(password) > 0 {
				passwords <- string(password)
				clear(password)
			}
		}
	}()
	go watchGame(context.Background(), gamePID, passwords, monitor, 2*time.Second)
	keys := []struct {
		name           string
		modifiers, key uintptr
	}{
		{"Ctrl+Alt+F8", 0x4003, 0x77},
		{"Ctrl+Alt+Shift+H", 0x4007, 0x48},
	}
	registered := make(map[uintptr]string)
	for i, k := range keys {
		id := uintptr(i + 1)
		ok, _, err := u.NewProc("RegisterHotKey").Call(0, id, k.modifiers, k.key)
		if ok == 0 {
			fmt.Printf("  %s unavailable: %v\n", k.name, err)
			continue
		}
		defer u.NewProc("UnregisterHotKey").Call(0, id)
		registered[id] = k.name
		fmt.Println("  Screenshot hotkey ready:", k.name)
	}
	if len(registered) == 0 {
		fmt.Println("  Both shortcuts unavailable. Close conflicting apps and restart Link.")
		select {}
	}
	var msg win.MSG
	for {
		result := win.GetMessage(&msg, 0, 0, 0)
		if result == 0 {
			return
		}
		if result < 0 {
			log.Fatal("Windows message loop failed. Restart Link.")
		}
		if name, ok := registered[msg.WParam]; msg.Message == win.WM_HOTKEY && ok {
			fmt.Println("  Hotkey received:", name)
			if err := capture(); err != nil {
				fmt.Println("  No image sent:", err)
			}
		}
	}
}

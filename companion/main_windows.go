package main

import (
	"bytes"
	"context"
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
	"unsafe"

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
func gamePID() uint32 {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(snap)
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if strings.EqualFold(windows.UTF16ToString(e.ExeFile[:]), "StarCitizen.exe") {
			return e.ProcessID
		}
	}
	return 0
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
	fmt.Println("  Ctrl+Alt+F8 captures the foreground SC window, including overlays.")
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

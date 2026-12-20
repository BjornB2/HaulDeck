package main

import (
	"fmt"
	"golang.org/x/sys/windows"
	"os"
	"unicode/utf16"
)

// Read only from this console. Keep processed input enabled for Ctrl+C.
func prompt(passwords chan<- string) {
	path, err := configPath()
	if err == nil {
		if saved := loadPass(path); saved != "" {
			fmt.Println("  Using saved telemetry passphrase.")
			passwords <- saved
		}
	}
	handle := windows.Handle(os.Stdin.Fd())
	var mode uint32
	if windows.GetConsoleMode(handle, &mode) != nil || windows.SetConsoleMode(handle, mode&^(windows.ENABLE_ECHO_INPUT|windows.ENABLE_LINE_INPUT)) != nil {
		fmt.Println("  Open Link directly in a Windows console for telemetry setup.")
		return
	}
	defer windows.SetConsoleMode(handle, mode)
	for {
		fmt.Print("\n  SC passphrase (Enter to save, /forget to clear) > ")
		var chars []uint16
		for {
			var key uint16
			var count uint32
			if windows.ReadConsole(handle, &key, 1, &count, nil) != nil || count == 0 {
				return
			}
			if key == '\r' {
				break
			}
			if key == '\b' && len(chars) > 0 {
				chars = chars[:len(chars)-1]
				fmt.Print("\b \b")
			} else if key >= 32 {
				chars = append(chars, key)
				fmt.Print("*")
			}
		}
		fmt.Println()
		if len(chars) == 0 {
			continue
		}
		pass := string(utf16.Decode(chars))
		clear(chars)
		if pass == "/forget" {
			pass = ""

		}
		passwords <- pass
	}
}

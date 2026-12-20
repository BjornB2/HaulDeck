# HaulDeck Link for Windows x64

Download [HaulDeck Link 2.4.0](https://github.com/BjornB2/HaulDeck/releases/download/link-v2.4.0/HaulDeck-Link-Windows-x64.exe). This standalone console program is unsigned. No administrator access is required.

1. Start Link on the Windows game PC, before or after Star Citizen. Keep the console open. It displays the six-digit pairing code and each private IPv4 address with its adapter name.
2. Open [HaulDeck](https://bjornb2.github.io/HaulDeck/) in your browser. On the game PC it checks localhost automatically. Use **Link** to retry or change the delay. On a second device, enter the game PC address for the shared Ethernet or Wi-Fi network and the six digits. Only pair your own display. It can request captures of the active game. The browser remembers the address and keeps a temporary reconnect key in the tab. Allow local network access if prompted. If the browser blocks direct access, choose **Connect via local window**.
3. Link checks for StarCitizen.exe every two seconds. It keeps the display connected through game restarts. Close the Link dialog and open a run or contract. Click **Capture now** beside **Add contract** or in the contract scanner. Only the active game window can be captured. Overlays can appear. Use borderless mode if a capture appears black. Images over 16 MiB are dropped.
4. For optional live data, enable **Game Telemetry** in Comms, leave action triggers disabled and type the SC passphrase in the helper console only. Press Enter. Input is masked. After receiving telemetry, Link stores the passphrase in plain text in `%APPDATA%\HaulDeck\link.json`. Use a unique game-only passphrase. Enter a replacement or type `/forget` to remove it. See the [RSI guide](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/).
5. Refresh the same tab to resume on the same LAN address within one minute of disconnection. Disconnect explicitly to discard the tab key and get a new code. Close the console to stop the helper. Restart Link if your PC changes networks.

## Checking a capture

Only the paired client can request a capture. Link does not register shortcuts or check keyboard state. The console prints **Capture requested by paired client** when a request arrives. **No image sent** gives the reason the helper stopped. **Game capture sent to the WebRTC channel** indicates the data was handed to WebRTC, without confirming receipt by the display. Keep the receiver on the run dashboard and close its Link dialog.

## Data flow

Use only a trusted LAN. Allow the executable on private networks in Windows Firewall. The helper accepts signaling on TCP 48261 at private IPv4 addresses from the same interface subnet. The WebRTC UDP peer must match that source IP. Virtual adapters may also have private addresses. No relay or external discovery service is configured. LAN signaling uses HTTP, so avoid shared or hostile networks. The PIN is sent on the WebRTC data channel before any telemetry or screenshots. Only one display connects at a time. Five wrong guesses rotate the code and pause pairing for ten seconds.

The helper transmits a JPEG of the visible screen rectangle corresponding to the foreground StarCitizen.exe client area only on a request from the authenticated client. Overlays can appear. Optional telemetry includes ship, most specific location and tracked contract title, issuer, objective and progress. No full manifest is available. The [5.0 SDK](https://github.com/cig-oss/starcitizen-sdk) defines the wire fields read here. This independent fan tool has no affiliation with CIG.

## Build and verification

Run from this directory using Go 1.27.5.

```sh
go test ./...
GOOS=windows GOARCH=amd64 go vet ./...
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o HaulDeck-Link-Windows-x64.exe .
```

Third-party notices are embedded in the binary and accessible by running the helper with `--licenses`. Tests cover synthetic protobuf frames, simulated process restarts and subnet checks. Live game capture, game builds, display scaling and cross-machine pairing require Windows and network testing.

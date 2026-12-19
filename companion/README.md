# HaulDeck Link for Windows x64

Download `HaulDeck-Link-Windows-x64.exe` from the [release page](https://github.com/BjornB2/HaulDeck/releases/latest). This standalone console program is unsigned. No administrator access is required.

1. Start Star Citizen. Optional live data requires **Game Telemetry** in the game's Comms settings. Leave action triggers disabled. See the [RSI guide](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/).
2. Start Link. Enter the game telemetry passphrase in the console only, or press Enter for screenshots alone. The console hides input. Link reads the local stream once per session and does not save the passphrase.
3. Leave the local sender tab and console running. If the tab did not open, use the private localhost URL from the console on the game PC. Keep this URL secret.
4. Copy the private display link and open it on a trusted browser on your local network. Paste the browser's answer code back into Link. Exchange both codes privately. Choose **Start sharing**.
5. Open a cargo run on the receiver. Focus Star Citizen and press **Ctrl+Alt+F8**. Only use this when the game area is free of sensitive overlays. Use borderless mode if a capture appears black. Captures over 16 MiB are dropped.
6. Press **Disconnect** or close the console to stop. Restart the helper to pair again or reauthenticate after a game restart.

## Data flow

The HTTP server binds a random loopback port. A random key is required to read its event stream. No inbound LAN HTTP access, cloud relay, clipboard monitoring, file uploads or game action calls are needed. The two browsers establish a WebRTC data channel without configured STUN/TURN servers. Use a trusted network allowing local peer connections. Isolation, firewall rules or browser policies may prevent a connection. The link fragment contains WebRTC negotiation data and belongs only to your paired browser.

The helper transmits a JPEG of the visible screen rectangle corresponding to the foreground StarCitizen.exe client area only on the hotkey. Overlays can appear. Optional telemetry includes ship, most specific location and tracked contract title, issuer, objective and progress. No full manifest is available. The [5.0 SDK](https://github.com/cig-oss/starcitizen-sdk) defines the wire fields read here. This independent fan tool has no affiliation with CIG.

## Build and verification

Run from this directory using Go 1.27.5.

```sh
go test ./...
GOOS=windows GOARCH=amd64 go vet ./...
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o HaulDeck-Link-Windows-x64.exe .
```

Third-party notices are embedded in the binary and accessible via the sender page. Tests cover synthetic protobuf frames and rejected HTTP access. Hardware hotkey capture, game builds, display scaling and cross-machine pairing require Windows and network testing.

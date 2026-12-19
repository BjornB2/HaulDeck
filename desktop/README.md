# HaulDeck desktop

Extract the entire download. On Windows run HaulDeck.exe, on macOS open HaulDeck.app, and on Linux run ./HaulDeck from the extracted directory. Linux requires Chromium sandbox support. These portable packages lack a publisher certificate and macOS notarization. Verify your download against the release checksums. If your system blocks the application, use the [web version](https://bjornb2.github.io/HaulDeck/).

The desktop app bundles the same site, including its offline OCR engine. The local hauldeck scheme serves packaged files and forwards WebRTC offers to the chosen private IPv4 address on TCP 48261. Each desktop installation keeps its own profile, separate from the website. Use backup export and import for transfers. To pair, enter the game PC address and the six digits shown by Link. The manual option supports older senders. The app does not register a system protocol handler. For updates download a fresh package and replace the old application files.

## Rebuild

Use macOS, Node 26 and npm 11 with Xcode command line tools. The build downloads Electron 45.8.2 and runs codesign with an ad hoc identity for both Mac architectures. It includes Electron's LICENSE and LICENSES.chromium.html beside the application and OCR notices in site/public/ocr. Build tools are development dependencies only.

```sh
cd desktop
npm ci
npm test
OUTPUT=$(mktemp -d) npm run package
```

Append `-- Windows-x64`, `-- macOS-arm64`, `-- macOS-x64` or `-- Linux-x64` for one package. Use a fresh output directory each time. The build prints a temporary staging path. Use the unpackaged Electron executable to test a staged copy with a temporary profile.

```sh
/path/to/Electron.app/Contents/MacOS/Electron tests/smoke.cjs /path/to/staging/stage
```

The smoke test checks IndexedDB writes, a WebRTC data channel between two local peers, and a synthetic contract screenshot with OCR. It does not require game access.
Run `python3 tests/archives.py /path/to/output` from desktop to check all four archives against the current site.

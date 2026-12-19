const {app, BrowserWindow, protocol, session, net, shell} = require("electron");
const {pathToFileURL} = require("node:url");
const {join} = require("node:path");
const {resolveAsset} = require("./origin.cjs");

protocol.registerSchemesAsPrivileged([{
  scheme: "hauldeck",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
}]);

function openWindow() {
  const view = new BrowserWindow({
    width: 1460, height: 960, minWidth: 400, minHeight: 540,
    backgroundColor: "#0e1114", icon: join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, webviewTag: false
    }
  });
  function external(url) {
    if(url?.startsWith("https://github.com/BjornB2/HaulDeck/releases")) void shell.openExternal(url);
  }
  view.webContents.setWindowOpenHandler(({url}) => {
    external(url);
    return {action:"deny"};
  });
  view.webContents.on("will-navigate", event => {event.preventDefault();external(event.url)});
  view.loadURL("hauldeck://app/");
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => done(permission === "clipboard-sanitized-write"));
  session.defaultSession.setPermissionCheckHandler((_contents,permission) => permission === "clipboard-sanitized-write");
  protocol.handle("hauldeck", async request => {
    const path = resolveAsset(join(__dirname,"site"),request.url);
    if(!path) return new Response(null,{status:404});
    const response=await net.fetch(pathToFileURL(path).href);
    if(!path.endsWith("index.html")) return response;
    const headers=new Headers(response.headers);
    headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'");
    return new Response(response.body,{headers,status:response.status});
  });
  openWindow();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) openWindow(); });
});
app.on("window-all-closed", () => { if(process.platform !== "darwin") app.quit(); });

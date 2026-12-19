const {join} = require("node:path");
exports.resolveAsset = function(root, url) {
  const {protocol, host, pathname} = new URL(url);
  if(protocol !== "hauldeck:" || host !== "app") return null;
  if(pathname === "/" || pathname === "/index.html") return join(root,"index.html");
  if(!/^\/(assets|public)\/[a-zA-Z0-9._/-]+$/.test(pathname) || pathname.includes("..")) return null;
  return join(root,pathname);
};

// Only the helper's signaling endpoint is reachable through the desktop origin.
exports.linkEndpoint = function(url) {
  const match=/^hauldeck:\/\/app\/link\/(\d+\.\d+\.\d+\.\d+)$/.exec(url);
  if(!match||!require("node:net").isIPv4(match[1]))return null;
  const [a,b]=match[1].split(".").map(Number);
  if(a!==10 && !(a===192&&b===168) && !(a===172&&b>=16&&b<=31))return null;
  return "http://"+match[1]+":48261/offer";
};

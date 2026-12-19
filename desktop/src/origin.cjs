const {join} = require("node:path");
exports.resolveAsset = function(root, url) {
  const {protocol, host, pathname} = new URL(url);
  if(protocol !== "hauldeck:" || host !== "app") return null;
  if(pathname === "/" || pathname === "/index.html") return join(root,"index.html");
  if(!/^\/(assets|public)\/[a-zA-Z0-9._/-]+$/.test(pathname) || pathname.includes("..")) return null;
  return join(root,pathname);
};

const test = require("node:test");
const assert = require("node:assert/strict");
const {resolveAsset} = require("../src/origin.cjs");
test("Local entry point, versioned JS, OCR data",()=>{
  for(const [request,file] of [["/","index.html"],["/assets/app.js?v=50","assets/app.js"],["/public/ocr/eng.traineddata.gz","public/ocr/eng.traineddata.gz"]])
    assert.equal(resolveAsset("/root","hauldeck://app"+request),"/root/"+file);
});
test("Reject foreign hosts, local files and traversal",()=>{
  for(const url of ["https://app/","hauldeck://evil/","hauldeck://app/main.cjs","hauldeck://app/assets/../main.cjs","hauldeck://app/public/%2e%2e%2fmain.cjs","hauldeck://app/assets/..%5cmain.cjs"])
    assert.equal(resolveAsset("/root",url),null);
});
test("Link accepts only private IPv4 game PCs on the fixed offer endpoint",()=>{
  const {linkEndpoint}=require("../src/origin.cjs");
  for(const ip of ["10.0.0.2","172.16.0.99","192.168.10.3"])
    assert.equal(linkEndpoint("hauldeck://app/link/"+ip),"http://"+ip+":48261/offer");
  for(const ip of ["127.0.0.1","169.254.169.254","8.8.8.8","172.32.0.1","192.168.0.300","10.0.0.1/other","10.0.0.1:8080"])
    assert.equal(linkEndpoint("hauldeck://app/link/"+ip),null);
});

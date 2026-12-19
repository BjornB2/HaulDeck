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

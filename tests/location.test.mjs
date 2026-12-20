import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolveLocation} from "../assets/link.js";
const places=JSON.parse(readFileSync(new URL("../public/data/locations.json",import.meta.url)));
test("on foot, prefer the station over an unlisted hab or empty leaf",()=>{
  for(const leaf of ["Habs","",null]){
    assert.equal(resolveLocation({locations:["Stanton","microTech","Port Tressler",leaf],location:leaf},places),"Port Tressler");
  }
});
test("prefer most specific known place and support legacy, unknown and absent locations",()=>{
  assert.equal(resolveLocation({locations:["Stanton","Tressler","Hangar 04"]},places),"Port Tressler");
  assert.equal(resolveLocation({location:"PT"},places),"Port Tressler");
  assert.equal(resolveLocation({locations:["Stanton","New Outpost"]},places),"New Outpost");
  assert.equal(resolveLocation({locations:null,location:""},places),"");
});

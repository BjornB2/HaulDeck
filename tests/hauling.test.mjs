import test from "node:test";
import assert from "node:assert/strict";
import {getRouteChecklist} from "../assets/route-planner.js";
import {handIn} from "../assets/freight.js";

function run() {
  const item = {commodity:"Copper", quantityScu:8,loadedScu:6,unloadedScu:2,dropoffLocation:"Levski",assignedZoneIds:["a","b"]};
  return {shipCapacityScu:16,zones:[{id:"a"},{id:"b"}],contracts:[
    {pickupLocation:"Area18",items:[{...item},{...item,dropoffLocation:"Orison",assignedZoneIds:[]}]},
    {pickupLocation:"Area18",items:[{...item}]},
    {status:"cancelled",items:[{...item}]}
  ]};
}
test("Multi-contract elevator only updates accepted SCU at this stop",()=>{
  const session=run();
  const result=handIn(session,"Levski",[4,1]);
  assert.deepEqual(result.flatMap(c=>c.items.map(i=>i.unloadedScu)),[6,2,3,2]);
  assert.deepEqual(result[0].items[0].assignedZoneIds,["a","b"]);
  assert.deepEqual(session,run());
});
test("Reject excess, stale, negative and fractional quantities",()=>{
  for(const a of [[5,0],[1],[0,0],[1,-1],[0.2,1]]) assert.throws(()=>handIn(run(),"Levski",a));
});
test("Shared pickup with line override, one delivery",()=>{
  const session=run();
  session.contracts=session.contracts.slice(0,1);
  const items=session.contracts[0].items;
  for(const i of items) Object.assign(i,{loadedScu:0,unloadedScu:0,dropoffLocation:"Levski",assignedZoneIds:[]});
  items[1].pickupLocation="Orison";
  const stops=getRouteChecklist(session,{startLocation:"Area18",forceStartStop:true});
  assert.deepEqual(stops.map(s=>s.name),["Area18","Orison","Levski"]);
  assert.deepEqual(stops.map(s=>s.onboardAfterScu),[8,16,0]);
});
test("Original pickup and capacity splitting remain available",()=>{
  const session=run();
  session.contracts=[{pickupLocation:"Area18",items:[{...session.contracts[0].items[0],quantityScu:40,loadedScu:0,unloadedScu:0}]}];
  const stops=getRouteChecklist(session);
  assert.deepEqual(stops.map(s=>s.onboardAfterScu),[16,0,16,0,8,0]);
});

import {readContract} from "../assets/capture.js";
import {readFileSync,existsSync} from "node:fs";
const catalog = {locations:JSON.parse(readFileSync("public/data/locations.json")),commodities:JSON.parse(readFileSync("public/data/commodities.json"))};
test("Match aliases and token boundaries without treating unrelated words as commodities",()=>{
  const values=readContract("Pickup Levski, deliver 10 SCU Copper to A18. 50,000 aUEC. Destination",catalog);
  assert.deepEqual(values.locations.sort(),["Area18","Levski"]);
  assert.deepEqual(values.commodities,["Copper"]);
  assert.deepEqual(values.scu,["10"]);
  assert.deepEqual(values.rewards,["50000"]);
});
test("App shell includes every versioned import and the bundled OCR assets",()=>{
  const sw=readFileSync("service-worker.js","utf8");
  const shell=JSON.parse(sw.match(/APP_SHELL = (\[[^;]+\]);/)[1].replace(/,\s*\]/,"]"));
  for (const url of shell) assert.ok(existsSync(url.split("?")[0]),url);
  for(const [,path] of readFileSync("assets/app.js","utf8").matchAll(/from "\.\/(.*)"/g)) assert.ok(shell.includes("./assets/"+path));
  assert.equal(shell.filter(p=>p.includes("/ocr/")).length,4);
});

test("4.10 delivery beats the scanner's own default quantity",()=>{
  const text="Collect Waste from HUR-L4 Melodic Fields Station.\nDeliver 0/7 SCU to Everus Harbor.\nCheck the draft. Existing values were kept, except the default 1 SCU.";
  const result=readContract(text,catalog);
  assert.deepEqual(result.scu,["7"]);
  assert.deepEqual(result.pickup,["HUR-L4 Melodic Fields Station"]);
  assert.deepEqual(result.dropoff,["Everus Harbor"]);
  assert.deepEqual(result.commodities,["Waste"]);
});
test("Partial delivery uses total, distinct objectives stay ambiguous",()=>{
  const text="Collect Waste from Levski. Deliver 3 / 7 SCU to Everus Harbor";
  assert.deepEqual(readContract(text,catalog).scu,["7"]);
  assert.deepEqual(readContract(text+"\nDeliver 0/1 SCU to Orison",catalog).scu,["7","1"]);
});

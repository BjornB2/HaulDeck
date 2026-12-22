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

import {objectiveDraft} from "../assets/capture.js";
test("Separate selected offer regions keep both cargo lines, crate limit and payout distinct",()=>{
  const board={
    objectives:`PRIMARY OBJECTIVES
      Deliver Pressurized Ice to Covalex Distribution Center I
      S4DCO05 on microTech: 0/31 SCU
      Collect Pressurized Ice from Port Tressler.
      Deliver Processed Food to Covalex Distribution Center
      S4DCO0S5 on microTech: 0/388 SCU
      Collect Processed Food from Port Tressler.`,
    details:"Their ship couldn't handle 16 SCU\ncontainers.",
    heading:"Experienced Rank - Direct Medium Cargo Haul",
    reward:"Reward 1 163,250\nContract Availability 1h 9m\nContracted By Covalex Independent Contractors"
  };
  const draft=objectiveDraft(board,catalog);
  assert.equal(draft.rewardAuec,"163250");
  assert.equal(draft.issuer,"Covalex Independent Contractors");
  assert.equal(draft.rank,"Experienced");
  assert.equal(draft.pickupLocation,"Port Tressler");
  assert.deepEqual(draft.items.map(i=>[i.commodity,i.quantityScu,i.boxLimit,i.dropoffLocation]),[
    ["Pressurized Ice",31,16,"Covalex Distribution Center S4DC05"],
    ["Processed Food",388,16,"Covalex Distribution Center S4DC05"]
  ]);
  assert.equal(objectiveDraft({...board,objectives:board.objectives.replace("0/388 SCU","")},catalog),null);
});
test("Scanner keeps per-line pickup overrides and supports collection first",()=>{
  const draft=objectiveDraft({objectives:"Collect Waste from Levski. Deliver 0/7 SCU Waste to Everus Harbor. Collect Copper from Port Tressler. Deliver 0/10 SCU Copper to Orison."},catalog);
  assert.deepEqual(draft.items.map(i=>[i.pickupLocation,i.dropoffLocation]),[["","Everus Harbor"],["Port Tressler","Orison"]]);
  assert.deepEqual(readContract("Processed Food",catalog).commodities,["Processed Food"]);
  assert.deepEqual(readContract("Processed Food and Food",catalog).commodities,["Processed Food","Food"]);
});

test("Repeated commodities stay with their own delivery, even with wrapped SCU and OCR noise",()=>{
  const objectives=[
    ["Quartz","Port Tressler","34 I\nSCu"],
    ["Quartz","Baijini Point","39 SCU"],
    ["Corundum","Port Tressler","7\nSCU"],
    ["Corundum","Baijini Point","15 [\nSCcu"]
  ].map(([cargo,to,total])=>"Deliver "+cargo+" to "+to+": 0/"+total+"\nCollect "+cargo+" from MIC-L2 Long Forest Station.").join("\n");
  const draft=objectiveDraft({objectives,details:"8 SCU or smaller"},catalog);
  assert.deepEqual(draft.items.map(i=>i.quantityScu),[34,39,7,15]);
  assert.ok(draft.items.every(i=>i.boxLimit===8));
  assert.deepEqual(readContract(objectives,catalog).scu,["34","39","7","15"]);
});

test("Station names without codes, fuel names and independent origins",()=>{
  const objectives="Deliver Hydrogen Fuel to Modern Icarus Station at microTech's L5 Lagrange point: 0/60 SCU Collect Hydrogen Fuel from Port Tressler. Deliver Quantum Fuel to Red Crossroads Station: 0/85 SCU Collect Quantum Fuel from Port Tressler. Deliver Hydrogen Fuel to Red Crossroads Station: 0/59 SCU Collect Hydrogen Fuel from Orison.";
  const draft=objectiveDraft({objectives},catalog);
  assert.deepEqual(draft.items.map(i=>i.commodity),["Hydrogen Fuel","Quantum Fuel","Hydrogen Fuel"]);
  assert.equal(draft.items[2].pickupLocation,"Orison");
  assert.deepEqual(draft.items.map(i=>i.dropoffLocation.slice(0,6)),["MIC-L5","MIC-L4","MIC-L4"]);
});

test("Separate shared totals never multiply or assume pickup quantities",()=>{
  const objectives="Deliver Waste to Port Tressler: 0/6 SCU Collect Waste from MIC-L4. Collect Waste from MIC-L2. Deliver Scrap to Port Tressler: 0/5 SCU Collect Scrap from MIC-L1. Collect Scrap from MIC-L4.";
  const draft=objectiveDraft({objectives,details:"cargo (4 SCU or smaller)"},catalog);
  assert.deepEqual(draft.splits,[{indices:[0,1],total:6},{indices:[2,3],total:5}]);
  assert.ok(draft.items.every(i=>i.quantityScu===null&&i.boxLimit===4));
  const known=objectiveDraft({objectives:objectives.replace("Collect Waste","Collect 2 SCU Waste")},catalog);
  assert.deepEqual(known.items.map(i=>i.quantityScu),[2,4,null,null]);
});

test("A damaged repeated pickup is flagged, never guessed from an unrelated location",()=>{
  const objectives=[
    ["Hydrogen Fuel","Modern Icarus Station",60],
    ["Quantum Fuel","Red Crossroads Station",85],
    ["Ship Ammunition","Modern Icarus Station",91],
    ["Hydrogen Fuel","Red Crossroads Station",59],
  ].map(([cargo,to,total],index)=>"Deliver "+cargo+" to "+to+": 0/"+total+" SCU Collect "+cargo+" from "+(index===3?"Port Tressiler":"Port Tressler")+".").join("\n");
  const draft=objectiveDraft({objectives},catalog);
  assert.deepEqual(draft.review,["Port Tressler"]);
  assert.deepEqual(draft.items.map(row=>row.quantityScu),[60,85,91,59]);
  assert.equal(objectiveDraft({objectives:objectives.replace("Port Tressiler","Unknown Station")},catalog),null);
  assert.equal(objectiveDraft({objectives:objectives.replaceAll("Port Tressler","Orison")},catalog),null);
  const different=objectiveDraft({objectives:objectives.replace("Port Tressiler","Orison")},catalog);
  assert.deepEqual(different.review,[]);
  assert.equal(different.items[3].pickupLocation,"Orison");
});

import {deliveryBlocks} from "../assets/capture.js";
test("Scanner isolates one damaged delivery while preserving sibling pickups and repeated cargo",()=>{
  const text="PRIMARY OBJECTIVES\n© Deliver Waste to Orison: 0/6\nSCU Collect Waste from Levski. Collect Waste from Port Tressler.\n© Deliver Waste to Everus Harbor: 0/59 SCU Collect Waste from Unknown Station.";
  const blocks=deliveryBlocks(text);
  assert.equal(blocks.length,2);
  assert.equal(objectiveDraft({objectives:blocks[0]},catalog).items.length,2);
  assert.equal(objectiveDraft({objectives:blocks[1]},catalog),null);
  blocks[1]=blocks[1].replace("Unknown Station","Port Tressler");
  const result=objectiveDraft({objectives:blocks.join("\n")},catalog);
  assert.deepEqual(result.splits,[{indices:[0,1],total:6}]);
  assert.equal(result.items[2].quantityScu,59);
  assert.deepEqual(deliveryBlocks("Collect Waste from Levski. Deliver 3 SCU to Orison."),[]);
});

test("Wrapped or unreadable SCU units preserve both Quartz delivery counters",()=>{
  const objectives="Deliver Quartz to Port Tressler above microTech: 0/44 I\nSCuU\n© Collect Quartz from HUR-L2 Faithful Dream Station.\nDeliver Quartz to Everus Harbor above Hurston: 0/42\nSCu\n© Collect Quartz from HUR-L2 Faithful Dream Station.";
  const draft=objectiveDraft({objectives,details:"containers 8 SCU or smaller"},catalog);
  assert.equal(draft.pickupLocation,"HUR-L2 Faithful Dream Station");
  assert.deepEqual(draft.items.map(i=>[i.dropoffLocation,i.quantityScu,i.boxLimit]),[["Port Tressler",44,8],["Everus Harbor",42,8]]);
  assert.deepEqual(readContract("ACCEPTED (1/10)\n"+objectives,catalog).scu,["44","42"]);
  assert.deepEqual(readContract("ACCEPTED (1/10)\nDeliver Waste to Orison: 3/17",catalog).scu,["17"]);
});

import {splitSummary} from "../assets/capture.js";
test("Port Tressler offer estimates split Waste and Scrap without assuming pickup amounts",()=>{
  const items=["Sakura","S4LD13","S4LD01","Sakura"].map(pickupLocation=>({pickupLocation,boxLimit:4,quantityScu:null}));
  const splits=[{indices:[0,1],total:5},{indices:[2,3],total:6}];
  assert.equal(splitSummary({items,splits}),"11 SCU · 3 pickups · Est. 4–7 containers");
  assert.ok(items.every(i=>i.quantityScu===null));
});

import {planHold as previewHold} from "../assets/hold.js";
import {containerEstimate} from "../assets/mfd.js";
test("Direct Medium Cargo Haul respects Max size will be 8 SCU on both lines",()=>{
  const origin="Greycat Stanton IV Production Complex-A";
  const draft=objectiveDraft({
    details:"Pick up cargo from a freight elevator at "+origin+" on microTech. Max size will be 8 SCU.",
    objectives:`Deliver Waste to Port Tressler above microTech: 0/42
    SCU
    Collect Waste from ${origin}.
    Deliver Scrap to Port Tressler above microTech: 0/54
    SCU
    Collect Scrap from ${origin}.`
  },catalog);
  const items=draft.items.map((item,i)=>({...item,id:String(i),loadedScu:0,unloadedScu:0}));
  assert.deepEqual(items.map(i=>i.boxLimit),[8,8]);
  assert.equal(containerEstimate(items).label,"Est. 14 containers");
  const grid=previewHold({ship:"Drake Ironclad",contracts:[{...draft,items}]},
    [{loads:items.map(i=>({id:i.id,amount:i.quantityScu}))}]);
  assert.equal(grid.missing,0);
  assert.deepEqual(grid.boxes.map(b=>b.size).sort((a,b)=>a-b),[2,2,4,...Array(11).fill(8)]);
});

import {crateLimit} from "../assets/capture.js";
test("4 SCU limit survives wrapping and applies to the full stack",()=>{
  for(const text of ["Largest 4SCU","Largest container size: 4 SCU","Max size will be\n4 SCU.","Max container size of 4 SCU","4 SCU or smaller"])
    assert.equal(crateLimit(text),4);
  assert.equal(crateLimit("Deliver 12 SCU"),null);
  const items=[{id:"w",commodity:"Waste",quantityScu:12,loadedScu:0,unloadedScu:0,dropoffLocation:"Port Tressler",boxLimit:crateLimit("Largest 4 SCU")}];
  const grid=previewHold({ship:"Drake Ironclad",contracts:[{items}]},[{loads:[{id:"w",amount:12}]}]);
  assert.deepEqual(grid.boxes.map(b=>b.size),[4,4,4]);
});

import {compareAmounts} from "../assets/capture.js";
test("valid OCR drafts still flag a 6 versus 8 SCU disagreement",()=>{
  const text="Deliver Waste to Port Tressler: 0/6 SCU. Collect Waste from Levski.";
  assert.ok(objectiveDraft({objectives:text},catalog));
  assert.equal(compareAmounts(text,text,catalog),"");
  assert.match(compareAmounts(text,text.replace("/6","/8"),catalog),/Waste.*6 or 8 SCU/);
  assert.match(compareAmounts(text,"",catalog),/incomplete/);
});

import {resolveAmounts} from "../assets/capture.js";
test("third OCR pass resolves 6/8/8 only for matching freight",()=>{
  const read=n=>"Deliver Waste to Port Tressler: 0/"+n+" SCU. Collect Waste from Levski.";
  const vote=resolveAmounts([6,8,8].map(read),read(6),catalog);
  assert.match(vote.text,/0\/8 SCU/);
  assert.match(vote.warning,/2 of 3/);
  assert.match(resolveAmounts([6,8,9].map(read),read(6),catalog).warning,/Check/);
  assert.equal(resolveAmounts([read(6),read(8),read(8).replace("Levski","Orison")],read(6),catalog).text,read(6));
});

test("two full scans can recover a missing 3 SCU delivery without discarding existing cargo",()=>{
  const short="Deliver Waste to Port Tressler: 0/10 SCU. Collect Waste from Levski.";
  const full=short+" Deliver Copper to Orison: 0/3 SCU. Collect Copper from Port Tressler.";
  const result=resolveAmounts([short,full,full],short,catalog);
  assert.equal(objectiveDraft({objectives:result.text},catalog).items.reduce((n,r)=>n+r.quantityScu,0),13);
  assert.equal(resolveAmounts([short,full,short],short,catalog).text,short);
  assert.equal(resolveAmounts([short,full,full.replace("/3","/4")],short,catalog).text,short);
});

import {reconcileScan} from "../assets/capture.js";
test("rescan matches Stims by destination, preserves progress and rejects incomplete or different orders",()=>{
  const contract={pickupLocation:"Port Tressler",rewardAuec:59000,items:["Depot","Greycat"].map((dropoffLocation,i)=>({
    commodity:"Stims",dropoffLocation,id:"row"+i,quantityScu:5,loadedScu:i*4,unloadedScu:i,boxLimit:4
  }))};
  const before=structuredClone(contract);
  const items=["Greycat","Depot"].map((dropoffLocation,i)=>({commodity:"Stims",dropoffLocation,quantityScu:i?5:8}));
  const scan={pickupLocation:"Port Tressler",items};
  const result=reconcileScan(contract,scan);
  assert.equal(result.total,13);
  assert.deepEqual(result.items[1],{...contract.items[1],quantityScu:8});
  assert.deepEqual(result.items[0],contract.items[0]);
  assert.ok(reconcileScan(contract,{...scan,items:items.slice(1)}).error);
  assert.ok(reconcileScan(contract,{...scan,pickupLocation:"Levski"}).error);
  assert.ok(reconcileScan(contract,{...scan,rewardAuec:61000}).error);
  assert.ok(reconcileScan(contract,{...scan,items:[{...items[0],quantityScu:3},items[1]]}).error);
  assert.ok(reconcileScan(contract,{...scan,items:[...items,items[0]]}).error);
  const extra={...items[0],commodity:"Copper",quantityScu:3};
  assert.ok(reconcileScan(contract,{...scan,items:[...items,extra]}).error);
  assert.deepEqual(contract,before);
});

import {rescanScreen} from "../assets/capture.js";
test("checking Accepted returns to a fresh scanner while a loading rescan returns to the selected contract",()=>{
  const check=rescanScreen("run","saved",true);
  assert.equal(check.contractId,"saved");
  assert.deepEqual(check.rescan.back,{name:"contract",sessionId:"run"});
  assert.deepEqual(rescanScreen("run","saved",check.rescan.afterOffer),check);
  assert.deepEqual(rescanScreen("run","saved").rescan.back,{name:"load",sessionId:"run",pickupChoice:"saved"});
});

import {estimatePickups} from "../assets/capture.js";
test("Port Tressler offer preserves both totals when planning unknown pickups",()=>{
  const objectives=["Waste","Scrap"].map(c=>"Deliver "+c+" to Port Tressler above microTech: 0/5 SCU Collect "+c+" from Sakura Sun Goldenrod Workcenter. Collect "+c+" from microTech Logistics Depot S4LD13.").join(" ");
  const draft=objectiveDraft({objectives,details:"max container size of 4 SCU"},catalog);
  const plan=estimatePickups(draft);
  assert.equal(plan.estimated,true);
  assert.deepEqual(plan.items.map(i=>i.quantityScu),[3,2,3,2]);
  assert.ok(draft.items.every(i=>i.quantityScu===null&&i.boxLimit===4));
  draft.items[0].quantityScu=1;
  assert.deepEqual(estimatePickups(draft).items.map(i=>i.quantityScu),[1,4,3,2]);
});

import {freightRows} from "../assets/freight.js";
test("Unload done at Greycat clears only the local 8 of 27 SCU",()=>{
  const here="Greycat Stanton IV Production Complex-A";
  const session={contracts:[{items:[{dropoffLocation:here,loadedScu:8,unloadedScu:0},
    {dropoffLocation:"B",loadedScu:10,unloadedScu:0},{dropoffLocation:"C",loadedScu:9,unloadedScu:0}]}]};
  const amounts=freightRows(session,here).map(row=>row.remaining);
  assert.deepEqual(amounts,[8]);
  const contracts=handIn(session,here,amounts);
  assert.deepEqual(contracts[0].items.map(i=>i.loadedScu-i.unloadedScu),[0,10,9]);
  assert.equal(freightRows({contracts},here).length,0);
  assert.equal(session.contracts[0].items[0].unloadedScu,0);
});

test("Accepted scan corrects a crate limit even when SCU is unchanged and preserves it when unreadable",()=>{
  const item={id:"a",commodity:"Waste",dropoffLocation:"Depot",quantityScu:96,loadedScu:0,boxLimit:32};
  const contract={pickupLocation:"Hub",items:[item]};
  const scan={...contract,items:[{...item,boxLimit:8}],limitUnknown:false};
  const result=reconcileScan(contract,scan);
  assert.equal(result.items[0].boxLimit,8);
  assert.equal(result.total,96);
  assert.equal(reconcileScan({...contract,items:result.items},{...contract,limitUnknown:true}).items[0].boxLimit,8);
});

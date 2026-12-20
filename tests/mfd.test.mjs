import test from "node:test";
import assert from "node:assert/strict";
import {stackList,stopAction} from "../assets/mfd.js";
import {activeVisit,localPlan,loadContract,numberedZones} from "../assets/stop.js";
import {assignSections,planHold} from "../assets/hold.js";

test("Port Tressler shows only local cargo, with later stacks listed and no run edits",()=>{
  const port="Port Tressler",later="Seraphim Station";
  const line=(id,quantityScu,dropoffLocation,pickupLocation="")=>({
    id,commodity:id,quantityScu,dropoffLocation,pickupLocation,boxLimit:8,loadedScu:0,unloadedScu:0
  });
  const session=assignSections({ship:"Drake Ironclad",zones:[],beam:"Ship tractor",contracts:[
    {id:"later",pickupLocation:later,items:[line("later",13,"Everus Harbor")]},
    {id:"small",pickupLocation:port,items:[line("Ice",5,"McGrath"),line("Food",5,"McGrath"),line("Parts",14,"Cantwell")]},
    {id:"mixed",pickupLocation:later,items:[line("Quartz",94,"New Babbage",port)]}
  ]},["#123456"]);
  const stops=[
    {name:port,loadScu:118,loads:session.contracts.slice(1).flatMap(c=>c.items.map(i=>({id:i.id,amount:i.quantityScu})))},
    ...["New Babbage","Cantwell","McGrath"].map((name,i)=>({name,loads:[],sequence:i+2,unloadScu:[94,14,10][i]})),
    {name:later,loadScu:13,loads:[{id:"later",amount:13}]},
    {name:"Everus Harbor",sequence:6,unloadScu:13,loads:[]}
  ];
  const before=structuredClone(session);
  const rows=stackList(session,planHold(session,stops),stops);
  assert.deepEqual(rows.map(r=>r.shown),[0,10,14,94]);
  assert.equal(rows[0].state,"Later pickup · Seraphim Station");
  const work=activeVisit(session,stops,port,"small");
  assert.deepEqual(work.queue.map(c=>c.id).sort(),["mixed","small"]);
  assert.equal(work.loadScu,24);
  assert.equal(activeVisit(session,stops,port,"*").loadScu,118);
  const local=stackList(session,localPlan(session,stops,work),stops);
  assert.equal(local[3].state,"Other load at Port Tressler");
  assert.equal(local[3].lines[0].origin,port);
  assert.deepEqual(rows.slice(1).map(r=>r.state),["Bay B · Far end","Bay B · Middle","Bay B · Ramp end"]);
  const numbered={...session,zones:numberedZones(session,stops)};
  const order=s=>s.zones.slice().sort((a,b)=>a.sortOrder-b.sortOrder).map(z=>z.destination);
  assert.deepEqual(order(numbered),["McGrath","Cantwell","New Babbage","Everus Harbor"]);
  assert.equal(order({...session,zones:numberedZones(session,stops,"mixed")})[0],"New Babbage");
  const loaded=loadContract(numbered,stops,port,"small","small");
  const pins=structuredClone(loaded.pins);
  const remaining=[{...stops[0],loads:stops[0].loads.slice(-1),loadScu:94},...stops.slice(1)];
  const reordered=numberedZones(loaded,[stops[4],...remaining]);
  for(const z of numbered.zones.filter(z=>z.sortOrder<2))
    assert.deepEqual(reordered.find(r=>r.destination===z.destination),z);
  const next=planHold(loaded,remaining);
  assert.deepEqual(next.boxes.filter(b=>b.phase==="loaded"),pins.sort((a,b)=>a.z-b.z));
  assert.equal(Math.min(...next.boxes.filter(b=>b.id==="Quartz").map(b=>b.y)),0);
  assert.equal(next.missing,0);
  assert.equal(next.blocked,false);
  for(const b of next.boxes){
    const bay=next.bays[b.bay];
    assert.equal(bay.cells.filter(c=>c===b).length,b.size);
  }
  assert.deepEqual(session,before);
});

test("actions follow the recognized stop and unload before loading",()=>{
  const stop={name:"Port Tressler",loadScu:118};
  assert.equal(stopAction(stop,stop.name,false),"Start run");
  assert.equal(stopAction(stop,stop.name,true),"Start loading");
  assert.equal(stopAction({...stop,unloadScu:10},stop.name,true),"Start unloading");
  assert.equal(stopAction(stop,"New Babbage",true),"Arrived at Port Tressler");
  assert.equal(stopAction(stop,null,false),"I'm at Port Tressler");
});

import {stackBadge} from "../assets/mfd.js";
test("cargo tasks reuse the grid number and colour",()=>{
  const badge=stackBadge({sortOrder:1,color:"#edbf31"});
  assert.match(badge,/border-color:#edbf31/);
  assert.match(badge,/aria-label="Stack 2">2</);
  assert.equal(stackBadge(undefined),"");
});

import {containerEstimate} from "../assets/mfd.js";
test("offer preview counts each cargo line separately at its own container limit",()=>{
  const estimate=(amounts,boxLimit)=>containerEstimate(amounts.map(quantityScu=>({quantityScu,boxLimit})));
  assert.deepEqual(estimate([111],8),{label:"Est. 16 containers",breakdown:"13 × 8 SCU · 1 × 4 SCU · 1 × 2 SCU · 1 × 1 SCU"});
  assert.equal(estimate([44,42],8).label,"Est. 12 containers");
  assert.equal(estimate([34,39,7,15],8).label,"Est. 19 containers");
  assert.equal(estimate([32]).label,"Est. 1 container");
  assert.equal(containerEstimate([{quantityScu:32,boxLimit:8},{quantityScu:32,boxLimit:32}]).label,"Est. 5 containers");
});

import {routeOrigin} from "../assets/stop.js";
import {getRouteChecklist} from "../assets/route-planner.js";
test("dashboard starts at live Port Tressler before the New Babbage return haul",()=>{
  const pt="Port Tressler",nb="New Babbage";
  const line=(id,quantityScu,dropoffLocation)=>({id,quantityScu,dropoffLocation,loadedScu:0,unloadedScu:0});
  const s={shipCapacityScu:2200,zones:[],contracts:[
    {pickupLocation:nb,items:[line("w",12,pt)]},
    {pickupLocation:pt,items:[line("a",20,"Greycat"),line("b",13,"Sakura"),line("c",14,"Depot")]}
  ]};
  const startLocation=routeOrigin(nb,pt,false);
  const [first]=getRouteChecklist(s,{startLocation,forceStartStop:true});
  assert.equal(first.name,pt);
  assert.equal(first.loadScu,47);
  assert.equal(first.unloadScu,0);
  assert.equal(routeOrigin(nb,pt,true),nb);
  assert.equal(routeOrigin(nb,null,false),nb);
  assert.equal(routeOrigin(nb,"Greycat",false),"Greycat");
});

import {stopImpact} from "../assets/mfd.js";
test("review counts extra visits even at shared locations",()=>{
  const stops=["Port Tressler","New Babbage"];
  assert.equal(stopImpact(stops,stops),"No extra stops · 2 → 2");
  assert.equal(stopImpact(stops,[...stops,stops[0]]),"+1 extra stop · 2 → 3");
  assert.equal(stopImpact(stops,[...stops,...stops]),"+2 extra stops · 2 → 4");
  assert.equal(stopImpact(stops,[],true),"Extra stops unknown");
});

test("resume loading only during the current pickup visit",()=>{
  const stop={name:"Port Tressler",loadScu:10};
  const s={log:[{name:stop.name}],contracts:[{pickupLocation:stop.name,items:[{loadedScu:6,unloadedScu:0}]}]};
  assert.equal(stopAction(stop,stop.name,true,s),"Continue loading");
  assert.equal(stopAction(stop,null,true,s),"Continue loading");
  assert.equal(stopAction({...stop,unloadScu:2},stop.name,true,s),"Start unloading");
  s.log.push({name:"New Babbage"});
  assert.equal(stopAction({...stop,name:"New Babbage"},"New Babbage",true,s),"Start loading");
});

import {loadAmountLabel} from "../assets/mfd.js";
test("partial loads show current and contracted quantities separately",()=>{
  assert.equal(loadAmountLabel({quantityScu:4},3),"3 now / 4 SCU total");
  assert.equal(loadAmountLabel({quantityScu:5},3),"3 now / 5 SCU total");
  assert.equal(loadAmountLabel({quantityScu:5},5),"5 SCU");
});

import {captureLabel} from "../assets/mfd.js";
test("capture keeps its own label when link updates finish",()=>{
  assert.equal(captureLabel({}),"Capture now");
  assert.equal(captureLabel({pending:true}),"Capturing…");
  assert.equal(captureLabel({pending:false,message:"Connected"}),"Capture now");
});

import {currentStopIndex} from "../assets/mfd.js";
test("mark only the first matching visit and follow the live location independently of preview",()=>{
  const stops=["Sakura Sun Goldenrod Workcenter","New Babbage","Port Tressler","New Babbage"].map(name=>({name}));
  const session={routeLocation:"Port Tressler"};
  assert.equal(currentStopIndex(stops,{location:stops[0].name},session),0);
  assert.equal(currentStopIndex(stops,{location:"New Babbage"},session),1);
  assert.equal(currentStopIndex(stops,{location:"Levski"},session),-1);
  assert.equal(currentStopIndex(stops,{},session),-1);
  assert.equal(currentStopIndex(stops,null,session),2);
  assert.equal(currentStopIndex(stops,null,{...session,departure:123}),-1);
  assert.equal(currentStopIndex(stops,null,{startLocation:"New Babbage"}),-1);
});

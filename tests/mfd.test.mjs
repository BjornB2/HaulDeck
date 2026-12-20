import test from "node:test";
import assert from "node:assert/strict";
import {stackList,stopAction} from "../assets/mfd.js";
import {activeVisit,localPlan} from "../assets/stop.js";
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

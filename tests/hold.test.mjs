import test from "node:test";
import assert from "node:assert/strict";
import {getRouteChecklist} from "../assets/route-planner.js";
import {ships, capacity, assignSections, planHold} from "../assets/hold.js";
import {readBackup} from "../assets/backup.js";
function run(ship, amounts){
  return assignSections({id:"run",name:"Check",status:"active",ship,shipCapacityScu:capacity(ship),spacing:"Balanced",beam:"Ship tractor",zones:[],
    contracts:[{id:"contract",pickupLocation:"Hub",items:amounts.map((n,i)=>({
      commodity:"Food",quantityScu:n,loadedScu:0,unloadedScu:0,dropoffLocation:"Stop "+i,id:"line"+i,
    }))}]},["#123456","#abcdef"]);
}
function plan(s){
  const stops=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  return planHold(s,stops);
}
function checkGeometry(p){
  const cells=new Set();
  for(const box of p.boxes){
    const bay=p.bays[box.bay];
    assert.ok(box.size<=bay.max);
    assert.ok(box.x+box.w<=bay.w&&box.z+box.h<=bay.h&&box.y+box.d<=bay.d);
    for(let x=box.x;x<box.x+box.w;x++)for(let y=box.y;y<box.y+box.d;y++)for(let z=box.z;z<box.z+box.h;z++){
      const index=(z*bay.d+y)*bay.w+x;
      const key=box.bay+"-"+index;
      assert.equal(cells.has(key),false);
      cells.add(key);
      if(z>0)assert.equal(bay.cells[index-bay.d*bay.w]?.name,box.name);
    }
  }
  assert.equal(cells.size,p.boxes.reduce((n,b)=>n+b.size,0));
}
test("Each profile packs its nominal volume without overlaps or floating crates",()=>{
  for(const ship of Object.keys(ships)){
    const p=plan({...run(ship,[capacity(ship)]),packing:"Flexible"});
    assert.equal(p.missing,0,ship);
    assert.equal(p.boxes.reduce((n,b)=>n+b.size,0),capacity(ship),ship);
    checkGeometry(p);
  }
});
test("Ironclad reserves hard-to-reach bays and special vaults",()=>{
  const p=plan({...run("Drake Ironclad",[1080]),packing:"Flexible"});
  assert.equal(p.hard,0);
  assert.equal(p.boxes.filter(b=>b.bay>=4).length,0);
  const full=plan({...run("Drake Ironclad",[2200]),packing:"Flexible"});
  assert.equal(full.hard,1080);
  assert.equal(full.boxes.filter(b=>b.bay>=4).length,40);
});
test("Different pickup waves reserve space, and stops have access and separation",()=>{
  const s=run("Drake Corsair",[8,8]);
  s.contracts[0].items[1].pickupLocation="Outpost";
  s.pinnedStop="Outpost";
  const p=plan(s);
  assert.ok(p.boxes.some(b=>b.phase==="later"));
  assert.ok(p.buffer>0);
  assert.equal(p.blocked,false);
  checkGeometry(p);
});
test("Balanced mode releases separation if space is tight",()=>{
  const p=plan(run("Drake Cutter",[2,2]));
  assert.equal(p.gap,0);
  assert.equal(p.missing,0);
  checkGeometry(p);
});
test("Loaded positions survive a new contract, backup and replan",()=>{
  const s=run("Drake Ironclad",[96,180]);
  const p=plan(s);
  s.pins=p.boxes.filter(b=>b.id==="line0");
  s.contracts[0].items[0].loadedScu=96;
  s.contracts[0].items[1].quantityScu=400;
  const text=JSON.stringify({schemaVersion:2,sessions:[s]});
  const restored=readBackup(text).sessions[0];
  const next=plan(restored);
  checkGeometry(next);
  assert.deepEqual(next.boxes.filter(b=>b.id==="line0").map(b=>[b.bay,b.x,b.y,b.z]),s.pins.map(b=>[b.bay,b.x,b.y,b.z]));
  assert.throws(()=>readBackup(text.replace(/"x":\d+/,'"x":999')));
});
test("Manual priority follows pickup dependencies and recorded travel costs",()=>{
  const s=run("Drake Corsair",[8,8]);
  s.priority="Fastest estimate";
  const opts={startLocation:"Hub",forceStartStop:true,travel:{'["Hub","Stop 0"]':700,'["Hub","Stop 1"]':80}};
  assert.equal(getRouteChecklist(s,opts)[1].name,"Stop 1");
  s.pinnedStop="Stop 0";
  assert.equal(getRouteChecklist(s,opts)[1].name,"Stop 0");
});
test("More than four simultaneous destinations and largest crate preference",()=>{
  const s=run("Drake Ironclad",[64,64,64,64,64,64]);
  s.contracts[0].items[0].boxLimit=4;
  const p=plan(s);checkGeometry(p);
  assert.equal(p.items.length,6);
  assert.equal(p.boxes.filter(b=>b.id==="line0").every(b=>b.size<=4),true);
});

import {draw,entryRotation} from "../assets/map.js";
test("Loading arrow follows the selected ramp and rotates with the grid",()=>{
  function view(ship,reverse,mode,rot) {
    const s={...run(ship,[32]),reverse};
    return draw(plan(s),s,mode,-1,rot);
  }
  const angle=svg=>Number(svg.match(/rotate\(([-.\d]+)\)/)[1]);
  assert.equal(angle(view("Drake Ironclad",false,"Deck",0)),90);
  assert.equal(angle(view("Crusader C2 Hercules",true,"Deck",0)),-90);
  const angles=[0,1,2,3].map(rot=>angle(view("Drake Ironclad",false,"3D",rot)));
  assert.equal(new Set(angles).size,4);
  assert.ok(Math.abs(angles[0]-angles[2]-180)<1e-8);
  for(const name of ["MISC Hull A","RSI Constellation Taurus"])
    assert.doesNotMatch(view(name,false,"Deck",0),/cargo entry/);
});

import {exampleContracts} from "../assets/example.js";
test("Ironclad example collects at three stops and completes all three deliveries",()=>{
  const s=run("Drake Ironclad",[]);
  s.contracts=exampleContracts.map((c,k)=>({...c,items:c.items.map((i,j)=>({
    ...i,id:k+"-"+j,loadedScu:0,unloadedScu:0,
  }))}));
  const session=assignSections(s,["#123456","#abcdef","#654321"]);
  const route=()=>getRouteChecklist(session,{startLocation:"Levski",forceStartStop:true,
    getLocationSystem:name=>["Levski","People's Service Station Delta"].includes(name)?"Nyx":"Stanton"});
  const stops=route();
  assert.deepEqual(stops.slice(0,2).map(v=>[v.name,v.loadScu]),[["Levski",288],["People's Service Station Delta",320]]);
  assert.deepEqual(Object.fromEntries(stops.slice(2).map(v=>[v.name,v.unloadScu])),
    {Area18:96,Orison:288,"Port Tressler":320});
  const p=planHold(session,stops);
  checkGeometry(p);
  assert.equal(p.items.reduce((n,i)=>n+i.later,0),320);
  assert.equal(p.missing,0);
  assert.equal(stops.at(-1).onboardAfterScu,0);
  assert.equal(p.boxes.length,19);
  assert.deepEqual(p.boxes.filter(box=>box.name==="Orison").map(b=>b.size),Array(6).fill(32));
  const all=draw(p,session,"3D",-1,0);
  const now=draw(p,session,"3D",-1,0,true);
  assert.equal(all.match(/<circle /g).length,3);
  assert.equal(now.match(/<circle /g).length,2);
  assert.doesNotMatch(now,/· later<\/title>/);
  assert.match(all,/· later<\/title>/);
});

test("Both Hercules ramps face into the hold from the lower right",()=>{
  for(const reverse of [false,true]){
    const s={...run("Crusader C2 Hercules",[64]),reverse};
    const svg=draw(plan(s),s,"3D",-1,entryRotation(s));
    const angle=Number(svg.match(/rotate\(([-.\d]+)\)/)[1]);
    assert.ok(angle < -90 && angle > -180);
  }
});

import {visit,localPlan,previewStep,timeline} from "../assets/stop.js";

test("A full Cutter unloads before reusing the same cells at a transfer",()=>{
  const s=run("Drake Cutter",[4,4]);
  s.contracts[0].items[1].pickupLocation="Stop 0";
  const original=structuredClone(s);
  const route=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  const steps=timeline(route);
  assert.deepEqual(steps.map(t=>[t.location,t.phase]),[
    ["Hub","load"],["Stop 0","unload"],["Stop 0","load"],["Stop 1","unload"]
  ]);
  const frames=steps.map(step=>{
    const frame=previewStep(s,route,step);
    const work=visit(frame.s,frame.stops,step.location);
    assert.equal(work.phase,step.phase);
    assert.equal(work.loadScu+work.unloadScu,4);
    if(step.phase==="unload")assert.equal(work.loads.size,0);
    return localPlan(frame.s,frame.stops,work);
  });
  assert.deepEqual(frames.map(f=>[...new Set(f.boxes.map(b=>b.id))]),[["line0"],["line0"],["line1"],["line1"]]);
  const cells=f=>f.boxes.map(b=>[b.bay,b.x,b.y,b.z,b.size]).sort();
  assert.deepEqual(cells(frames[1]),cells(frames[2]));
  assert.deepEqual(s,original);
});

test("Ramp arrow reverses in place for unloading in either view",()=>{
  for(const reverse of [false,true]){
    const s={...run("Crusader C2 Hercules",[64]),reverse};
    const p=plan(s);
    for(const mode of ["Deck","3D"])for(let rot=0;rot<4;rot++){
      const arrow=phase=>draw({...p,work:{phase}},s,mode,-1,rot).match(/translate\(([^)]+)\) rotate\(([^)]+)\)/);
      const load=arrow("load"), unload=arrow("unload");
      assert.equal(load[1],unload[1]);
      assert.ok(Math.abs(unload[2]-load[2]-180)<1e-8);
    }
  }
});

test("Oversize line uses only the planned amount per Cutter trip",()=>{
  const s=run("Drake Cutter",[10]);
  const route=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  const amounts=timeline(route).map(step=>{
    const f=previewStep(s,route,step);
    const work=visit(f.s,f.stops,step.location);
    return work.loadScu-work.unloadScu;
  });
  assert.deepEqual(amounts,[4,-4,4,-4,2,-2]);
});

test("Both Orison piles carry stack 2 at the Ironclad delivery",()=>{
  const base={...run("Drake Ironclad",[]),packing:"Flexible"};
  base.contracts=exampleContracts.map((c,k)=>({...c,items:c.items.map((item,j)=>({
    ...item,id:k+"-"+j,loadedScu:0,unloadedScu:0
  }))}));
  const s=assignSections(base,["#123456","#abcdef","#654321"]);
  const route=getRouteChecklist(s,{startLocation:"Levski",forceStartStop:true,
    getLocationSystem:name=>["Levski","People's Service Station Delta"].includes(name)?"Nyx":"Stanton"});
  const step=timeline(route).find(t=>t.location==="Orison");
  const frame=previewStep(s,route,step);
  const p=localPlan(frame.s,frame.stops,visit(frame.s,frame.stops,step.location));
  for(const mode of ["Deck","3D"])for(const rot of [0,1,2,3]){
    const svg=draw(p,frame.s,mode,-1,rot);
    assert.equal(svg.match(/>2<\/text>/g)?.length,2);
    assert.equal(svg.match(/<circle /g)?.length,2);
  }
  const lines=frame.s.contracts.flatMap(c=>c.items).filter(item=>item.dropoffLocation==="Orison");
  assert.equal(lines.length,2);
  for(const removed of lines){
    const copy=structuredClone(frame.s);
    const line=copy.contracts.flatMap(c=>c.items).find(item=>item.id===removed.id);
    line.unloadedScu=line.loadedScu;
    const stops=getRouteChecklist(copy,{startLocation:"Orison",forceStartStop:true});
    const work=visit(copy,stops,"Orison");
    const kept=lines.find(item=>item!==removed);
    assert.deepEqual([...work.unloadIds],[kept.id]);
    assert.equal(work.unloadScu,kept.loadedScu);
    const remaining=localPlan(copy,stops,work);
    const placement=({id,bay,x,y,z,size})=>[id,bay,x,y,z,size];
    assert.deepEqual(remaining.boxes.filter(b=>!b.context).map(placement),p.boxes.filter(b=>b.id===kept.id).map(placement));
    assert.equal(draw(remaining,copy,"3D",-1,1).match(/>2<\/text>/g)?.length,1);
  }
});

test("Ironclad avoids strips of tiny crates without giving up the gap",()=>{
  for(const n of [352,448,512]){
    const s={...run("Drake Ironclad",[n,192,96]),packing:"Flexible"};
    const stops=[{loads:s.contracts[0].items.map(i=>({id:i.id,amount:i.quantityScu}))},
      ...s.contracts[0].items.map((i,k)=>({name:i.dropoffLocation,sequence:k+2,unloadScu:i.quantityScu}))];
    const p=planHold(s,stops);
    checkGeometry(p);
    assert.equal(p.missing+p.hard,0);
    assert.equal(p.blocked,false);
    assert.ok(p.boxes.every(b=>b.size>2));
    if(n===352){
      assert.equal(p.gap,1);
      assert.ok(p.boxes.length<=21);
      assert.ok(p.boxes.every(b=>b.size>=16));
    }
  }
});

test("Foreground crates cover the rear wall and hidden badges stay off other cargo",()=>{
  const s=run("Drake Ironclad",[4,4]);
  const p=plan(s);
  // From rotation 0 the viewer looks towards decreasing x and y.
  const box=(index,x,y,z,w,d,h)=>({id:"line"+index,name:"Stop "+index,bay:1,x,y,z,w,d,h,size:w*d*h,phase:"next"});
  p.boxes=[box(0,0,0,0,1,1,1),box(1,1,1,0,2,2,2),box(1,1,1,2,2,2,2)];
  const svg=draw(p,s,"3D",-1,0);
  assert.doesNotMatch(svg,/>1<\/text>/);
  assert.match(svg,/>2<\/text>/);
  assert.match(draw(p,s,"Deck",-1,0),/>1<\/text>/);
  p.boxes=[box(0,0,0,1,2,2,1),box(1,2,2,0,2,2,2)];
  const turned=draw(p,s,"3D",-1,0);
  assert.ok(turned.indexOf('data-line="line0"')<turned.indexOf('data-line="line1"'));
});

import {activeVisit,loadContract} from "../assets/stop.js";
test("One Done loads only the active contract at this pickup and preserves its positions",()=>{
  const s=run("Drake Ironclad",[32,16,8,64]);
  const [a,b,later,other]=s.contracts[0].items;
  later.pickupLocation="Elsewhere";
  other.dropoffLocation=a.dropoffLocation;
  s.contracts[0].items=[a,b,later];
  s.contracts.push({id:"second",contractName:"same",pickupLocation:"Hub",items:[other]});
  s.contracts[0].contractName="same";
  const stops=[{name:"Hub",sequence:1,loadScu:112,loads:[a,b,other].map(i=>({id:i.id,amount:i.quantityScu}))},
    {name:a.dropoffLocation,sequence:2,unloadScu:96,loads:[]},
    {name:b.dropoffLocation,sequence:3,unloadScu:16,loads:[]}];
  const work=activeVisit(s,stops,"Hub");
  assert.equal(work.contract.id,"contract");
  assert.equal(work.loadScu,48);
  assert.equal(work.stopScu,112);
  const local=localPlan(s,stops,work);
  assert.equal(local.missing,0);
  assert.ok(local.boxes.every(box=>work.loads.has(box.id)));
  assert.equal(loadContract(s,stops,"Hub","second"),null);
  const next=loadContract(s,stops,"Hub","contract");
  assert.deepEqual(next.contracts.flatMap(c=>c.items.map(i=>i.loadedScu)),[32,16,0,0]);
  assert.equal(a.loadedScu,0);
  assert.equal(next.pins.reduce((sum,b)=>sum+b.size,0),48);
  const rest=[{...stops[0],loads:[stops[0].loads[2]],loadScu:64},...stops.slice(1)];
  assert.equal(activeVisit(next,rest,"Hub").contract.id,"second");
  assert.equal(loadContract(next,rest,"Hub","contract"),null);
  assert.equal(loadContract(next,rest,a.dropoffLocation,"second"),null);
  checkGeometry(planHold(next,rest));
});

test("Manual zones only confirm the current trip's planned SCU",()=>{
  const s=run("Drake Ironclad",[80]);
  s.ship="";
  const stops=[{name:"Hub",loadScu:24,loads:[{id:"line0",amount:24}]}];
  assert.equal(loadContract(s,stops,"Hub","contract").contracts[0].items[0].loadedScu,24);
});

test("Choose a different contract first, or load unique goods together and pin only this visit",()=>{
  const s=run("Drake Ironclad",[32,16,8,64]);
  const [a,b,later,other]=s.contracts[0].items;
  later.pickupLocation="Elsewhere";
  later.commodity=other.commodity="Copper";
  other.dropoffLocation=a.dropoffLocation;
  s.contracts[0].items=[a,b,later];
  s.contracts.push({id:"other",pickupLocation:"Hub",items:[other]});
  const stops=[{name:"Hub",loadScu:112,loads:[a,b,other].map(i=>({id:i.id,amount:i.quantityScu}))},
    {name:a.dropoffLocation,sequence:2,unloadScu:96,loads:[]},
    {name:b.dropoffLocation,sequence:3,unloadScu:16,loads:[]}];
  assert.equal(activeVisit(s,stops,"Hub").combined,false);
  const picked=activeVisit(s,stops,"Hub","other");
  assert.equal(picked.contract.id,"other");
  assert.equal(picked.loadScu,64);
  const single=loadContract(s,stops,"Hub","other","other");
  assert.deepEqual(single.contracts.flatMap(c=>c.items.map(i=>i.loadedScu)),[0,0,0,64]);
  assert.ok(single.pins.every(b=>b.id===other.id));
  const all=activeVisit(s,stops,"Hub","*");
  assert.equal(all.combined,true);
  assert.equal(all.loadScu,112);
  assert.equal(localPlan(s,stops,all).items.length,3);
  const result=loadContract(s,stops,"Hub","*","*");
  assert.deepEqual(result.contracts.flatMap(c=>c.items.map(i=>i.loadedScu)),[32,16,0,64]);
  assert.equal(result.pins.reduce((n,b)=>n+b.size,0),112);
  const conflict=structuredClone(s);
  conflict.contracts[1].items[0].commodity="  FOOD ";
  const blocked=activeVisit(conflict,stops,"Hub","*");
  assert.deepEqual(blocked.conflicts.map(n=>n.toLowerCase()),["food"]);
  assert.equal(blocked.combined,false);
  assert.equal(loadContract(conflict,stops,"Hub","*","*"),null);
  assert.equal(activeVisit(conflict,stops,"Hub","other").loadScu,64);
});

import {loadingOrder} from "../assets/stop.js";
test("Physical order respects access lanes, opposite ramps and supports",()=>{
  const front={id:"a",name:"Near",bay:0,x:0,y:0,z:0,w:1,d:1,h:1,phase:"next"};
  const rear={...front,id:"b",name:"Far",y:3};
  const queue=[front,rear].map(item=>({id:item.id,items:[item]}));
  const bay={w:2,d:4,cells:[front]};
  const plan={entry:"Rear",bays:[{...bay,label:"Main"}],boxes:[front,rear]};
  const order=loadingOrder({},plan,queue);
  assert.deepEqual(order.lines,["b","a"]);
  assert.deepEqual([...order.risks.get(queue[0])],["Main · Far"]);
  assert.deepEqual(loadingOrder({reverse:true},plan,queue).lines,["a","b"]);
  assert.equal(loadingOrder({}, {...plan,entry:"Lift"},queue).risks.size,0);
  assert.equal(loadingOrder({}, {...plan,boxes:[front,{...rear,x:1}]},queue).risks.size,0);
  const stacked=loadingOrder({}, {...plan,boxes:[front,{...rear,z:1,y:0,d:2}]},queue);
  assert.deepEqual(stacked.sequence.map(b=>b.id),["a","b"]);
  assert.equal(stacked.risks.size,0);
});

test("Ironclad warns when a selected contract obstructs deeper cargo",()=>{
  const s=run("Drake Ironclad",[288,288]);
  const [a,b]=s.contracts[0].items;
  s.contracts[0].items=[a];
  s.contracts.push({id:"rear",pickupLocation:"Hub",items:[b]});
  const stops=[{name:"Hub",loadScu:576,loads:[a,b].map(i=>({id:i.id,amount:i.quantityScu}))},
    {name:b.dropoffLocation,sequence:2,unloadScu:288,loads:[]},
    {name:a.dropoffLocation,sequence:3,unloadScu:288,loads:[]}];
  const selected=activeVisit(s,stops,"Hub","rear");
  assert.equal(selected.contract.id,"rear");
  assert.equal(selected.queue[0].id,"contract");
  assert.ok(selected.physical.risks.get(selected.contract).has("B · Stop 0"));
  assert.equal(activeVisit(s,stops,"Hub").physical.risks.has(s.contracts[0]),false);
});

test("Only aligned Ironclad bays share an approach",()=>{
  const front={id:"a",name:"Near",bay:1,x:0,y:0,z:0,w:1,d:1,h:1,phase:"next"};
  const rear={...front,id:"b",name:"Far",bay:3};
  const queue=[front,rear].map(item=>({id:item.id,items:[item]}));
  const plan={entry:"Front",bays:[..."ABCD"].map(label=>({label,d:20})),boxes:[front,rear]};
  const s={ship:"Drake Ironclad"};
  assert.ok(loadingOrder(s,plan,queue).risks.get(queue[0]).has("D · Far"));
  assert.equal(loadingOrder(s,{...plan,boxes:[front,{...rear,bay:2}]},queue).risks.size,0);
});

test("Ironclad estimates freight per line before choosing a bay",()=>{
  const s=run("Drake Ironclad",[816,39,34]);
  s.contracts[0].items[1].boxLimit=16;
  const p=plan(s);
  checkGeometry(p);
  assert.equal(p.missing,0);
  const sizes=i=>p.boxes.filter(b=>b.id==="line"+i).map(b=>b.size);
  assert.deepEqual(sizes(0),[...Array(25).fill(32),16]);
  assert.deepEqual(sizes(1),[16,16,4,2,1]);
  assert.deepEqual(sizes(2),[32,2]);
});

test("An Ironclad cannot fill narrow strips with invented small crates",()=>{
  const p=plan(run("Drake Ironclad",[2048]));
  checkGeometry(p);
  assert.ok(p.boxes.every(b=>b.size===32));
  assert.equal(p.boxes.length,54);
  assert.equal(p.missing,320);
});

test("A partial pickup leaves whole containers at the station",()=>{
  const s=run("Drake Ironclad",[96]);
  const p=planHold(s,[{loads:[{id:"line0",amount:50}]}]);
  assert.deepEqual(p.boxes.map(b=>b.size),[32]);
  assert.equal(p.missing,18);
});

import {assess} from "../assets/assessment.js";
test("offer preview replays the full run without changing saved cargo",()=>{
  const s=run("Drake Ironclad",[60,85,91,59]);
  const before=structuredClone(s);
  const route=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  const preview=assess(s,route);
  assert.deepEqual(s,before);
  assert.equal(preview.incomplete,false);
  assert.equal(preview.missing,0);
  assert.equal(preview.grid.boxes.reduce((n,b)=>n+b.size,0),295);
  checkGeometry(preview.grid);
  assert.equal(assess(s,route.slice(0,1)).incomplete,true);
});

test("Ironclad separation cells keep the normal grid floor",()=>{
  const s=run("Drake Ironclad",[32,32]),p=plan(s);
  assert.ok(p.buffer>0);
  for(const mode of ["3D","Deck"]){
    const svg=draw(p,s,mode,-1,0);
    assert.doesNotMatch(svg,/#0b1720/);
    for(const hard of [true,false]){
      const cells=p.bays.filter(b=>b.hard===hard).reduce((n,b)=>n+b.w*b.d,0);
      assert.equal(svg.split(hard?'fill="#783e37"':'fill="#203748"').length-1,cells);
    }
  }
});
test("small Ironclad stacks stay at the ramp with two free columns",()=>{
  const p=plan(run("Drake Ironclad",[32,32]));
  checkGeometry(p);
  assert.equal(p.gap,2);
  assert.ok(p.boxes.every(b=>b.bay===1&&b.y===0));
  assert.deepEqual(p.boxes.map(b=>b.x).sort(),[0,4]);
});
test("Ironclad uses two independent lanes before blocking a contract",()=>{
  const p=plan(run("Drake Ironclad",[96,192]));
  assert.ok(p.boxes.every(b=>b.bay===1&&b.y+b.d<=16));
  assert.equal(p.blocked,false);
  assert.equal(p.missing,0);
});

test("111 SCU with an 8 SCU contract limit keeps the actual remainder",()=>{
  const s=run("Drake Ironclad",[111]);
  s.contracts[0].items[0].boxLimit=8;
  const p=plan(s);
  checkGeometry(p);
  assert.deepEqual(p.boxes.map(b=>b.size),[...Array(13).fill(8),4,2,1]);
  assert.ok(p.boxes.every(b=>b.bay===1));
});

test("Ironclad spreads three small stacks along the same outer wall",()=>{
  const s=run("Drake Ironclad",[9,14,12]);
  for(const item of s.contracts[0].items)item.boxLimit=4;
  const p=plan(s);
  checkGeometry(p);
  assert.equal(p.missing,0);
  assert.equal(p.blocked,false);
  const bay=p.bays[1];
  for(const item of s.contracts[0].items){
    const stack=p.boxes.filter(b=>b.id===item.id);
    assert.ok(stack.every(b=>b.bay===1));
    assert.equal(Math.max(...stack.map(b=>b.x+b.w)),bay.w);
  }
});

import {maxCrate,effectiveBeam} from "../assets/hold.js";
import {shipControls} from "../assets/map.js";
test("400i previews later pickups, empty arrival and oversized freight without advancing",()=>{
  const s=run("Origin 400i",[8,16]);
  s.contracts[0].items[1].pickupLocation="Stop 0";
  const route=[
    {name:"Hub",loadScu:8,loads:[{id:"line0",amount:8}]},
    {name:"Stop 0",unloadScu:8,loadScu:16,loads:[{id:"line1",amount:16}]},
    {name:"Stop 1",unloadScu:16,loads:[]}
  ];
  const before=structuredClone(s);
  assert.equal(effectiveBeam(s),"Handheld");
  assert.doesNotMatch(shipControls(s),/Ship tractor/);
  assert.equal(maxCrate(s.ship),24);
  const check=assess(s,route,new Set(),true);
  assert.equal(check.incomplete,false);
  assert.deepEqual(check.frames.map(f=>f.boxes.reduce((n,b)=>n+b.size,0)),[8,16,0]);
  for(const frame of check.frames)assert.match(draw(frame,s,"3D",-1,0),/<svg/);
  assert.deepEqual(s,before);
  s.contracts[0].items[1].quantityScu=32;
  route[1].loadScu=route[1].loads[0].amount=route[2].unloadScu=32;
  const fail=assess(s,route,new Set(),true);
  assert.equal(fail.failedIndex,1);
  assert.equal(fail.oversized,32);
});

test("shared goods going to different destinations block combined loading and switching back is reversible",()=>{
  const s=run("Drake Ironclad",[8,16]);
  const b=s.contracts[0].items.pop();
  s.contracts.push({id:"second",pickupLocation:"Hub",items:[b]});
  const stops=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  assert.equal(activeVisit(s,stops,"Hub","*").combined,false);
  assert.equal(loadContract(s,stops,"Hub","*","*"),null);
  b.commodity="Scrap";
  const before=structuredClone(s);
  assert.equal(activeVisit(s,stops,"Hub","*").combined,true);
  assert.equal(activeVisit(s,stops,"Hub","").combined,false);
  assert.deepEqual(s,before);
});

test("Ironclad keeps a free lane alongside pinned stacks near the ramp",()=>{
  const s=run("Drake Ironclad",[4,4,5]);
  const items=s.contracts[0].items;
  items.forEach((item,i)=>{item.boxLimit=4;item.loadedScu=i===2?0:4});
  s.pins=[0,1].map(i=>({bay:1,id:items[i].id,name:"Stop "+i,x:4,y:i*5,z:0,w:2,d:2,h:1,size:4}));
  const stops=[{name:"Hub",loadScu:5,loads:[{id:items[2].id,amount:5}]},
    ...items.map((item,i)=>({name:item.dropoffLocation,unloadScu:item.quantityScu,sequence:i+2,loads:[]}))];
  const p=planHold(s,stops);
  checkGeometry(p);
  assert.equal(p.missing,0);
  assert.equal(p.blocked,false);
  assert.deepEqual(p.boxes.filter(b=>b.phase==="loaded").map(b=>[b.x,b.y]),[[4,0],[4,5]]);
  assert.ok(p.boxes.some(b=>b.phase==="next"&&b.bay===1&&b.x===1&&b.y===0));
});

test("Ironclad moves stack four through the aisle into the wide opening between loaded stacks",()=>{
  const s=run("Drake Ironclad",[4,4,4,5]);
  const items=s.contracts[0].items;
  items.forEach((item,i)=>{item.boxLimit=4;item.loadedScu=i===3?0:4});
  s.pins=[0,6,18].map((y,i)=>({bay:1,id:items[i].id,name:items[i].dropoffLocation,x:4,y,z:0,w:2,d:2,h:1,size:4}));
  const stops=[{name:"Hub",loadScu:5,loads:[{id:items[3].id,amount:5}]},
    ...items.map((item,i)=>({name:item.dropoffLocation,unloadScu:item.quantityScu,sequence:i+2,loads:[]}))];
  const p=planHold(s,stops);
  checkGeometry(p);
  assert.deepEqual(p.boxes.filter(b=>b.phase==="loaded").map(b=>b.y),[0,6,18]);
  const moved=p.boxes.filter(b=>b.phase==="next");
  assert.equal(moved.reduce((n,b)=>n+b.size,0),5);
  assert.ok(moved.every(b=>b.sideAccess&&b.x>=4&&b.y>=12&&b.y+b.d<=14));
  const loaded=loadContract(s,stops,"Hub","contract");
  const after=planHold(loaded,stops.slice(1));
  assert.equal(after.blocked,false);
  assert.deepEqual(after.boxes.filter(b=>b.sideAccess).map(b=>b.y),moved.map(b=>b.y));
});

test("Ironclad reserves the wall gap in per-contract view with two other pickups pending",()=>{
  const items=[9,6,8,5,5,6,8].map((n,i)=>({id:"row"+i,quantityScu:n,commodity:"Stims",loadedScu:i<3?n:0,unloadedScu:0,boxLimit:4,dropoffLocation:"Stop "+[0,1,2,2,3,4,5][i]}))
  const s=assignSections({ship:"Drake Ironclad",spacing:"Balanced",beam:"Ship tractor",zones:[],contracts:[[0,1,2],[3,4],[5],[6]].map((ids,i)=>({id:"c"+i,pickupLocation:"Hub",items:ids.map(i=>items[i])}))},["#123456"]);
  s.pins=[18,6,0].flatMap((y,i)=>[0,1,2].filter(z=>z<2||i===0).map(z=>({bay:1,id:items[i].id,name:items[i].dropoffLocation,x:z===2?5:4,y,z,w:z===2?1:2,d:z===2||i===1&&z===1?1:2,h:1,size:z===2?1:i===1&&z===1?2:4})));
  const stops=[{name:"Hub",loadScu:24,loads:items.slice(3).map(i=>({id:i.id,amount:i.quantityScu}))},...[2,1,3,4,5,0].map((n,i)=>({name:"Stop "+n,unloadScu:5,sequence:i+2,loads:[]}))];
  const selected=activeVisit(s,stops,"Hub","c1");
  const view=localPlan(s,stops,selected);
  const loaded=loadContract(s,stops,"Hub","c1","c1");
  const remaining=[{...stops[0],loads:stops[0].loads.slice(2),loadScu:14},...stops.slice(1)];
  const next=planHold(loaded,remaining)
  checkGeometry(next);
  assert.equal(next.blocked,false);
  const position=p=>p.boxes.filter(b=>b.id==="row4").map(b=>[b.x,b.y,b.z]);
  assert.deepEqual(position(view),[[4,10,0],[5,10,1]]);
  assert.deepEqual(position(next),position(view));
  assert.ok(view.boxes.some(b=>b.id==="row3"&&b.z===2&&b.y===0));
  assert.equal(selected.loadScu,10);
  assert.equal(selected.remaining,3);
});

test("Ironclad joins new crates to confirmed stack 2 without shifting confirmed cargo",()=>{
  const s=run("Drake Ironclad",[9,6,8,4,4,1,1,1,1]);
  const items=s.contracts[0].items;
  items.forEach((item,i)=>{
    item.boxLimit=4;
    if(i<3)item.loadedScu=item.quantityScu;
    else item.dropoffLocation=items[1].dropoffLocation;
  });
  s.pins=[18,6,0].flatMap((y,i)=>[0,1,2].filter(z=>z<2||i===0).map(z=>{
    const d=z===2||i===1&&z===1?1:2,w=z===2?1:2;
    return {bay:1,id:items[i].id,name:items[i].dropoffLocation,x:6-w,y,z,w,d,h:1,size:w*d};
  }));
  const stops=[{name:"Hub",loadScu:12,loads:items.slice(3).map(i=>({id:i.id,amount:i.quantityScu}))},
    ...[2,1,0].map((n,i)=>({name:items[n].dropoffLocation,sequence:i+2,unloadScu:[8,18,9][i],loads:[]}))];
  s.contracts[0].items=items.slice(0,3);
  s.contracts.push({id:"new",pickupLocation:"Hub",items:items.slice(3).map(i=>({...i,commodity:"Stims"}))});
  const p=planHold(s,stops);
  checkGeometry(p);
  assert.equal(p.missing,0);
  assert.equal(p.boxes.filter(b=>b.phase==="next").length,6);
  const added=p.boxes.filter(b=>b.phase==="next");
  assert.equal(added.filter(b=>b.size===1&&b.z>0&&b.y>=6&&b.y<8&&b.x>=4).length,4);
  assert.equal(added.filter(b=>b.size===4&&b.y===8&&b.x===4).length,2);
  const loaded=loadContract(s,stops,"Hub","new");
  const after=planHold(loaded,stops.slice(1));
  assert.equal(after.blocked,false);
  assert.equal(draw(after,s,"3D",-1,0).match(/<circle /g).length,3);
  for(const pin of s.pins)assert.ok(after.boxes.some(b=>b.id===pin.id&&b.y===pin.y&&b.x===pin.x&&b.z===pin.z));
});

test("five purple singles sit on the uneven grey 4+2 base while blue tops up at the ramp",()=>{
  const s=run("Drake Ironclad",[6,14,5,4]);
  const [purple,blue,morePurple,moreBlue]=s.contracts[0].items;
  purple.loadedScu=6;blue.loadedScu=14;
  morePurple.dropoffLocation=purple.dropoffLocation;
  moreBlue.dropoffLocation=blue.dropoffLocation;
  morePurple.boxLimit=moreBlue.boxLimit=1;
  s.pins=[purple,blue].flatMap((item,i)=>Array.from({length:i?4:2},(_,z)=>{
    const d=z===(i?3:1)?1:2;
    return {bay:1,id:item.id,name:item.dropoffLocation,x:4,y:i?0:6,z,w:2,d,h:1,size:2*d};
  }));
  const stops=[{name:"Hub",loadScu:9,loads:[morePurple,moreBlue].map(i=>({id:i.id,amount:i.quantityScu}))},
    {name:blue.dropoffLocation,sequence:2,unloadScu:18,loads:[]},
    {name:purple.dropoffLocation,sequence:3,unloadScu:11,loads:[]}];
  const p=planHold(s,stops);
  checkGeometry(p);
  for(const [item,y] of [[morePurple,6],[moreBlue,0]]){
    const boxes=p.boxes.filter(b=>b.id===item.id);
    assert.equal(boxes.length,item.quantityScu);
    assert.ok(boxes.every(b=>b.x>=4&&b.y>=y&&b.y<y+2&&b.z>0));
  }
});

import {supportedLoad} from "../assets/stop.js";
test("switching contracts cannot leave purple singles suspended on another elevator load",()=>{
  const s=run("Drake Ironclad",[6,3,2]);
  const [base,a,b]=s.contracts[0].items;
  base.loadedScu=6;
  for(const item of [a,b]){item.boxLimit=1;item.dropoffLocation=base.dropoffLocation}
  s.contracts=[base,a,b].map(item=>({id:item.id,pickupLocation:"Hub",items:[item]}));
  s.pins=[4,2].map((size,z)=>({id:base.id,name:base.dropoffLocation,bay:1,x:4,y:6,z,w:2,d:size/2,h:1,size}));
  const stops=[{name:"Hub",loadScu:5,loads:[a,b].map(i=>({id:i.id,amount:i.quantityScu}))},
    {name:base.dropoffLocation,sequence:2,unloadScu:11,loads:[]}];
  const before=structuredClone(s);
  for(const item of [a,b]){
    const work=activeVisit(s,stops,"Hub",item.id);
    const view=localPlan(s,stops,work);
    const steps=work.physical.sequence.filter(box=>box.id===item.id);
    assert.equal(steps.length,item.quantityScu);
    assert.ok(supportedLoad(view,steps));
    const saved=loadContract(s,stops,"Hub",item.id,item.id);
    assert.deepEqual(saved.pins,view.boxes.map(({context,...box})=>({...box,phase:"loaded"})));
    for(const box of saved.pins.filter(b=>b.z)){
      for(let x=box.x;x<box.x+box.w;x++)for(let y=box.y;y<box.y+box.d;y++){
        assert.ok(saved.pins.some(f=>f.z+f.h===box.z&&x>=f.x&&x<f.x+f.w&&y>=f.y&&y<f.y+f.d));
      }
    }
  }
  assert.deepEqual(s,before);
  assert.equal(supportedLoad(plan(s),[{...s.pins[1],y:7,z:2}]),false);
});

function liftTrip(amounts,limit){
  const s=run("Origin 400i",amounts);
  s.contracts=s.contracts[0].items.map((item,k)=>({
    id:"offer"+k,pickupLocation:"Hub",items:[{...item,boxLimit:limit}]
  }));
  const route=state=>{
    const loads=state.contracts.flatMap(c=>c.items.filter(i=>!i.loadedScu).map(i=>({id:i.id,amount:i.quantityScu})));
    return [{name:"Hub",sequence:1,loads,loadScu:loads.reduce((n,r)=>n+r.amount,0)},
      ...amounts.map((n,k)=>({name:"Stop "+k,sequence:k+2,unloadScu:n,loads:[]}))];
  };
  return {s,route};
}

test("400i groups the 8, 10 and 9 SCU stacks through every contract loading order",()=>{
  for(const order of ["012","021","102","120","201","210"]){
    const {s,route}=liftTrip([8,10,9],4);
    let state=s;
    const before=planHold(s,route(s));
    assert.equal(draw(before,s,"3D",-1,0).match(/<circle /g)?.length,3);
    for(const k of order){
      const id="offer"+k;
      const next=loadContract(state,route(state),"Hub",id,id);
      assert.ok(next);
      for(const pin of state.pins||[])assert.ok(next.pins.some(b=>b.id===pin.id&&b.x===pin.x&&b.y===pin.y&&b.z===pin.z));
      state=next;
      const p=planHold(state,route(state));
      checkGeometry(p);
      assert.equal(p.missing,0);
      assert.equal(draw(p,state,"3D",-1,0).match(/<circle /g)?.length,3);
    }
    assert.equal(state.pins.reduce((n,b)=>n+b.size,0),27);
    const replay=assess(s,route(s),new Set(),true);
    assert.deepEqual(replay.frames.map(f=>f.boxes.reduce((n,b)=>n+b.size,0)),[27,19,9,0]);
  }
});

test("400i checks every three-stop load of 1–12 SCU per destination at four crate limits",()=>{
  for(const limit of [1,2,4,8])for(let a=1;a<=12;a++)for(let b=1;b<=12;b++)for(let c=1;c<=12;c++){
    const amounts=[a,b,c];
    const {s,route}=liftTrip(amounts,limit);
    const p=planHold(s,route(s));
    checkGeometry(p);
    assert.equal(p.boxes.reduce((n,b)=>n+b.size,0)+p.missing,a+b+c);
    // Only three non-overlapping 2×2 footprints fit on the 3×7 lift.
    const wide=limit<4?0:amounts.reduce((n,v)=>n+Math.ceil(Math.floor(v/4)/2),0);
    assert.equal(p.missing>0,wide>3);
    if(p.missing)continue;
    checkConnected(p.boxes);
  }
});

function checkConnected(all){
  for(const name of new Set(all.map(b=>b.name))){
    const boxes=all.filter(box=>box.name===name);
    const connected=new Set([boxes[0]]);
    for(const x of connected)for(const y of boxes){
      const w=Math.min(x.x+x.w,y.x+y.w)-Math.max(x.x,y.x);
      const d=Math.min(x.y+x.d,y.y+y.d)-Math.max(x.y,y.y);
      if(x.bay===y.bay&&w>=0&&d>=0&&w+d>0)connected.add(y);
    }
    assert.equal(connected.size,boxes.length,name);
  }
}

test("Ironclad keeps shared destinations together across 120 mixed contract runs",()=>{
  for(let k=0;k<120;k++){
    const amounts=Array.from({length:6},(_,i)=>1+(k*31+i*7+i*k)%13);
    let s=run("Drake Ironclad",amounts);
    s.contracts=[0,1,2].map(j=>({
      id:"c"+j,pickupLocation:"Hub",
      items:s.contracts[0].items.slice(j*2,j*2+2).map((b,i)=>({
        ...b,dropoffLocation:"Stop "+((j+i)%3),boxLimit:[1,2,4,8][(k+j)%4]
      }))
    }));
    for(const j of [k%3,(k+1)%3,(k+2)%3]){
      const stops=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
      const id="c"+j;
      const work=activeVisit(s,stops,"Hub",id);
      assert.equal(work.loadScu,amounts[2*j]+amounts[2*j+1]);
      const p=localPlan(s,stops,work);
      checkGeometry(p);
      checkConnected(p.boxes);
      const next=loadContract(s,stops,"Hub",id,id);
      for(const pin of s.pins||[])assert.ok(next.pins.some(b=>b.id===pin.id&&b.bay===pin.bay&&b.x===pin.x&&b.y===pin.y&&b.z===pin.z));
      s=next;
    }
    assert.deepEqual(s.contracts.flatMap(c=>c.items.map(i=>i.loadedScu)),amounts);
  }
});

const galaxy="RSI Galaxy + Cargo Module";
test("Galaxy variants keep the hangar separate from optional modules",()=>{
  assert.equal(capacity("RSI Galaxy"),64);
  assert.equal(maxCrate("RSI Galaxy"),16);
  assert.equal(capacity("RSI Galaxy + Medical Module"),68);
  assert.equal(capacity(galaxy),792);
  const p=plan(run(galaxy,[576]));
  assert.equal(p.missing,0);
  assert.ok(p.boxes.every(b=>!p.bays[b.bay].centerLift));
});
test("Galaxy fills side grids and hangar before loading the central lift",()=>{
  const s=run(galaxy,[792]);
  const stops=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  const work=activeVisit(s,stops,"Hub");
  const seq=work.physical.sequence;
  const lift=b=>work.placement.bays[b.bay].centerLift;
  assert.equal(seq.filter(lift).reduce((n,b)=>n+b.size,0),216);
  assert.ok(seq.slice(seq.findIndex(lift)).every(lift));
  checkGeometry(work.placement);
});
test("Galaxy reserves the lift for the first delivery and queues its contract last",()=>{
  const s=run(galaxy,[144,576]);
  const [a,b]=s.contracts[0].items;
  s.contracts[0].items=[a];
  s.contracts.push({...s.contracts[0],id:"second",items:[b]});
  const stops=[{name:"Hub",loads:[{id:a.id,amount:144},{id:b.id,amount:576}],loadScu:720},
    ...[a,b].map((i,index)=>({name:i.dropoffLocation,sequence:index+2,loads:[],unloadScu:i.quantityScu}))];
  const w=activeVisit(s,stops,"Hub");
  assert.equal(w.contract.id,"second");
  assert.ok(w.physical.risks.has(s.contracts[0]));
  assert.equal(loadContract(s,stops,"Hub","contract","contract"),null);
  assert.ok(loadContract(s,stops,"Hub","second"));
  assert.ok(w.placement.boxes.filter(b=>b.id===a.id).every(b=>w.placement.bays[b.bay].centerLift));
  assert.equal(w.placement.blocked,false);
});
test("Galaxy keeps the lift free across pickups and flags a pinned lift obstruction",()=>{
  const s=run(galaxy,[512,128]);
  const [a,b]=s.contracts[0].items;
  b.pickupLocation="Next";
  const stops=[{name:"Hub",loads:[{id:a.id,amount:512}],loadScu:512},
    {name:"Next",loads:[{id:b.id,amount:128}],loadScu:128},
    ...[b,a].map((i,index)=>({name:i.dropoffLocation,sequence:index+3,loads:[],unloadScu:i.quantityScu}))];
  const p=planHold(s,stops);
  assert.ok(p.boxes.some(b=>p.bays[b.bay].centerLift));
  assert.ok(p.boxes.filter(b=>p.bays[b.bay].centerLift).every(b=>b.phase==="later"));
  assert.equal(p.blocked,false);
  a.loadedScu=32;
  s.pins=[{...p.boxes.find(b=>p.bays[b.bay].centerLift),id:a.id,name:a.dropoffLocation,phase:"loaded"}];
  const next=planHold({...s},stops.slice(1));
  assert.ok(next.boxes.some(b=>next.bays[b.bay].centerLift&&b.phase==="loaded"));
  assert.equal(next.blocked,true);
});
test("Galaxy deck and 3D views show the central lift between separate sides",()=>{
  const s=run(galaxy,[600]);
  const p=plan(s);
  for(const mode of ["Deck","3D"]){
    const svg=draw(p,s,mode,-1,0);
    assert.match(svg,/>Lift<\/text>/);
    assert.doesNotMatch(svg,/NaN|undefined/);
    const [left,right,,,lift]=p.bays;
    assert.ok(left.left+left.w<lift.left&&lift.left+lift.w<right.left);
  }
});

test("Galaxy direct cargo stays on the lift with the contract's 8 SCU ceiling",()=>{
  for(const amount of [96,109,144]){
    const s=run(galaxy,[amount]);
    s.contracts[0].items[0].boxLimit=8;
    const stops=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
    const p=planHold(s,stops);
    assert.equal(p.missing,0);
    assert.equal(p.boxes.reduce((n,b)=>n+b.size,0),amount);
    assert.ok(p.boxes.every(b=>p.bays[b.bay].centerLift&&b.size<=8));
    checkGeometry(p);
    const loaded=loadContract(s,stops,"Hub","contract");
    assert.ok(loaded.pins.every(b=>p.bays[b.bay].centerLift&&b.size<=8));
    assert.doesNotMatch(draw(p,s,"3D",-1,0),/· (16|24|32) SCU ·/);
  }
});
test("Galaxy cannot put nineteen 8 SCU crates on the three-layer lift",()=>{
  const s=run(galaxy,[152]);
  s.contracts[0].items[0].boxLimit=8;
  const p=plan(s);
  assert.equal(p.missing,0);
  assert.equal(p.boxes.length,19);
  assert.ok(p.boxes.every(b=>!p.bays[b.bay].centerLift&&b.size===8));
});
test("Corrected crate limits invalidate oversized pins without losing loaded SCU",()=>{
  const s=run(galaxy,[96]);
  const stops=getRouteChecklist(s,{startLocation:"Hub",forceStartStop:true});
  const loaded=loadContract(s,stops,"Hub","contract");
  assert.ok(loaded.pins.some(b=>b.size===32));
  loaded.contracts[0].items[0].boxLimit=8;
  const p=plan(loaded);
  assert.equal(p.boxes.length,12);
  assert.ok(p.boxes.every(b=>b.size===8&&b.phase==="loaded"));
  checkGeometry(p);
});

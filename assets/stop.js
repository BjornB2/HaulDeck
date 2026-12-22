import {planHold, cargo, pickupOrder} from "./hold.js?v=117";

// A pin selects a destination, never the point of departure.
export function routeOrigin(fallback,live,visiting){
  return visiting?fallback:live||fallback;
}

// A visit is scoped to the selected location even once the planner advances.
export function visit(s,stops,location,priority="") {
  const unload=cargo(s).filter(i=>i.dropoffLocation===location&&i.loadedScu>i.unloadedScu);
  const unloadScu=unload.reduce((n,i)=>n+i.loadedScu-i.unloadedScu,0);
  const first=stops[0]?.name===location?stops[0]:null;
  const loads=new Map();
  if(!unloadScu && first?.loadScu) {
    if(s.ship) {
      for(const b of planHold(s,stops,priority).boxes) if(b.phase==="next")loads.set(b.id,(loads.get(b.id)||0)+b.size);
    } else for(const row of first.loads)loads.set(row.id,row.amount);
  }
  const loadScu=[...loads.values()].reduce((a,b)=>a+b,0);
  const phase=unloadScu?"unload":loadScu?"load":first?.loadScu?"blocked":"done";
  return {location,phase,unloadScu,loadScu,loads,unloadIds:new Set(unload.map(i=>i.id))};
}

// A crate travels inward along a lane at its final height. Only overlapping
// X/Z lanes obstruct one another. The Ironclad's rear grids extend A and B.
export function loadingOrder(s,plan,queue){
  const boxes=plan.boxes.filter(b=>b.phase==="next");
  const owner=new Map(queue.flatMap(c=>c.items.map(i=>[i.id,c])));
  const ramp=["Front","Rear","Side"].includes(plan.entry);
  const extended=s.ship==="Drake Ironclad"&&!s.reverse;
  const depth=b=>{
    const offset=extended&&(b.bay===2||b.bay===3)?plan.bays[b.bay-2].d:0;
    return ramp?offset+(s.reverse?plan.bays[b.bay].d-b.y:b.y+b.d):0;
  };
  const wall=b=>{
    const bay=plan.bays[b.bay];
    if(extended&&b.bay<4)return b.bay%2?bay.w-b.x-b.w:b.x;
    return Math.min(b.x,bay.w-b.x-b.w);
  };
  const lanes=new Map(),edges=[];
  for(const box of boxes){
    const bay=plan.bays[box.bay];
    if(box.z){
      const supports=new Set();
      for(let y=box.y;y<box.y+box.d;y++)for(let x=box.x;x<box.x+box.w;x++){
        const below=bay.cells[((box.z-1)*bay.d+y)*bay.w+x];
        if(below?.phase==="next")supports.add(below);
      }
      for(const below of supports)edges.push({before:below,after:box,support:true});
    }
    if(!ramp)continue;
    const channel=extended&&box.bay<4?box.bay%2:box.bay;
    for(let x=box.x;x<box.x+box.w;x++)for(let z=box.z;z<box.z+box.h;z++){
      const key=[channel,x,z].join("/");
      if(!lanes.has(key))lanes.set(key,[]);
      lanes.get(key).push(box);
    }
  }
  // Group dependencies let the contract picker warn on an early lift load.
  // Box order below keeps the lift last even for a single mixed contract.
  const onLift=b=>plan.bays[b.bay].centerLift;
  if(plan.bays.some(b=>b.centerLift)){
    const representative=list=>[...new Map(list.map(b=>[b.id,b])).values()];
    const sides=representative(boxes.filter(b=>!onLift(b)));
    for(const after of representative(boxes.filter(onLift)))
      for(const before of sides)edges.push({before,after,support:false});
  }
  for(const lane of lanes.values()){
    lane.sort((a,b)=>depth(b)-depth(a));
    for(let i=1;i<lane.length;i++)edges.push({before:lane[i-1],after:lane[i],support:false});
  }
  // Aggregate physical prerequisites by contract or cargo line. When two
  // groups straddle each other keep supports first and report the obstruction.
  function order(keys,key){
    const pending=new Map(keys.map(k=>[k,{key:k,under:new Set(),behind:new Set(),depth:0,wall:Infinity}]));
    for(const b of boxes){
      const node=pending.get(key(b));
      if(depth(b)>node.depth)node.wall=Infinity;
      node.depth=Math.max(node.depth,depth(b));
      if(depth(b)===node.depth)node.wall=Math.min(node.wall,wall(b));
    }
    for(const {before,after,support} of edges){
      const a=key(before),b=key(after);
      if(a!==b)pending.get(b)[support?"under":"behind"].add(a);
    }
    const result=[];
    while(pending.size){
      const first=[...pending.values()].sort((a,b)=>a.under.size-b.under.size||
        a.behind.size-b.behind.size||b.depth-a.depth||a.wall-b.wall)[0];
      result.push(first.key);
      pending.delete(first.key);
      for(const node of pending.values()){
        node.under.delete(first.key);
        node.behind.delete(first.key);
      }
    }
    return result;
  }
  const contracts=order(queue,b=>owner.get(b.id));
  const lines=order([...new Set(boxes.map(b=>b.id))],b=>b.id);
  const risks=new Map();
  for(const {before,after,support} of edges){
    const front=owner.get(after.id),back=owner.get(before.id);
    if(support||front===back)continue;
    if(!risks.has(front))risks.set(front,new Set());
    risks.get(front).add(plan.bays[before.bay].label+" · "+before.name);
  }
  // A long upper crate can extend deeper than one of its supports.
  const requires=new Map(boxes.map(b=>[b,new Set()]));
  for(const {before,after} of edges)requires.get(after).add(before);
  const sequence=[],seen=new Set();
  function append(box){
    if(seen.has(box))return;
    seen.add(box);
    requires.get(box).forEach(append);
    sequence.push(box);
  }
  boxes.sort((a,b)=>Number(!!onLift(a))-Number(!!onLift(b))||depth(b)-depth(a)||wall(a)-wall(b)||a.z-b.z).forEach(append);
  return {contracts,lines,risks,ramp,sequence};
}

// Check the actual elevator sequence. A hidden contract cannot support this load.
export function supportedLoad(plan,sequence){
  const occupied=plan.bays.map(b=>Array(b.w*b.d*b.h));
  const loaded=plan.boxes.filter(b=>b.phase==="loaded").sort((a,b)=>a.z-b.z);
  for(const box of [...loaded,...sequence]){
    const {w,d,h}=plan.bays[box.bay],cells=occupied[box.bay];
    if(box.x<0||box.y<0||box.z<0||box.x+box.w>w||box.y+box.d>d||box.z+box.h>h)return false;
    for(let y=box.y;y<box.y+box.d;y++)for(let x=box.x;x<box.x+box.w;x++){
      const index=(box.z*d+y)*w+x;
      if(box.z&&cells[index-w*d]!==box.name)return false;
      for(let z=0;z<box.h;z++){
        const cell=index+z*w*d;
        if(cells[cell]!==undefined)return false;
        cells[cell]=box.name;
      }
    }
  }
  return true;
}

// Compare the goods on this elevator trip, once per contract.
export function activeVisit(s,stops,location,choice=""){
  const priority=choice==="*"?"":choice;
  const work=visit(s,stops,location,priority);
  if(work.phase!=="load")return work;
  const planned=pickupOrder(s,stops).filter(c=>c.items.some(i=>work.loads.has(i.id)));
  let placement=s.ship?planHold(s,stops,priority):null;
  const physical=placement?loadingOrder(s,placement,planned):null;
  const queue=physical?.contracts??planned;
  const owners=new Map(),overlap=new Map();
  for(const c of s.contracts)for(const item of c.items){
    if((item.pickupLocation||c.pickupLocation)!==location||item.loadedScu>=item.quantityScu)continue;
    const name=item.commodity.trim().replace(/\s+/g," ");
    const key=name.toLowerCase();
    if(owners.has(key)&&owners.get(key)!==c)overlap.set(key,name);
    owners.set(key,c);
  }
  const conflicts=[...overlap.values()];
  const combined=choice==="*"&&queue.length>1&&!conflicts.length;
  const contract=combined?null:queue.find(c=>c.id===choice)||queue[0];
  const loads=combined?work.loads:new Map(contract.items.filter(i=>work.loads.has(i.id)).map(i=>[i.id,work.loads.get(i.id)]));
  if(placement){
    const sequence=physical.sequence.filter(b=>loads.has(b.id));
    if(!supportedLoad(placement,sequence)){
      // Preserve the full route's drop order, but exclude unconfirmed freight.
      const current=stops.map((stop,i)=>({...stop,loads:i?[]:Array.from(loads,([id,amount])=>({id,amount}))}));
      placement=planHold(s,current,priority);
      const isolated=loadingOrder(s,placement,combined?queue:[contract]);
      const exact=[...loads].every(([id,n])=>isolated.sequence.reduce((v,b)=>v+(b.id===id?b.size:0),0)===n);
      if(!exact||!supportedLoad(placement,isolated.sequence)){
        return {...work,phase:"blocked",loads:new Map(),loadScu:0,priority};
      }
      physical.sequence=[...isolated.sequence,...physical.sequence.filter(b=>!loads.has(b.id))];
      physical.lines=isolated.lines;
    }
  }
  const liftConflict=placement?.bays.some(b=>b.centerLift)&&(
    placement.blocked || (!combined&&physical.risks.has(contract)));
  return {...work,liftConflict,placement,contract,combined,priority,queue,conflicts,physical,remaining:queue.length,stopScu:work.loadScu,loads,
    loadScu:[...loads.values()].reduce((sum,n)=>sum+n,0)};
}

// Number by first use. Keep the identity and colour of each destination,
// and leave occupied numbers alone when the route changes.
export function numberedZones(s,stops,choice=""){
  if(!s.ship||s.zones.length<2)return s.zones;
  const items=cargo(s);
  const fixed=new Set(items.filter(i=>i.loadedScu>0).map(i=>i.dropoffLocation));
  const open=s.zones.filter(z=>!fixed.has(z.destination));
  if(open.length<2)return s.zones;
  const names=new Set();
  if(stops[0]?.loadScu){
    const work=activeVisit(s,stops,stops[0].name,choice);
    const sequence=work.physical?.sequence||[];
    if(work.combined)sequence.forEach(b=>names.add(b.name));
    else if(work.contract){
      for(const c of new Set([work.contract,...work.queue])){
        const ids=new Set(c.items.map(i=>i.id));
        for(const box of sequence)if(ids.has(box.id))names.add(box.name);
      }
    }
  }
  const byId=new Map(items.map(i=>[i.id,i.dropoffLocation]));
  const unload=new Map(stops.filter(v=>v.unloadScu).map(v=>[v.name,v.sequence]));
  for(const stop of stops){
    const destinations=stop.loads.map(l=>byId.get(l.id));
    destinations.sort((a,b)=>(unload.get(b)||0)-(unload.get(a)||0));
    destinations.forEach(name=>names.add(name));
  }
  const slots=open.map(z=>z.sortOrder).sort((a,b)=>a-b);
  const rank=new Map([...names].map((name,i)=>[name,i]));
  open.sort((a,b)=>(rank.get(a.destination)??Infinity)-(rank.get(b.destination)??Infinity)||a.sortOrder-b.sortOrder);
  const numbers=new Map(open.map((z,i)=>[z,slots[i]]));
  return s.zones.map(z=>{
    const n=numbers.get(z);
    return n===undefined||n===z.sortOrder?z:{...z,sortOrder:n,name:"Stack "+(n+1)};
  });
}

export function loadContract(s,stops,location,id,choice=""){
  const work=activeVisit(s,stops,location,choice);
  if(work.phase!=="load"||work.liftConflict||(work.combined?"*":work.contract.id)!==id)return null;
  const contracts=s.contracts.map(c=>!c.items.some(i=>work.loads.has(i.id))?c:{...c,items:c.items.map(item=>
    work.loads.has(item.id)?{...item,loadedScu:item.loadedScu+work.loads.get(item.id)}:item)});
  const next={...s,contracts};
  if(s.ship)next.pins=work.placement.boxes
    .filter(b=>b.phase==="loaded"||(b.phase==="next"&&work.loads.has(b.id)))
    .map(b=>({...b,phase:"loaded"}));
  return next;
}

// Keep occupied cells in context, without instructions for unrelated freight.
export function localPlan(s,stops,work) {
  const p=work.placement||planHold(s,stops,work.priority);
  const unloading=work.phase==="unload";
  const items=p.items.filter(i=>unloading?work.unloadIds.has(i.id):work.loads.has(i.id));
  const boxes=p.boxes.filter(b=>b.phase==="loaded" || (b.phase==="next" && work.loads.has(b.id)))
    .map(b=>({...b,context:b.phase==="loaded" && !work.unloadIds.has(b.id)}));
  return {...p,items,boxes,work,buffer:0,missing:work.phase==="load"||work.phase==="blocked"?
    Math.max(0,stops[0].loadScu-(work.stopScu??work.loadScu)):0,
    hard:boxes.reduce((n,b)=>n+(!b.context&&p.bays[b.bay].hard?b.size:0),0)};
}

export function timeline(stops) {
  return stops.flatMap((stop,index)=>["unload","load"]
    .filter(phase=>stop[phase+"Scu"]>0)
    .map(phase=>({index,phase,location:stop.name,amount:stop[phase+"Scu"]})));
}

// Replay only preceding steps on a copy. Removed boxes free their exact cells
// before the current stop's pickups are packed, even on repeat visits.
export function previewStep(session,route,target) {
  let s=structuredClone(session);
  for(let index=0;index<=target.index;index++){
    const stop=route[index];
    const stops=route.slice(index);
    if(stop.unloadScu){
      if(index===target.index && target.phase==="unload")return {s,stops};
      for(const item of cargo(s))if(item.dropoffLocation===stop.name)item.unloadedScu=item.loadedScu;
      s.pins=(s.pins||[]).filter(b=>b.name!==stop.name);
      stops[0]={...stop,unloadScu:0};
    }
    if(index===target.index)return {s,stops};
    if(stop.loadScu){
      const p=planHold(s,stops);
      if(p.boxes.filter(b=>b.phase==="next").reduce((n,b)=>n+b.size,0)!==stop.loadScu)return null;
      const amounts=new Map(stop.loads.map(r=>[r.id,r.amount]));
      s={...s,pins:p.boxes.filter(b=>b.phase!=="later").map(b=>({...b,phase:"loaded"}))};
      for(const item of cargo(s))item.loadedScu+=amounts.get(item.id)||0;
    }
  }
  return null;
}

import {planHold, cargo, pickupOrder} from "./hold.js?v=76";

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

// Compare the goods on this elevator trip, once per contract.
export function activeVisit(s,stops,location,choice=""){
  const priority=choice==="*"?"":choice;
  const work=visit(s,stops,location,priority);
  if(work.phase!=="load")return work;
  const queue=pickupOrder(s,stops).filter(c=>c.items.some(i=>work.loads.has(i.id)));
  const owners=new Map(),overlap=new Map();
  for(const c of queue)for(const item of c.items){
    if(!work.loads.has(item.id))continue;
    const name=item.commodity.trim().replace(/\s+/g," ");
    const key=name.toLowerCase();
    if(owners.has(key)&&owners.get(key)!==c)overlap.set(key,name);
    owners.set(key,c);
  }
  const conflicts=[...overlap.values()];
  const combined=choice==="*"&&queue.length>1&&!conflicts.length;
  const contract=combined?null:queue.find(c=>c.id===choice)||queue[0];
  const loads=combined?work.loads:new Map(contract.items.filter(i=>work.loads.has(i.id)).map(i=>[i.id,work.loads.get(i.id)]));
  return {...work,contract,combined,priority,queue,conflicts,remaining:queue.length,stopScu:work.loadScu,loads,
    loadScu:[...loads.values()].reduce((sum,n)=>sum+n,0)};
}

export function loadContract(s,stops,location,id,choice=""){
  const work=activeVisit(s,stops,location,choice);
  if(work.phase!=="load"||(work.combined?"*":work.contract.id)!==id)return null;
  const contracts=s.contracts.map(c=>!c.items.some(i=>work.loads.has(i.id))?c:{...c,items:c.items.map(item=>
    work.loads.has(item.id)?{...item,loadedScu:item.loadedScu+work.loads.get(item.id)}:item)});
  const next={...s,contracts};
  if(s.ship)next.pins=planHold(s,stops,work.priority).boxes
    .filter(b=>b.phase==="loaded"||(b.phase==="next"&&work.loads.has(b.id)))
    .map(b=>({...b,phase:"loaded"}));
  return next;
}

// Keep occupied cells in context, without instructions for unrelated freight.
export function localPlan(s,stops,work) {
  const p=planHold(s,stops,work.priority);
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

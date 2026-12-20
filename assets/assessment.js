import {crates,maxCrate,cargo,planHold} from "./hold.js?v=113";

// Replay an entire proposed itinerary on a copy. Pins survive each leg until delivery.
export function assess(session,route,focus=new Set(),preview=false){
  let s=structuredClone(session),grid=null,hard=0,missing=0,blocked=false,close=false;
  const items=new Map(cargo(s).map(i=>[i.id,i]));
  const stops=route.slice();
  const frames=[],limit=maxCrate(s.ship);
  let failedAt="",failedIndex=-1,oversized=0;
  let current=preview&&s.ship?planHold({...s},[]):null;
  for(let index=0;index<route.length;index++){
    const stop=stops[index];
    if(stop.unloadScu){
      for(const row of items.values())if(row.dropoffLocation===stop.name)row.unloadedScu=row.loadedScu;
      s.pins=s.pins?.filter(b=>b.name!==stop.name);
      stops[index]={...stop,unloadScu:0};
    }
    if(!stop.loadScu){
      if(current)frames.push({...current,boxes:current.boxes.filter(b=>b.name!==stop.name)});
      current=frames.at(-1);
      continue;
    }
    if(s.ship){
      for(const load of stop.loads){
        const item=items.get(load.id);
        const size=crates.find(([n])=>n<=item.quantityScu-item.loadedScu&&n<=(item.boxLimit||32))?.[0];
        if(size>limit)oversized=Math.max(oversized,size);
      }
      const plan=planHold(s,stops.slice(index));
      const next=plan.boxes.filter(b=>b.phase==="next");
      if(!grid||(!grid.boxes.some(b=>focus.has(b.id))&&next.some(b=>focus.has(b.id))))grid=plan;
      hard+=next.reduce((n,b)=>n+(plan.bays[b.bay].hard?b.size:0),0);
      close ||= plan.gap<plan.preferred;
      blocked ||= plan.blocked;
      missing=stop.loadScu-next.reduce((n,b)=>n+b.size,0);
      if(preview){
        current={entry:plan.entry,bays:plan.bays.map(({cells,margin,...bay})=>bay),
          boxes:plan.boxes.filter(b=>b.phase!=="later").map(b=>({...b,phase:"loaded"}))};
        frames.push(current);
      }
      if(missing||blocked||oversized){failedIndex=index;failedAt=stop.name;grid=plan;break}
      s={...s,pins:plan.boxes.filter(b=>b.phase!=="later").map(b=>({...b,phase:"loaded"}))};
    }
    for(const load of stop.loads)items.get(load.id).loadedScu+=load.amount;
  }
  const incomplete=[...items.values()].some(i=>i.quantityScu>i.unloadedScu);
  const split=new Set(route.filter(v=>v.loadScu).map(v=>v.name)).size<route.filter(v=>v.loadScu).length;
  const status=oversized?oversized+" SCU crate exceeds "+limit+" SCU grid limit":missing?missing+" SCU unplaced":blocked?"Blocked access":incomplete?"Incomplete route":!session.ship?"Manual grid check":split?"Repeat pickup":hard?hard+" SCU · limited reach":"Fits estimated grid";
  return {frames,failedIndex,oversized,grid,hard,missing,blocked,incomplete,split,close,failedAt,status};
}

import {cargo,planHold} from "./hold.js?v=85";

// Replay an entire proposed itinerary on a copy. Pins survive each leg until delivery.
export function assess(session,route,focus=new Set()){
  let s=structuredClone(session),grid=null,hard=0,missing=0,blocked=false,close=false;
  const items=new Map(cargo(s).map(i=>[i.id,i]));
  const stops=route.slice();
  let failedAt="";
  for(let index=0;index<route.length;index++){
    const stop=stops[index];
    if(stop.unloadScu){
      for(const row of items.values())if(row.dropoffLocation===stop.name)row.unloadedScu=row.loadedScu;
      s.pins=s.pins?.filter(b=>b.name!==stop.name);
      stops[index]={...stop,unloadScu:0};
    }
    if(!stop.loadScu)continue;
    if(s.ship){
      const plan=planHold(s,stops.slice(index));
      const next=plan.boxes.filter(b=>b.phase==="next");
      if(!grid||(!grid.boxes.some(b=>focus.has(b.id))&&next.some(b=>focus.has(b.id))))grid=plan;
      hard+=next.reduce((n,b)=>n+(plan.bays[b.bay].hard?b.size:0),0);
      close ||= plan.gap<plan.preferred;
      blocked ||= plan.blocked;
      missing=stop.loadScu-next.reduce((n,b)=>n+b.size,0);
      if(missing||blocked){failedAt=stop.name;grid=plan;break}
      s={...s,pins:plan.boxes.filter(b=>b.phase!=="later").map(b=>({...b,phase:"loaded"}))};
    }
    for(const load of stop.loads)items.get(load.id).loadedScu+=load.amount;
  }
  const incomplete=[...items.values()].some(i=>i.quantityScu>i.unloadedScu);
  const split=new Set(route.filter(v=>v.loadScu).map(v=>v.name)).size<route.filter(v=>v.loadScu).length;
  const status=missing?missing+" SCU unplaced":blocked?"Blocked access":incomplete?"Incomplete route":!session.ship?"Manual grid check":split?"Repeat pickup":hard?hard+" SCU · limited reach":"Fits estimated grid";
  return {grid,hard,missing,blocked,incomplete,split,close,failedAt,status};
}

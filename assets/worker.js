import {getRouteChecklist} from "./route-planner.js?v=51";
self.onmessage=({data:{session,startLocation,systems,travel}})=>{
  self.postMessage(getRouteChecklist(session,{
    startLocation,travel,forceStartStop:!session.pinnedStop,deep:true,
    zoneName:(s,id)=>s.zones.find(z=>z.id===id)?.name||"Unassigned",
    getLocationSystem:name=>systems.get(name.toLowerCase())||"",
  }));
};

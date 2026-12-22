// Floor width, depth from the loading opening, height, optional maximum box size.
// Derived from the 5.0 community guide. Separate grids never share a container.
const pair = (w,d,h) => [[w,d,h],[w,d,h]];
const hangar=pair(2,4,4);
const idris=[...pair(2,40,4,16),...pair(16,8,2,16),[14,6,2,16],[2,3,1,2]];
const starfarer=[[5,6,5,24],...pair(3,5,4,16),...pair(2,2,2),[1,5,1]];
export const ships = {
  "RSI Galaxy": ["Rear",hangar],
  "RSI Galaxy + Medical Module": ["Rear",[...hangar,[1,2,2]]],
  "RSI Galaxy + Cargo Module": ["Lift",[...pair(4,16,4),...hangar,[6,12,3]]],
  "RSI Apollo Triage": ["Rear",pair(2,4,2,2)],
  "RSI Apollo Medivac": ["Rear",pair(2,4,2,2)],
  "RSI Salvation": ["Rear",[[2,2,1],[1,2,1]]],
  "RSI Aurora Mk II": ["External",[[1,2,1]]],
  "RSI Aurora Mk II + TS Module": ["External",[[1,2,1],[2,3,1,2]]],
  ...Object.fromEntries(["ES","LN","LX","MR","CL","SE"].map(v=>
    ["RSI Aurora Mk I "+v,["External",[[1,["CL","SE"].includes(v)?6:3,1]]]])),
  "Drake Golem OX": ["External",pair(2,8,2)],
  "Aegis Idris-M": ["Rear",idris],
  "Aegis Idris-P": ["Rear",[...idris,...Array(4).fill([2,3,2,2])]],
  "Aegis Tiburon": ["Lift",[[4,8,2]]],
  "Aegis Redeemer": ["Rear",[[1,1,2]]],
  "Aegis Retaliator + Cargo Modules": ["Lift",[[3,6,2],[3,6,2,16],[1,1,2]]],
  "Anvil Paladin": ["Rear",[[1,4,1]]],
  "Anvil Auxilia": ["Rear",pair(1,2,1)],
  "Anvil F7C Hornet Mk II": ["Lift",[[1,2,1]]],
  "MISC Reliant Tana": ["Rear",[[1,1,1]]],
  "MISC Starfarer": ["Rear",starfarer],
  "MISC Starfarer Gemini": ["Rear",starfarer],
  "MISC Fortune": ["External",[[2,2,1],...pair(1,4,1),[2,2,1]]],
  "MISC Pelican": ["Rear",[[1,2,1]]],
  "Origin 100i": ["Rear",[[1,2,1]]],
  "Origin 125a": ["Rear",[[1,2,1]]],
  "Origin M80": ["Rear",[[1,2,1]]],
  "Origin 600i Touring": ["Lift",[...pair(1,4,2),...pair(1,1,2)]],
  "Origin 600i Explorer": ["Lift",[...Array(4).fill([1,4,2]),[2,2,3,2]]],
  "Origin 890 Jump": ["Lift",[[6,12,4],...pair(3,6,2,16),...pair(1,4,2),...pair(1,3,2)]],
  "Gatac Syulen": ["External",Array(6).fill([1,1,1])],
  "Gatac Hyun": ["External",[[2,4,4]]],
  "Gatac Tyilui": ["External",pair(4,6,2)],
  "Grey's Market Shiv": ["Rear",[[2,8,2]]],
  "Drake Ironclad": ["Front", [...pair(6,20,6), ...pair(6,10,6), ...Array(5).fill([2,2,2,1])]],
  "Drake Ironclad Assault": ["Front",pair(6,20,6)],
  "Drake Caterpillar": ["Side",[[6,4,2],[4,4,1],...Array.from({length:4},()=>[[5,6,4],[4,1,2]]).flat()]],
  "Drake Cutlass Red": ["Rear",pair(1,3,2)],
  "Drake Cutlass Blue": ["Rear",pair(1,3,2)],
  "Drake Cutter Scout": ["Rear",[[1,2,1]]],
  "Drake Cutter Rambler": ["Rear",[[1,2,1]]],
  "Drake Clipper": ["Rear",[[2,3,2]]],
  "Drake Cutlass Black": ["Rear", [[4,5,2],[1,3,2]]],
  "Drake Corsair": ["Rear",[[4,9,2]]],
  "Drake Cutter": ["Rear",[[1,4,1]]],
  "Drake Vulture": ["Rear",[[2,3,2]]],
  "Crusader Intrepid": ["Lift",pair(1,4,1)],
  "Crusader C1 Spirit": ["Rear",pair(2,8,2)],
  "Crusader C2 Hercules": ["Rear",[[8,15,4],[6,9,4]]],
  "Crusader M2 Hercules": ["Rear",[[8,15,3],[6,9,3]]],
  "Crusader A2 Hercules": ["Rear",[[6,18,2]]],
  "Crusader Mercury Star Runner": ["Rear",[[6,6,3],[1,3,2]]],
  "RSI Constellation Taurus": ["Lift",[[4,14,3],[1,3,2]]],
  "RSI Constellation Andromeda": ["Lift",[[4,8,3]]],
  "RSI Constellation Aquila": ["Lift",[[4,8,3]]],
  "RSI Constellation Phoenix": ["Lift",[[5,8,2]]],
  "RSI Constellation Mk V Centaurus": ["Lift",[[6,10,4]]],
  "RSI Perseus": ["Lift",[[8,6,2]]],
  "RSI Zeus Mk II ES": ["Rear",[[4,4,2]]],
  "RSI Zeus Mk II CL": ["Rear",[[5,8,3],...pair(1,2,2)]],
  "RSI Polaris": ["Side",pair(6,12,4)],
  "RSI Hermes": ["Rear",pair(4,18,2)],
  "MISC Hull A": ["External",Array(4).fill([2,4,2])],
  "MISC Hull B": ["External",Array(4).fill([4,16,2])],
  "MISC Hull C": ["External",Array.from({length:8},()=>[[8,8,6],[4,8,6]]).flat()],
  "MISC Freelancer": ["Rear",[[2,9,3],[2,2,3]]],
  "MISC Freelancer DUR": ["Rear",[[2,5,3],[1,2,3]]],
  "MISC Freelancer MIS": ["Rear",[[2,5,3],[1,2,3]]],
  "MISC Reliant Kore": ["Rear",pair(1,3,1)],
  "MISC Freelancer MAX": ["Rear",[[4,9,3],[2,3,2]]],
  "MISC Starlancer MAX": ["Side",[...pair(2,8,3),...pair(2,16,2)]],
  "MISC Starlancer TAC": ["Rear",pair(2,8,3)],
  "Argo RAFT": ["External",[[8,12,2]]],
  "Argo SRV": ["Rear",[[4,3,1]]],
  "Argo MOLE": ["Rear",[[4,4,2]]],
  "Argo MPUV-1T": ["External",[[2,4,2]]],
  "Argo MPUV-1C": ["Rear",[[2,2,1]]],
  "Argo MOTH": ["External",[...pair(4,6,4),[4,4,2]]],
  "Aegis Avenger Titan": ["Rear",[[2,4,1]]],
  "Aegis Reclaimer": ["Lift",[...pair(3,2,3),...pair(3,3,3),...pair(3,5,3),...pair(5,7,2),...pair(5,5,2)]],
  "Aegis Hammerhead": ["Lift",[[4,8,2]]],
  "Anvil Carrack": ["Side",Array.from({length:3},()=>[[4,4,4],[4,3,2],[4,4,4]]).flat()],
  "Anvil Asgard": ["Rear",[[5,9,4]]],
  "Anvil Valkyrie": ["Rear",[[5,6,3]]],
  "Anvil Liberator": ["Side",[[8,10,4],[4,5,4]]],
  "Anvil Pisces C8X": ["Rear",pair(1,2,1)],
  "Anvil Pisces C8": ["Rear",pair(1,2,1)],
  "Origin 300i": ["Lift",[[2,4,1]]],
  "Origin 315p": ["Lift",[[2,6,1]]],
  "Origin 325a": ["Lift",[[2,2,1]]],
  "Origin 350r": ["Lift",[[2,2,1]]],
  "Origin 400i": ["Lift",[[3,7,2]]],
  "Origin 135c": ["Rear",[[1,6,1]]],
  "Esperia Prowler Utility": ["External",pair(2,4,2)],
  "Gatac Railen": ["External",[[8,16,4],...pair(2,8,4)]],
  "Consolidated Outland Mustang Alpha": ["Rear",[[1,4,1]]],
  "Consolidated Outland Nomad": ["Rear",[[3,4,2]]],
};
// Stepped, obstructed or ambiguous bays represented by rectangular planning volumes.
export const approximate = new Set([
  "Aegis Idris-M","Aegis Idris-P","Aegis Retaliator + Cargo Modules","MISC Starfarer","MISC Starfarer Gemini",
  "Origin 890 Jump","Origin 600i Touring","Origin 600i Explorer","MISC Fortune","RSI Galaxy + Medical Module",
  "Drake Ironclad","Drake Caterpillar","Aegis Reclaimer","Anvil Carrack","Anvil Liberator",
  "Crusader Mercury Star Runner","RSI Zeus Mk II CL","Argo RAFT","Argo MOTH","Gatac Railen",
  "MISC Freelancer","MISC Freelancer MAX","MISC Freelancer DUR","MISC Freelancer MIS",
  "MISC Starlancer MAX","MISC Hull B","MISC Hull C","Origin 315p","Origin 400i",
]);
export const capacity = name => ships[name]?.[1].reduce((n,[w,d,h])=>n+w*d*h,0) || 0;
export const crates = [[32,2,8,2],[24,2,6,2],[16,2,4,2],[8,2,2,2],[4,2,2,1],[2,1,2,1],[1,1,1,1]];
export const cargo = s => s.contracts.flatMap(c=>c.status==="cancelled"?[]:c.items);
export const aboard = s => cargo(s).reduce((n,i)=>n+i.loadedScu-i.unloadedScu,0);

export function assignSections(s, colors) {
  const names = [...new Set(cargo(s).filter(i=>i.unloadedScu<i.quantityScu).map(i=>i.dropoffLocation))];
  const zones = names.map(name=>s.zones.find(z=>z.destination===name)).filter(Boolean);
  for (const name of names) {
    if (zones.some(z=>z.destination===name)) continue;
    let index=0;
    while(zones.some(z=>z.sortOrder===index)) index++;
    let key=index;
    while(zones.some(z=>z.id==="section_"+key))key++;
    const color=colors.find(c=>!zones.some(z=>z.color===c))||colors[index%colors.length];
    zones.push({id:"section_"+key,name:"Stack "+(index+1),destination:name,sortOrder:index,color});
  }
  return {...s, zones, contracts:s.contracts.map(c=>({...c,items:c.items.map(item=>{
    const id=zones.find(z=>z.destination===item.dropoffLocation)?.id;
    return id ? {...item,assignedZoneIds:[id],assignedZoneId:id} : item;
  })}))};
}

// Start with the contract reaching furthest down the route. Use the same
// priority within each destination so later contracts never support earlier ones.
export function pickupOrder(session,stops){
  const next=new Set(stops[0]?.loads?.map(row=>row.id));
  const order=new Map();
  for(const stop of stops)if(stop.unloadScu&&!order.has(stop.name))order.set(stop.name,stop.sequence);
  return session.contracts.map(contract=>({
    contract,depth:Math.max(...contract.items.filter(i=>next.has(i.id)).map(i=>order.get(i.dropoffLocation)??Infinity))
  })).filter(row=>row.depth!==-Infinity).sort((a,b)=>b.depth-a.depth).map(row=>row.contract);
}

function wave(session, stops, first) {
  const items = cargo(session).map(item=>({
    ...item, name:item.dropoffLocation, loaded:item.loadedScu-item.unloadedScu, next:0, later:0,
    order:stops.find(stop=>stop.name===item.dropoffLocation && stop.unloadScu)?.sequence ?? Infinity,
  }));
  for (const [index,stop] of stops.entries()) {
    if (stop.unloadScu) break;
    for (const load of stop.loads) {
      const row=items.find(i=>i.id===load.id);
      if(row) row[index?"later":"next"]+=load.amount;
    }
  }
  const priority=new Map(pickupOrder(session,stops).flatMap((c,index)=>c.items.map(i=>[i.id,index])));
  const selected=new Set(session.contracts.find(c=>c.id===first)?.items.map(i=>i.id));
  const rank=i=>i.next?(selected.has(i.id)?-1:priority.get(i.id)):Infinity;
  return items.filter(i=>i.loaded+i.next+i.later).sort((a,b)=>a.order-b.order ||
    rank(a)-rank(b) || b.quantityScu-a.quantityScu);
}

export function maxCrate(ship){
  return crates.find(([size,w,d,h])=>ships[ship]?.[1].some(([W,D,H,max=32])=>
    size<=max && h<=H && ((w<=W && d<=D)||(d<=W && w<=D))))?.[0]??0;
}
export const loadingTools=ship=>ship==="Origin 400i"?["Handheld","ATLS","External"]:["Ship tractor","Handheld","ATLS","External"];
export const effectiveBeam=s=>loadingTools(s.ship).includes(s.beam)?s.beam:loadingTools(s.ship)[0];
export const fixedCrates=s=>s.packing==="Largest first" ||
  (!s.packing && (s.ship?.startsWith("Drake Ironclad") || s.ship==="Origin 400i"));

// Predict the freight elevator inventory before considering any bay geometry.
function pack(session, items, gap, shallowLimit=0, largeFirst=false, deep=false, limit=Infinity, compact="") {
  const [entry,grids]=ships[session.ship];
  const galaxy=session.ship==="RSI Galaxy + Cargo Module";
  const bays=grids.map(([w,d,h,max=32],index)=>{
    const hard=session.ship.startsWith("Drake Ironclad") && session.beam==="Ship tractor" && index<4 && index%2===0;
    const label=galaxy?["Left","Right","Hangar L","Hangar R","Lift"][index]:index>=4 && max===1 ? "Vault "+(index-3) : (grids.length===1?"Main":String.fromCharCode(65+index));
    return {w,d,h,index,max,label,hard,centerLift:galaxy&&index===4,cells:Array(w*d*h).fill(null),margin:Array.from({length:w*d},()=>new Set())};
  });
  const sequence=[...bays].sort((a,b)=>Number(a.max===1)-Number(b.max===1)||Number(a.hard)-Number(b.hard));
  // The Ironclad wall variant reserves the inside four columns for side access.
  const wall=compact==="wall";
  const ramp=!wall&&["Front","Rear","Side"].includes(entry);
  const extended=session.ship==="Drake Ironclad"&&!session.reverse;
  const lane=b=>extended&&b.index<4?b.index%2:b.index;
  const offset=b=>extended&&[2,3].includes(b.index)?20:0;
  if(deep)sequence.sort((a,b)=>Number(a.max===1)-Number(b.max===1)||Number(a.hard)-Number(b.hard)||offset(b)-offset(a));
  const boxes=[];
  // Index complete approach lanes, including every vertical cell crossed by a crate.
  const tracks=new Map();
  function track(b,x,z){
    const key=(lane(b)*128+z)*256+x;
    if(!tracks.has(key))tracks.set(key,[]);
    return tracks.get(key);
  }
  const distance=(b,y,d)=>offset(b)+(session.reverse?b.d-y-d:y);
  const phaseRank={loaded:0,next:1,later:2};
  function reachable(b,x,y,z,w,d,h,item,phase){
    if(!ramp)return true;
    const dist=distance(b,y,d);
    for(let i=x;i<x+w;i++)for(let k=z;k<z+h;k++){
      for(const other of track(b,i,k)){
        const front=distance(bays[other.bay],other.y,other.d)<dist;
        if(front && phaseRank[other.phase]<phaseRank[phase])return false;
        if(!front && phaseRank[other.phase]>phaseRank[phase])return false;
        if(deep && (front?other.order>item.order:other.order<item.order))return false;
      }
    }
    return true;
  }
  let missing=0, hard=0, blocked=false;
  function place(box) {
    const {bay,x,y,z,w,d,h,name}=box;
    const b=bays[bay];
    boxes.push(box);
    if(ramp)for(let i=x;i<x+w;i++)for(let k=z;k<z+h;k++)track(b,i,k).push(box);
    if(b.hard) hard+=w*d*h;
    markCells(b,box,gap);
  }
  const remaining=new Map(items.map(i=>[i.id,i.loaded]));
  // Retain already confirmed positions before allocating future work.
  for(const box of [...(session.pins||[])].sort((a,b)=>a.z-b.z)) {
    const item=items.find(i=>i.id===box.id && i.name===box.name);
    if(!item || box.size>(item.boxLimit||32) || remaining.get(box.id)<box.size) continue;
    const bay=bays[box.bay];
    if(box.z>0){
      const beneath=(box.z-1)*bay.d*bay.w;
      let supported=true;
      for(let y=box.y;y<box.y+box.d;y++)for(let x=box.x;x<box.x+box.w;x++)
        if(bay.cells[beneath+y*bay.w+x]?.name!==box.name)supported=false;
      if(!supported)continue;
    }
    place({...box,order:item.order,phase:"loaded"});
    remaining.set(box.id,remaining.get(box.id)-box.size);
  }
  function fits(b,x,y,z,w,d,item,phase) {
    for(let j=y;j<y+d;j++) for(let i=x;i<x+w;i++) {
      const p=j*b.w+i, pad=b.margin[p], base=b.cells[p];
      if(pad.size && (pad.size>1 || !pad.has(item.name))) return false;
      if(base && base.name!==item.name) return false;
      const below=z&&b.cells[(z-1)*b.w*b.d+p];
      if(b.cells[z*b.w*b.d+p] || (z&&!below))return false;
      if(below && below.phase!==phase && (below.phase==="later"||phase==="loaded"))return false;
    }
    return true;
  }
  // Compare sizes across equally accessible bays before filling narrow gaps.
  const eligible=compact==="directLift"?sequence.filter(b=>b.centerLift):sequence;
  const choices=eligible.flatMap(bay=>crates.map(crate=>({bay,crate})));
  if(largeFirst)choices.sort((a,b)=>Number(a.bay.max===1)-Number(b.bay.max===1) ||
    Number(a.bay.hard)-Number(b.bay.hard) || b.crate[0]-a.crate[0]);
  if(galaxy)choices.sort((a,b)=>a.bay.centerLift-b.bay.centerLift);
  function find(item,n,phase,required) {
    const peers=compact&&compact!=="directLift"?boxes.filter(b=>b.name===item.name):[];
    let best,score=Infinity;
    for(const {bay,crate:[size,a,b,h]} of choices) {
      if(wall&&(bay.index!==1||a>2||b>2))continue;
      if(required && size!==required)continue;
      const {w:W,d:D,h:H,index}=bay;
      // Try a shallow last row to avoid leaving thin strips for the next destination.
      const edge=session.reverse?D-1:0;
      const shallow=n<=shallowLimit && W>=4 && H>=2 &&
        bay.cells.slice((H-1)*W*D+edge*W,(H-1)*W*D+edge*W+W).every(c=>c?.name===item.name);
      if(size>n || size>bay.max || size>(item.boxLimit||32) || h>H) continue;
      for(const [w,d] of a===b?[[a,b]]:[[a,b],[b,a]]) {
        if(w>W||d>D||(shallow && d>2)) continue;
        const usable=Math.min(D,limit-offset(bay));
        for(let t=0;t<=usable-d;t++) for(let a=0;a<=(deep?W-w:H-h);a++) for(let b=0;b<=(deep?H-h:W-w);b++) {
          const col=deep?a:b,z=deep?b:a;
          const right=extended && index%2===1;
          const x=right?W-w-col:col;
          if(wall&&x<4)continue;
          const depth=deep?usable-d-t:t;
          const y=session.reverse?D-d-depth:depth;
          if(!fits(bay,x,y,z,w,d,item,phase)||!reachable(bay,x,y,z,w,d,h,item,phase))continue;
          const candidate={bay:index,x,y,z,w,d,h,size};
          if(wall)candidate.sideAccess=true;
          if(!peers.length)return candidate;
          // Prefer supported vertical space, then a shared edge over corner contact.
          if(z)return candidate;
          for(const other of peers){
            const dx=Math.max(x-other.x-other.w,other.x-x-w);
            const dy=Math.max(y-other.y-other.d,other.y-y-d);
            const separation=Math.max(0,dx)+Math.max(0,dy);
            const distance=100*separation+10*(dx===0&&dy===0)+Math.abs(2*(y-other.y)+d-other.d)+Math.abs(2*(x-other.x)+w-other.w);
            if(distance<score){score=distance;best=candidate}
          }
        }
      }
    }
    return best;
  }
  const fixed=fixedCrates(session)||compact==="directLift";
  // Reserve the lift for the final pickup and, within a pickup, the first delivery.
  const phases=["loaded","next","later"];
  const jobs=galaxy?phases.flatMap(phase=>[...items].sort((a,b)=>b.order-a.order).map(item=>({item,phase}))):
    (deep?[...items].sort((a,b)=>b.order-a.order):items).flatMap(item=>phases.map(phase=>({item,phase})));
  for(const {item,phase} of jobs) {
    let n=phase==="loaded"?remaining.get(item.id):item[phase];
    const reserve=phase==="loaded"?0:Math.max(0,item.quantityScu-item.loadedScu-n-(phase==="later"?item.next:0));
    while(n>0) {
      // A partial trip cannot turn a full-size crate into smaller boxes.
      const required=fixed?crates.find(([size])=>size<=n+reserve && size<=(item.boxLimit||32))?.[0]??0:0;
      const pos=find(item,n,phase,required);
      if(!pos && required && required<=n){
        // Identical boxes cannot fit either. Still try the actual remainder.
        missing+=n-n%required;
        n%=required;
        continue;
      }
      if(!pos) {missing+=n; break;}
      place({...pos,phase,id:item.id,name:item.name,order:item.order});
      n-=pos.size;
    }
  }
  for(const line of tracks.values()){
    const depth=box=>distance(bays[box.bay],box.y,box.d);
    line.sort((a,b)=>depth(a)-depth(b));
    if(line.some((b,i)=>i && line[i-1].order>b.order)){
      // Pinned side-loaded freight can leave via the open aisle in B.
      const clear=extended&&line.every(b=>b.bay===1&&b.phase==="loaded")&&
        line.some(b=>b.sideAccess)&&boxes.every(b=>b.bay!==1||b.x>=2);
      if(!clear)blocked=true;
    }
  }
  if(galaxy){
    const lift=boxes.filter(b=>bays[b.bay].centerLift);
    const sides=boxes.filter(b=>!bays[b.bay].centerLift);
    // Never silently move pinned cargo off a working elevator.
    blocked ||= lift.some(l=>sides.some(b=>phaseRank[l.phase]<phaseRank[b.phase]||l.order>b.order));
  }
  const buffer=bufferSize(bays);
  return {items,bays,boxes,blocked,missing,hard,buffer,gap,entry};
}

function markCells(b,box,gap){
  const {x,y,z,w,d,h,name}=box;
  for(let j=y;j<y+d;j++) for(let i=x;i<x+w;i++) {
    for(let k=z;k<z+h;k++) b.cells[(k*b.d+j)*b.w+i]=box;
    for(let v=Math.max(0,j-gap);v<=Math.min(b.d-1,j+gap);v++)
      for(let u=Math.max(0,i-gap);u<=Math.min(b.w-1,i+gap);u++) b.margin[v*b.w+u].add(name);
  }
}
const bufferSize=bays=>bays.reduce((n,b)=>n+b.margin.filter((m,p)=>m.size&&!b.cells[p]).length*b.h,0);

// Spread complete destination stacks only after choosing a feasible layout.
// Translate whole stacks to preserve the support beneath every crate.
function alignStacks(plan){
  if(plan.missing||plan.blocked)return;
  for(const bay of plan.bays.slice(0,2)){
    const boxes=plan.boxes.filter(b=>b.bay===bay.index);
    if(boxes.some(b=>b.phase==="later"||!Number.isFinite(b.order)))continue;
    const groups=new Map();
    for(const box of boxes){
      if(!groups.has(box.name))groups.set(box.name,{start:bay.d,end:0,order:box.order,boxes:[]});
      const g=groups.get(box.name);
      g.start=Math.min(g.start,box.y);
      g.end=Math.max(g.end,box.y+box.d);
      g.boxes.push(box);
    }
    const stacks=[...groups.values()].sort((a,b)=>a.order-b.order);
    if(stacks.length<3)continue;
    const free=bay.d-stacks.reduce((n,g)=>n+g.end-g.start,0);
    if(free<(stacks.length-1)*Math.max(1,plan.gap))continue;
    let cursor=0;
    for(const [i,g] of stacks.entries()){
      const depth=g.end-g.start;
      const target=stacks.length===3&&i===1?
        Math.max(cursor+plan.gap,Math.min(cursor+free-plan.gap,Math.round((bay.d-depth)/2))):
        cursor+Math.round(i*free/(stacks.length-1));
      g.shift=target-g.start;
      cursor+=depth;
    }
    if(stacks.some(g=>g.shift&&g.boxes.some(b=>b.phase==="loaded")))continue;
    // A/B share approach lanes with C/D. Keep those lanes intact when
    // occupied, and never put a new stack behind confirmed freight.
    const clearRear=!plan.boxes.some(b=>b.bay===bay.index+2);
    let pinnedInFront=false;
    for(const g of stacks){
      pinnedInFront ||= g.boxes.some(b=>b.phase==="loaded");
      g.sideShift=0;
      if(clearRear&&!pinnedInFront){
        g.sideShift=bay.index===1
          ? bay.w-Math.max(...g.boxes.map(b=>b.x+b.w))
          : -Math.min(...g.boxes.map(b=>b.x));
      }
    }
    if(stacks.some(g=>g.shift>0&&g.boxes.some(b=>b.phase==="next"))&&pinnedInFront)continue;
    bay.cells.fill(null);
    for(const pad of bay.margin)pad.clear();
    for(const g of stacks)for(const box of g.boxes){
      box.x+=g.sideShift;
      box.y+=g.shift;
      markCells(bay,box,plan.gap);
    }
  }
  plan.buffer=bufferSize(plan.bays);
}

// Top up an occupied destination before extending it along the wall.
// Only lift exposed crates, so no support is removed from under another box.
function topUpDestination(plan){
  const bay=plan.bays[1],boxes=plan.boxes.filter(b=>b.bay===1);
  const fixed=boxes.filter(b=>b.phase==="loaded");
  if(!fixed.length||plan.missing||plan.boxes.some(b=>b.bay===3))return;
  const overlaps=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.d&&b.y<a.y+a.d;
  const pending=boxes.filter(b=>b.phase==="next"&&b.w<=2&&b.d<=2&&
    fixed.some(f=>f.name===b.name)&&!fixed.some(f=>overlaps(b,f)));
  const onBase=(x,y,name)=>fixed.some(f=>f.name===name&&x>=f.x&&x<f.x+f.w&&y>=f.y&&y<f.y+f.d);
  let changed=false;
  for(const box of pending.sort((a,b)=>b.z-a.z)){
    if(boxes.some(b=>b.z>box.z&&overlaps(b,box)))continue;
    let best;
    for(let y=0;y<=bay.d-box.d;y++)for(let x=bay.w-box.w;x>=2;x--){
      let z;
      let flat=true;
      for(let j=y;j<y+box.d&&flat;j++)for(let i=x;i<x+box.w;i++){
        if(!onBase(i,j,box.name)){flat=false;break}
        const p=j*bay.w+i;
        let level=0;
        while(level<bay.h&&bay.cells[level*bay.w*bay.d+p])level++;
        const below=bay.cells[(level-1)*bay.w*bay.d+p];
        if(!below||below.name!==box.name||below.phase==="later"||
          level+box.h>bay.h||z!==undefined&&z!==level){flat=false;break}
        z=level;
      }
      if(!flat||best&&best.z<=z)continue;
      // Slide down the inner lane at placement height, then across the bay.
      const aisle={x:0,y:0,w:box.w,d:y+box.d};
      const turn={x:0,y,w:x+box.w,d:box.d};
      if(boxes.some(b=>b!==box&&b.z<z+box.h&&b.z+b.h>z&&
        (overlaps(aisle,b)||overlaps(turn,b))))continue;
      best={x,y,z};
    }
    if(!best)continue;
    Object.assign(box,best,{sideAccess:true});
    bay.cells.fill(null);
    for(const pad of bay.margin)pad.clear();
    for(const b of boxes)markCells(bay,b,plan.gap);
    changed=true;
  }
  if(changed)plan.buffer=bufferSize(plan.bays);
}

// A confirmed destination can have more freight on the next elevator.
// Move only detached, unconfirmed columns. Keep their support and a clear aisle.
function joinWallStacks(plan){
  const bay=plan.bays[1],boxes=plan.boxes.filter(b=>b.bay===1);
  if(plan.missing||plan.boxes.some(b=>b.bay===3))return;
  const fixed=boxes.filter(b=>b.phase==="loaded");
  if(!fixed.length||fixed.some(b=>b.x<2))return;
  const touches=(a,b)=>{
    const dx=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
    const dy=Math.min(a.y+a.d,b.y+b.d)-Math.max(a.y,b.y);
    return dx>=0&&dy>=0&&dx+dy>0;
  };
  const attached=new Set(fixed);
  for(const a of attached)for(const b of boxes){
    if(a.name===b.name&&touches(a,b))attached.add(b);
  }
  const moving=boxes.filter(b=>!attached.has(b)&&fixed.some(f=>f.name===b.name));
  if(!moving.length||moving.some(b=>b.phase!=="next"))return;
  const rest=boxes.filter(b=>!moving.includes(b));
  if(rest.some(b=>b.x<2))return;
  const moves=[];
  for(const name of new Set(moving.map(b=>b.name))){
    const group=moving.filter(b=>b.name===name);
    const right=Math.max(...group.map(b=>b.x+b.w));
    const start=Math.min(...group.map(b=>b.y));
    const depth=Math.max(...group.map(b=>b.y+b.d))-start;
    if(depth>4||group.some(b=>right-b.x>2))return;
    const anchors=rest.filter(b=>b.name===name&&b.phase==="loaded");
    const options=[Math.max(...anchors.map(b=>b.y+b.d)),Math.min(...anchors.map(b=>b.y))-depth];
    let found=false;
    for(const y of options){
      if(y<0||y+depth>bay.d)continue;
      if(rest.some(b=>b.y<y+depth+1&&b.y+b.d>y-1&&
        (b.name!==name||b.y<y+depth&&b.y+b.d>y)))continue;
      const shifted=group.map(b=>({...b,x:b.x+bay.w-right,y:b.y+y-start,sideAccess:true}));
      if(!shifted.some(b=>anchors.some(a=>touches(a,b))))continue;
      moves.push(...shifted);
      rest.push(...shifted);
      found=true;
      break;
    }
    if(!found)return;
  }
  plan.boxes=plan.boxes.filter(b=>!moving.includes(b)).concat(moves);
  bay.cells.fill(null);
  for(const pad of bay.margin)pad.clear();
  for(const box of rest)markCells(bay,box,plan.gap);
  plan.buffer=bufferSize(plan.bays);
}

// A short stack can travel straight down the inner aisle, then slide
// sideways into a clear opening. Require space for the reverse move too.
function fillWallGap(plan){
  if(plan.missing||plan.blocked||plan.boxes.some(b=>b.bay===3))return;
  const bay=plan.bays[1],boxes=plan.boxes.filter(b=>b.bay===1);
  const fixed=new Set(boxes.filter(b=>b.phase==="loaded").map(b=>b.name));
  if(fixed.size<2)return;
  // localPlan hides the other contracts. Allocate their columns as a group
  // so a hidden crate cannot occupy the aisle or split another stack.
  const groups=new Map(),rest=[];
  for(const b of boxes){
    if(fixed.has(b.name)){rest.push(b);continue}
    if(!groups.has(b.name))groups.set(b.name,[]);
    groups.get(b.name).push(b);
  }
  if(!groups.size||rest.some(b=>b.x<2))return;
  const columns=[];
  for(const group of groups.values()){
    const sorted=group.slice().sort((a,b)=>Number(a.phase==="later")-Number(b.phase==="later")||b.size-a.size);
    let z=0,w=2,d=2;
    const column=[];
    for(const box of sorted){
      if(box.w>w||box.d>d){
        if(box.d>w||box.w>d)return;
        [w,d]=[box.d,box.w];
      }else [w,d]=[box.w,box.d];
      column.push({...box,w,d,x:bay.w-w,z,sideAccess:true});
      z+=box.h;
    }
    if(z>bay.h)return;
    columns.push(column);
  }
  // Prefer a broad opening, then the end closer to the ramp for early drops.
  columns.sort((a,b)=>Number(a[0].phase==="later")-Number(b[0].phase==="later")||a[0].order-b[0].order);
  const gaps=[];
  for(let y=0;y<bay.d;){
    const occupied=i=>rest.some(b=>b.y<=i&&i<b.y+b.d);
    if(occupied(y)){y++;continue}
    const start=y;
    while(y<bay.d&&!occupied(y))y++;
    if(start&&y<bay.d)gaps.push({start,end:y,slots:[]});
  }
  for(const column of columns){
    const depth=column[0].d;
    const room=g=>g.end-g.start-g.slots.reduce((n,c)=>n+c[0].d,0);
    const gap=gaps.filter(g=>room(g)>=depth+g.slots.length+2)
      .sort((a,b)=>room(b)/(b.slots.length+1)-room(a)/(a.slots.length+1))[0];
    if(!gap)return;
    gap.slots.push(column);
  }
  for(const gap of gaps){
    const free=gap.end-gap.start-gap.slots.reduce((n,c)=>n+c[0].d,0);
    let cursor=gap.start;
    gap.slots.forEach((column,i)=>{
      const y=cursor+Math.floor(free*(i+1)/(gap.slots.length+1));
      for(const box of column)box.y=y;
      cursor+=column[0].d;
    });
  }
  const moved=columns.flat();
  plan.boxes=plan.boxes.filter(b=>b.bay!==1||fixed.has(b.name)).concat(moved);
  bay.cells.fill(null);
  for(const pad of bay.margin)pad.clear();
  for(const box of [...rest,...moved])markCells(bay,box,plan.gap);
  plan.buffer=bufferSize(plan.bays);
}
const planCache=new WeakMap();
// Count disconnected destination footprints on a single lift. The floor is
// sufficient because every layer must rest on cargo for the same destination.
function extraStacks(bay){
  const seen=new Set(),names=new Set();
  let extra=0;
  for(let i=0;i<bay.w*bay.d;i++){
    const name=bay.cells[i]?.name;
    if(!name||seen.has(i))continue;
    if(names.has(name))extra++;
    names.add(name);
    const queue=[i];
    seen.add(i);
    for(const pos of queue){
      const x=pos%bay.w;
      for(const next of [pos-bay.w,pos+bay.w,x?pos-1:-1,x+1<bay.w?pos+1:-1]){
        if(next>=bay.w*bay.d||seen.has(next)||bay.cells[next]?.name!==name)continue;
        queue.push(next);
        seen.add(next);
      }
    }
  }
  return extra;
}

export function planHold(session,stops,first="") {
  const cached=planCache.get(session);
  if(cached?.stops===stops&&cached.first===first)return cached.result;
  const items=wave(session,stops,first);
  const preferred=session.spacing==="Capacity"?0:2;
  const lift=ships[session.ship][0]==="Lift"&&ships[session.ship][1].length===1&&fixedCrates(session);
  // A direct shipment can stay on the platform throughout the flight.
  // Test actual crate footprints: the third layer cannot take 2-high crates.
  const directLift=session.ship==="RSI Galaxy + Cargo Module"&&items.length>0&&
    items.every(i=>!i.later&&i.name===items[0].name)&&
    items.reduce((n,i)=>n+i.loaded+i.next,0)<=216;
  function layout(gap) {
    if(directLift){
      const direct=pack(session,items,gap,0,false,false,Infinity,"directLift");
      if(!direct.missing&&direct.boxes.every(b=>direct.bays[b.bay].centerLift))return direct;
    }
    const ramp=fixedCrates(session)&&["Front","Rear","Side"].includes(ships[session.ship][0]);
    let best=pack(session,items,gap,0,false,ramp);
    if(lift){
      const grouped=pack(session,items,gap,0,false,false,Infinity,"lift");
      if(grouped.missing<best.missing||grouped.missing===best.missing&&extraStacks(grouped.bays[0])<=extraStacks(best.bays[0]))best=grouped;
    }
    if(ramp&&items.length){
      // First reserve the shortest workable approach from the ramp. Pack from
      // its far edge toward the exit, never translating confirmed placements.
      const cost=p=>p.missing*1e6+Number(p.blocked)*1e5+p.hard;
      const offset=b=>session.ship==="Drake Ironclad"&&!session.reverse&&[2,3].includes(b.index)?20:0;
      const depth=p=>p.boxes.reduce((max,box)=>{
        const bay=p.bays[box.bay];
        return Math.max(max,offset(bay)+(session.reverse?bay.d-box.y:box.y+box.d));
      },0);
      const shallow=pack(session,items,gap);
      const better=(a,b)=>cost(a)<cost(b)||cost(a)===cost(b)&&depth(a)<depth(b);
      if(better(shallow,best))best=shallow;
      let low=1,high=depth(best);
      while(low<=high){
        const mid=Math.floor((low+high)/2);
        const trial=pack(session,items,gap,0,false,true,mid);
        if(cost(trial)<=cost(best)){
          if(better(trial,best)||cost(trial)===cost(best)&&depth(trial)===depth(best))best=trial;
          high=mid-1;
        }else low=mid+1;
      }
    }
    const compare=other=>{
      if(other.missing>best.missing || other.hard>best.hard || (other.blocked&&!best.blocked))return;
      if(other.missing<best.missing || other.boxes.length<best.boxes.length)best=other;
    };
    if(fixedCrates(session))return best;
    if(best.boxes.length<=250 && new Set(items.map(i=>i.name)).size>1)
      compare(pack(session,items,gap,32));
    if(best.bays.length>1 && best.boxes.some(b=>b.phase!=="loaded"&&b.size<32)){
      compare(pack(session,items,gap,0,true));
      for(const limit of [96,192,288]){
        if(!best.boxes.some(b=>b.phase!=="loaded"&&b.size<=2))break;
        compare(pack(session,items,gap,limit));
      }
    }
    return best;
  }
  // Balanced may give up one gap if it avoids a run of tiny filler crates.
  const fragmented=p=>session.spacing==="Balanced" &&
    p.boxes.filter(b=>b.phase!=="loaded"&&b.size<=2).length>=6;
  const splitLift=p=>lift&&session.spacing==="Balanced"&&extraStacks(p.bays[0])>0;
  const liftLoad=p=>session.ship==="RSI Galaxy + Cargo Module"&&p.boxes.some(b=>!p.bays[b.bay].centerLift)?
    p.boxes.reduce((n,b)=>n+(p.bays[b.bay].centerLift&&b.phase!=="loaded"?b.size:0),0):0;
  let plan=layout(preferred);
  for(let gap=preferred-1;gap>=0 && (plan.missing || plan.hard || plan.blocked || liftLoad(plan) || fragmented(plan) || splitLift(plan));gap--) {
    const alt=layout(gap);
    const score=p=>p.missing*100000+Number(p.blocked)*10000+liftLoad(p)+(session.spacing==="Comfort"?0:p.hard);
    if(score(alt)<score(plan) || (splitLift(plan)&&score(alt)===score(plan)&&extraStacks(alt.bays[0])<extraStacks(plan.bays[0])) || (fragmented(plan) && score(alt)===score(plan) &&
      alt.boxes.length+4<plan.boxes.length))plan=alt;
  }
  if(session.ship==="Drake Ironclad"&&!session.reverse&&preferred)alignStacks(plan);
  // With confirmed cargo the shortest depth can put the next stack across
  // the aisle. Prefer a clear lane near the same wall, keeping a cell free.
  if(session.ship==="Drake Ironclad"&&!session.reverse&&session.spacing!=="Comfort"&&
      plan.gap>1&&plan.boxes.some(b=>b.phase==="loaded")){
    const separation=p=>p.boxes.reduce((sum,b)=>sum+(b.phase==="next"&&b.bay===1?
      (p.bays[1].w-b.x-b.w)*b.size:0),0);
    if(separation(plan)){
      const alt=layout(1);
      alignStacks(alt);
      const volume=p=>p.boxes.filter(b=>b.phase==="next"&&b.bay===1).reduce((n,b)=>n+b.size,0);
      if(!alt.blocked&&!alt.missing&&alt.hard<=plan.hard&&volume(alt)===volume(plan)&&
          separation(alt)<separation(plan))plan=alt;
    }
  }
  if(session.ship==="Drake Ironclad"&&!session.reverse){
    topUpDestination(plan);
    joinWallStacks(plan);
    if(preferred)fillWallGap(plan);
    // Only try the wall if the whole wave can fit in the two outer columns.
    // Repack pending boxes together so switching contracts preserves the aisle.
    const wallCapacity=2*plan.bays[1].d*plan.bays[1].h;
    const small=plan.boxes.reduce((n,b)=>n+b.size,0)<=wallCapacity&&plan.boxes.every(b=>b.w<=2&&b.d<=2&&(b.phase!=="loaded"||b.bay===1&&b.x>=4));
    const across=plan.boxes.some(b=>b.bay!==1);
    const reserve=items.filter(i=>i.next||i.later).length>1&&plan.boxes.some(b=>b.x<4);
    if(fixedCrates(session)&&!plan.missing&&small&&(across||reserve||extraStacks(plan.bays[1]))){
      for(let gap=plan.gap;gap>=0;gap--){
        const alt=pack(session,items,gap,0,false,false,Infinity,"wall");
        if(alt.missing||alt.boxes.length>plan.boxes.length||extraStacks(alt.bays[1])>0)continue;
        if(alt.boxes.every(b=>b.phase==="next")){
          alignStacks(alt);
          for(const b of alt.boxes)delete b.sideAccess;
        }
        plan=alt;
        break;
      }
    }
  }
  const result={...plan,preferred};
  planCache.set(session,{stops,first,result});
  return result;
}

export function predicted(scu,max){
  const result={};
  for(const [size] of crates)if(size<=max){
    result[size]=Math.floor(scu/size);scu%=size;
  }
  return result;
}

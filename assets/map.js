import {localPlan, activeVisit, visit, timeline, previewStep} from "./stop.js?v=117";
import {loadingTools,effectiveBeam,maxCrate,fixedCrates, ships, approximate, capacity, aboard, planHold} from "./hold.js?v=117";
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
export const shipOptions = (s,selected=s.ship) => `<option value="">Custom · manual zones</option>`+
 Object.keys(ships).sort().map(key=>`<option value="${key}" ${selected===key?"selected":""}>${key} · ${capacity(key).toLocaleString("en-US")} SCU</option>`).join("");
const control=(s,key,label,list)=>`<label>${label}<select data-setting="${key}">${list.map(v=>`<option ${s[key]===v?"selected":""}>${v}</option>`).join("")}</select></label>`;
export function shipControls(s) {
  return `<label>Ship<select data-setting="ship" ${s.ship&&aboard(s)?"disabled":""}>${shipOptions(s)}</select></label>
    ${s.ship?`<div class="hd-pair">${control(s,"spacing","Spacing",["Balanced","Comfort","Capacity"])}
    ${control({...s,beam:effectiveBeam(s)},"beam","Loading tool",loadingTools(s.ship))}</div>
    ${control({...s,packing:fixedCrates(s)?"Largest first":"Flexible"},"packing","Crate sizing",["Largest first","Flexible"])}
    <small>Grid max · ${maxCrate(s.ship)} SCU per crate</small>
    ${aboard(s)?"<small>Unload cargo before switching ships.</small>":""}`:""}
    ${control(s,"priority","Route priority",["Fewest stops","Fewest jumps","Fastest estimate"])}`;
}

function position(bays) {
  if(bays.some(b=>b.centerLift)){
    // Rear hangar below the two side grids, lift centred between them.
    const positions=[[0,0],[12,0],[3,18],[11,18],[5,2]];
    for(const b of bays)[b.left,b.top]=positions[b.index];
    return;
  }
  let left=0,top=0,max=0;
  const cols=bays.length===9 && bays[4].max===1?2:bays.length>5?4:bays.length>2?2:bays.length;
  for(const b of bays){
    if(b.index && b.index%cols===0){top+=max+2;left=0;max=0;}
    b.left=left;b.top=top;
    left+=b.w+1.5;max=Math.max(max,b.d);
    if(bays.length===9 && bays[4].max===1 && b.index>=4) {b.top=34;b.left=(b.index-4)*3;}
  }
}
function coords(b,box) {
  return `${b.label} · X${box.x+1} Y${box.y+1} Z${box.z+1}`;
}
// A destination can occupy several separate footprints in the same bay.
// Walk edge neighbours only, so a gap or corner contact keeps both badges.
function stackBadges(boxes,bays) {
  const footprints=new Map(), badges=[];
  for(const box of boxes){
    if(box.context)continue;
    const bay=bays[box.bay];
    const key=box.bay+":"+box.name;
    if(!footprints.has(key))footprints.set(key,{bay,name:box.name,cells:new Map()});
    const {cells}=footprints.get(key);
    for(let x=box.x;x<box.x+box.w;x++)for(let y=box.y;y<box.y+box.d;y++){
      const index=y*(bay.w+1)+x;
      cells.set(index,Math.max(cells.get(index)||0,box.z+box.h));
    }
  }
  for(const {bay,name,cells} of footprints.values()){
    const stride=bay.w+1;
    while(cells.size){
      const queue=[cells.keys().next().value];
      let z=0,top=[];
      for(const index of queue){
        const height=cells.get(index);
        if(!cells.delete(index))continue;
        if(height>z){z=height;top=[]}
        if(height===z)top.push([index%stride,Math.floor(index/stride)]);
        for(const next of [index-1,index+1,index-stride,index+stride])if(cells.has(next))queue.push(next);
      }
      const mean=axis=>top.reduce((sum,c)=>sum+c[axis],0)/top.length;
      let x=mean(0),y=mean(1);
      const distance=([u,v])=>(u-x)**2+(v-y)**2;
      if(!top.some(c=>distance(c)<=.5))[x,y]=top.reduce((a,b)=>distance(a)<distance(b)?a:b);
      const positions=[[x,y],...top.sort((a,b)=>distance(a)-distance(b))];
      badges.push({name,positions:positions.map(([u,v])=>[bay.left+u+.5,bay.top+v+.5,z])});
    }
  }
  return badges;
}

// Rotate the bounds into camera space. The projected axes are x-y,
// x-z and y-z (z scaled for the vertical pitch). Only boxes overlapping
// on all three projections need a back-to-front ordering constraint.
function painterOrder(boxes,bays,rot) {
  const nodes=boxes.map(box=>{
    const bay=bays[box.bay];
    let x=bay.left+box.x,y=bay.top+box.y,w=box.w,d=box.d;
    for(let i=0;i<rot;i++)[x,y,w,d]=[-y-d,x,d,w];
    const z=box.z*19/18,Z=(box.z+box.h)*19/18,X=x+w,Y=y+d;
    return {box,x,X,y,Y,z,Z,left:x-Y,right:X-y,behind:[]};
  }).sort((a,b)=>a.left-b.left);
  for(let i=0;i<nodes.length;i++){
    const a=nodes[i];
    for(let j=i+1;j<nodes.length && nodes[j].left<a.right;j++){
      const b=nodes[j];
      if(a.X-a.z<=b.x-b.Z || b.X-b.z<=a.x-a.Z ||
         a.Y-a.z<=b.y-b.Z || b.Y-b.z<=a.y-a.Z)continue;
      if(a.X<=b.x||a.Y<=b.y||a.Z<=b.z)b.behind.push(a);
      else a.behind.push(b);
    }
  }
  const ordered=[];
  function paint(node){
    if(node.seen)return;
    node.seen=true;
    node.behind.forEach(paint);
    ordered.push(node.box);
  }
  nodes.forEach(paint);
  return ordered;
}

export function draw(plan,s,mode,layer,rot,currentOnly=false) {
  position(plan.bays);
  const iso=mode==="3D";
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  function point(x,y,z=0) {
    if(iso) for(let i=0;i<rot;i++) [x,y]=[-y,x];
    const u=iso?(x-y)*18:x*25, v=iso?(x+y)*9-z*19:y*25;
    minX=Math.min(minX,u);minY=Math.min(minY,v);maxX=Math.max(maxX,u);maxY=Math.max(maxY,v);
    return `${u},${v}`;
  }
  function poly(points,color,opacity=1,stroke="#07151e") {
    return `<polygon points="${points.join(" ")}" fill="${color}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1"/>`;
  }
  function face(x,y,z,w,d) {
    return [point(x,y,z),point(x+w,y,z),point(x+w,y+d,z),point(x,y+d,z)];
  }
  const label=(x,y,z,t,color,size=12)=>`<text transform="translate(${point(x,y,z)})" y="4" fill="${color}" text-anchor="middle" font-family="monospace" font-size="${size}" font-weight="bold">${t}</text>`;
  const base=plan.bays.map(b=>{
    let floor="";
    for(let j=0;j<b.d;j++) for(let i=0;i<b.w;i++){
      const color=b.centerLift?"#624725":b.hard?"#783e37":"#203748";
      floor+=poly(face(b.left+i,b.top+j,0,1,1),color,1,"#112330");
    }
    return floor+label(b.left+b.w/2,b.top-.55,0,b.label+(b.hard?" !":""),b.hard||b.centerLift?"#ffbf65":"#a6c4dc",14);
  }).join("");
  const boxes=plan.boxes.filter(box=>(layer<0 || (box.z<=layer && box.z+box.h>layer)) &&
    (!currentOnly||box.phase!=="later"));
  const visible=iso?painterOrder(boxes,plan.bays,rot):boxes.sort((a,b)=>a.z-b.z);
  const surfaces=[];
  function record(box,points){
    const corners=points.map(p=>p.split(",").map(Number));
    surfaces.push({box,corners});
    return points;
  }
  function owner(x,y){
    for(let i=surfaces.length-1;i>=0;i--){
      const {box,corners}=surfaces[i];
      const [[a,b],[c,d],,[e,f]]=corners;
      const det=(c-a)*(f-b)-(d-b)*(e-a);
      const u=((x-a)*(f-b)-(y-b)*(e-a))/det;
      const v=((y-b)*(c-a)-(x-a)*(d-b))/det;
      if(u>=0&&u<=1&&v>=0&&v<=1)return box;
    }
  }
  function shade(color,factor){
    const rgb=color.slice(1).match(/../g).map(value=>Math.round(parseInt(value,16)*factor));
    return "rgb("+rgb.join(",")+")";
  }
  const shapes=visible.map(box=>{
    const b=plan.bays[box.bay],zone=s.zones.find(z=>z.destination===box.name);
    const factor=box.context ? .65 : box.phase==="later" ? .45 : box.phase==="loaded" ? .78 : 1;
    const color=shade(box.context?"#617989":zone.color,factor), x=b.left+box.x+.04,y=b.top+box.y+.04,w=box.w-.08,d=box.d-.08;
    const z=box.z+box.h;
    const top=face(x,y,z,w,d),bottom=face(x,y,box.z,w,d);
    let sides="";
    if(iso) for(let i=0;i<4;i++){
      const j=(i+1)%4;
      if(Number(top[i].split(",")[0])>Number(top[j].split(",")[0]))
        sides+=poly(record(box,[bottom[i],bottom[j],top[j],top[i]]),shade(box.context?"#617989":zone.color,factor*(i%2 ? .54 : .73)));
    }
    const rim=box.context?"#142638":box.phase==="loaded"?"#b6f9ee":"#081626";
    return `<g data-stack="${zone.sortOrder}" data-line="${esc(box.id)}"><title>${esc(box.name)} · ${box.size} SCU · ${coords(b,box)} · ${box.phase}</title>${sides}${poly(record(box,top),color,1,rim)}</g>`;
  }).join("");
  const radius=Math.max(9,Math.max(maxX-minX,maxY-minY)*.021);
  const used=[];
  const numbers=stackBadges(visible,plan.bays).map(({name,positions})=>{
    // Move a hidden badge onto exposed cargo instead of a foreground stack.
    const candidates=positions.map(pos=>point(...pos).split(",").map(Number));
    const matches=(x,y)=>{
      const box=owner(x,y);
      return box && !box.context && box.name===name;
    };
    const exposed=candidates.filter(([x,y])=>matches(x,y)&&used.every(([u,v])=>Math.hypot(u-x,v-y)>2*radius));
    if(!exposed.length)return "";
    const anchor=exposed.find(([x,y])=>matches(x-radius,y)&&matches(x+radius,y)&&matches(x,y-radius)&&matches(x,y+radius))||exposed[0];
    used.push(anchor);
    const zone=s.zones.find(zone=>zone.destination===name);
    return `<g data-stack="${zone.sortOrder}" pointer-events="none" transform="translate(${anchor.join(",")})">
      <circle r="${radius}" fill="#071521" stroke="${zone.color}" stroke-width="2"/>
      <text fill="white" text-anchor="middle" dy=".35em" font-size="${radius*1.25}" font-weight="700">${zone.sortOrder+1}</text></g>`;
  }).join("");
  // Bay depth runs inward from the loading edge, including side-access modules.
  // Project the direction before drawing so the arrow stays legible at every angle.
  let marker="";
  const entry=s.reverse?"Front":plan.entry;
  if(["Front","Rear","Side"].includes(entry)){
    const row=plan.bays.filter(b=>b.top===0);
    const x=Math.max(...row.map(b=>b.left+b.w))/2;
    const edge=s.reverse?Math.max(...row.map(b=>b.d)):0;
    const sign=s.reverse?-1:1;
    const outgoing=plan.work?.phase==="unload";
    // Build the arrow in deck coordinates. Keep its nearest vertex outside the opening.
    // When viewed across the roof, clear the projected height of the nearest bay.
    const behind=iso&&((rot===0||rot===3)===(sign>0));
    const gap=1.6+(behind?Math.max(...row.map(b=>b.h))*19/18:0);
    const tip=point(x,edge-sign*gap).split(",").map(Number);
    const tail=point(x,edge-sign*(gap+3.6)).split(",").map(Number);
    const angle=Math.atan2(tip[1]-tail[1],tip[0]-tail[0])*180/Math.PI+(outgoing?180:0);
    const c=Math.cos(angle*Math.PI/180),sn=Math.sin(angle*Math.PI/180);
    const points=[[0,0],[1.35,1.5],[.5,1.5],[.5,3.6],[-.5,3.6],[-.5,1.5],[-1.35,1.5]]
      .map(([u,v])=>{
        const [px,py]=point(x+u,edge-sign*(gap+(outgoing?3.6-v:v))).split(",");
        const dx=px-tip[0],dy=py-tip[1];
        return [dx*c+dy*sn,dy*c-dx*sn].join(",");
      });
    marker=`<g transform="translate(${tip}) rotate(${angle})"><title>${entry} ramp · ${outgoing?"Unload":"Load"}</title>`+
      poly(points,outgoing?"#ffb65c":"#54ebd4",1,"#04111c")+"</g>";
  }
  return `<svg viewBox="${minX-24} ${minY-18} ${maxX-minX+48} ${maxY-minY+36}" role="img" aria-label="Cargo layout, ${mode} view, ${entry} access">${base}${shapes}${numbers}${marker}</svg>`;
}

function manifest(s,p,actions) {
  const list=[];
  const origins = new Map(s.contracts.flatMap(c=>c.items.map(i=>[i.id,i.pickupLocation||c.pickupLocation])));
  const work=p.work;
  const unloading=work?.phase==="unload";
  for(const phase of work?[unloading?"loaded":"next"]:["next","later","loaded"]) {
    const groups=p.items.filter(i=>i[phase]).sort((a,b)=>phase==="loaded"?a.order-b.order:b.order-a.order);
    if(!groups.length)continue;
    const physical=phase==="next"&&work?.physical;
    if(physical)groups.sort((a,b)=>physical.lines.indexOf(a.id)-physical.lines.indexOf(b.id));
    if(actions?.header)list.push(actions.header);
    else if(work)list.push(`<p class="eyebrow">${unloading?"Unload here":"Load here · in order"} · ${esc(work.location)}</p>`);
    else list.push(`<p class="eyebrow">${{next:"Load in this order",later:"Reserve for later pickups",loaded:"On board · delivery order"}[phase]}</p>`);
    const sequence=physical?.sequence?.filter(b=>work.loads.has(b.id));
    if(physical?.ramp&&groups.length>1){
      const byId=new Map(groups.map(i=>[i.id,i]));
      list.push(`<details><summary>Crate order · ${sequence.length} estimated</summary>${sequence.map((box,index)=>{
        const i=byId.get(box.id);
        return `<small>${index+1}. ${esc(i.commodity)} · ${box.size} SCU → ${esc(i.name)} · ${coords(p.bays[box.bay],box)}</small>`;
      }).join("")}</details>`);
    }
    for(const i of groups){
      const zone=s.zones.find(z=>z.destination===i.name);
      const boxes=sequence?sequence.filter(box=>box.id===i.id):p.boxes.filter(box=>box.phase===phase&&box.id===i.id)
        .sort((a,b)=>a.z-b.z || (s.reverse?a.y-b.y:b.y-a.y));
      if(unloading)boxes.reverse();
      const tally=new Map();
      for(const b of boxes)tally.set(b.size,(tally.get(b.size)||0)+1);
      const summary=Array.from(tally,([size,n])=>n+" × "+size).join(" · ");
      const amount=work&&!unloading?work.loads.get(i.id):i[phase];
      const bays=[...new Set(boxes.map(box=>p.bays[box.bay].label))].join(" / ");
      const title=work?esc(i.commodity):esc(i.name);
      const subtitle=work&&!unloading?"Deliver to "+esc(i.name):"From "+esc(origins.get(i.id));
      list.push(`${actions?'<div class="task-line">':""}<details data-mark="${zone.sortOrder}" data-line="${esc(i.id)}" style="--cargo:${zone.color}"><summary>
        <b>${zone.sortOrder+1}</b><span>${title}<small>${subtitle}</small><small>${work?"Stack "+(zone.sortOrder+1):esc(i.commodity)} · Bay ${bays||"unplaced"}</small></span>
        <em>${work?amount+" SCU":amount+" SCU · Unload "+(Number.isFinite(i.order)?"at stop "+i.order:"pending")}</em></summary>
        <p>${summary?"Estimate · ":""}${summary || "No available space"} ${summary?"SCU":""}</p>
        ${boxes.map(box=>`<small>${coords(p.bays[box.bay],box)} · ${box.size} SCU · ${box.w}×${box.d}×${box.h}</small>`).join("")}</details>
        ${actions?actions.button(i,amount)+"</div>":""}`);
    }
  }
  if(actions?.done)list.push(actions.done);
  if(work&&!list.length)return "<p>No crates to place in this step.</p>";
  return list.join("") || "<p>Add a contract to generate destination stacks.</p>";
}

export function mapPanel(s,stops,location="",actions=null) {
  if(!s.ship)return "";
  const work=actions?.work??(location?visit(s,stops,location):null);
  const p=work?localPlan(s,stops,work):planHold(s,stops);
  const loaded=aboard(s),planned=work?work.loadScu:p.items.reduce((n,i)=>n+i.next+i.later,0),cap=capacity(s.ship);
  const notes=[
    fixedCrates(s) && planned && "Estimated per cargo line, largest crates first. Check the maximum size against the accepted contract.",
    p.missing && `${p.missing} SCU cannot be placed. Split the load before departure.`,
    p.hard && `${p.hard} SCU in the left tractor blind spot.`,
    (!work || work.phase==="unload") && p.blocked && "A later stack obstructs an earlier stop. Review the loading order.",
    (!work || work.phase==="load") && p.gap<p.preferred && `Separation reduced to ${p.gap} cells to fit this load.`,
    s.estimated && loaded && "Existing cargo positions are estimates. Check in-game.",
  ].filter(Boolean);
  return `<section class="card hold">
    <div class="card-header"><div><p class="eyebrow">Cargo grid · SC 5.0</p><h2>${s.ship}</h2></div>
    <strong>${loaded} / ${cap} SCU</strong></div>
    <div class="hold-meter"><i style="width:${loaded/cap*100}%"></i><i style="width:${planned/cap*100}%"></i><i style="width:${p.buffer/cap*100}%"></i></div>
    <div class="hold-totals"><span>${loaded} aboard</span>${work?`<span>${work.unloadScu?"−"+work.unloadScu+" unload":"+"+planned+" load"}</span><span>${loaded-work.unloadScu+planned} SCU after this step</span>`:`<span>${planned} planned</span><span>${p.buffer} separation</span><span>${Math.max(0,cap-loaded-planned-p.buffer)} free</span>`}</div>
    ${notes.map(m=>`<p class="hold-note">${m}</p>`).join("")}
    <div class="hold-columns"><div class="hold-canvas">
      <div class="map-tools"><button data-mode="3D">3D</button><button data-mode="Deck">Top</button>
      ${!work&&p.items.some(i=>i.later)?'<button data-now aria-pressed="false">Hide later pickups</button>':""}
      ${["Front","Rear","Side"].includes(p.entry)?'<button data-entry-view>From ramp</button>':""}
      <button data-turn aria-label="Rotate 3D view">↻</button>
      <select aria-label="Visible height" data-layer><option value="-1">All layers</option>${Array.from({length:Math.max(...p.bays.map(b=>b.h))},(_,i)=>`<option value="${i}">Layer ${i+1}</option>`).join("")}</select>
      ${s.ship.includes("Hercules")?`<button data-flip>Use ${s.reverse?"rear":"front"} ramp</button>`:""}</div>
      <div class="map-view"></div>
      <p class="map-key">${work?"Colour · "+(work.unloadScu?"unload":"load")+" here &nbsp; / &nbsp; Grey · leave aboard":"Bright · load now &nbsp; / &nbsp; Muted · later &nbsp; / &nbsp; Light rim · aboard"} &nbsp; / &nbsp; Amber floor · difficult reach</p>
      <small>${s.reverse?"Front":p.entry} access · ${p.gap} cell gap target · ${p.bays.length} grid${p.bays.length===1?"":"s"}</small>
    </div><div class="manifest">${manifest(s,p,actions)}${actions?.extras||""}</div></div>
    <small>${approximate.has(s.ship)?"Approximate bay geometry • ":""}Estimated crates · Check elevator • ${["Front","Rear","Side"].includes(p.entry)?(work?.phase==="unload"?"Orange arrow · unload out of the hold. ":"Teal arrow · load into the hold. "):""}X across, Y from top, Z up.</small>
  </section>`;
}
export const entryRotation = s => s.reverse ? 3 : 1;
let mode="3D", layer=-1, rotation=1, lastView;
export function bindMap(s,stops,location="",choice="") {
  const panel=document.querySelector(".hold");
  if(!panel)return;
  const key=JSON.stringify([s.id,s.ship,!!s.reverse]);
  if(key!==lastView){
    lastView=key;rotation=entryRotation(s);mode="3D";layer=-1;
  }
  const plan=location?localPlan(s,stops,panel.closest(".screen-load")?activeVisit(s,stops,location,choice):visit(s,stops,location)):planHold(s,stops);
  const view=panel.querySelector(".map-view");
  const select=panel.querySelector("[data-layer]");
  if(layer>=select.options.length-1)layer=-1;
  select.value=String(layer);
  const now=panel.querySelector("[data-now]");
  let currentOnly=false;
  if(now)now.onclick=()=>{
    currentOnly=!currentOnly;
    now.textContent=currentOnly?"Show later pickups":"Hide later pickups";
    now.setAttribute("aria-pressed",String(currentOnly));
    paint();
  };
  function paint() {
    view.innerHTML=draw(plan,s,mode,layer,mode==="3D"?rotation:0,currentOnly);
    panel.querySelectorAll("[data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(mode===b.dataset.mode)));
  }
  select.onchange=()=>{layer=Number(select.value);paint()};
  panel.querySelectorAll("[data-mode]").forEach(b=>b.onclick=()=>{mode=b.dataset.mode;paint()});
  panel.querySelector("[data-entry-view]")?.addEventListener("click",()=>{
    rotation=entryRotation(s);mode="3D";layer=-1;select.value="-1";paint();
  });
  panel.querySelector("[data-turn]").onclick=()=>{rotation=(rotation+1)%4;mode="3D";paint()};
  panel.querySelectorAll("[data-mark]").forEach(el=>{
    const row=el.closest(".task-line")||el;
    const light=on=>view.querySelectorAll("[data-stack]").forEach(g=>{
      const match=g.dataset.line ? g.dataset.line===el.dataset.line : g.dataset.stack===el.dataset.mark;
      g.classList.toggle("dim",on&&!match);
    });
    row.onpointermove=()=>light(true);
    row.onmouseleave=()=>light(false);
    el.ontoggle=()=>light(el.open);
  });
  paint();
}


export function gridPreview(s,stops) {
  if(!s.ship)return "";
  const steps=timeline(stops);
  if(!steps.length)return mapPanel(s,stops);
  return `<section class="grid-preview">
    <label>Preview cargo by stop<select data-preview>
      ${steps.map(({index,phase,location,amount},n)=>`<option value="${n}">${index+1} · ${esc(location)} · ${phase==="load"?"Load":"Unload"} ${amount} SCU</option>`).join("")}
      <option value="all">Overview · current pickup wave</option>
    </select></label>
    <div data-preview-map>${mapPanel(s,stops,steps[0].location)}</div>
  </section>`;
}
export function bindPreview(s,stops) {
  const selector=document.querySelector("[data-preview]");
  if(!selector)return bindMap(s,stops);
  const steps=timeline(stops);
  const view=document.querySelector("[data-preview-map]");
  bindMap(s,stops,steps[0].location);
  selector.onchange=()=>{
    const step=steps[selector.value];
    const frame=step?previewStep(s,stops,step):{s,stops};
    if(!frame){view.innerHTML='<p class="hold-note">A preceding pickup does not fit. Review the earlier step.</p>';return}
    view.innerHTML=mapPanel(frame.s,frame.stops,step?.location);
    bindMap(frame.s,frame.stops,step?.location);
  };
}

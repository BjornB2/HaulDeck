import {predicted} from "./samples.js?v=117";
import {draw,entryRotation,shipControls} from "./map.js?v=117";
import {effectiveBeam,maxCrate,cargo,aboard,planHold} from "./hold.js?v=117";
import {activeVisit,localPlan} from "./stop.js?v=117";
import {captureNow,captureState,openLink} from "./link.js?v=88";
import {assess} from "./assessment.js?v=117";

const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
let rotation=0,page=0,lastScreen="",mode="3D",refreshLive;
export function stopImpact(before,after,incomplete=false){
  if(incomplete)return "Extra stops unknown";
  const delta=after.length-before.length;
  const change=delta===0?"No extra stops":delta>0?"+"+delta+" extra stop"+(delta===1?"":"s"):
    -delta+" fewer stop"+(delta===-1?"":"s");
  return change+" · "+before.length+" → "+after.length;
}

export function containerEstimate(items){
  // The elevator packs each line separately, including its remainder.
  const sizes=new Map();
  for(const item of items){
    for(const [size,count] of Object.entries(predicted(item.quantityScu,item.boxLimit||32))){
      if(count)sizes.set(size,(sizes.get(size)||0)+count);
    }
  }
  const total=[...sizes.values()].reduce((sum,n)=>sum+n,0);
  const breakdown=[...sizes].sort(([a],[b])=>b-a).map(([size,n])=>n+" × "+size+" SCU").join(" · ");
  return {label:"Est. "+total+(total===1?" container":" containers"),breakdown};
}

export function stackBadge(zone){
  if(!zone)return "";
  const color=/^#[0-9a-f]{6}$/i.test(zone.color)?zone.color:"#a1b9bd";
  const number=Number(zone.sortOrder)+1;
  return `<i class="stack-badge" style="border-color:${color}" role="img" aria-label="Stack ${number}">${number}</i>`;
}
export function loadAmountLabel(item,amount){
  return amount===item.quantityScu?amount+" SCU":amount+" now / "+item.quantityScu+" SCU total";
}
export function currentStopIndex(stops,live,session){
  const here=live?live.location:session?.departure?null:session?.routeLocation;
  return here?stops.findIndex(stop=>stop.name===here):-1;
}

export function stopAction(stop,live,started,session){
  const visit=session?.log?.at(-1);
  const continuing=visit?.name===stop.name && (visit.loadedHere||session.contracts.some(c=>
    c.items.some(i=>(i.pickupLocation||c.pickupLocation)===stop.name&&i.loadedScu>i.unloadedScu)));
  if(continuing&&stop.loadScu&&!stop.unloadScu&&(!live||live===stop.name))return "Continue loading";
  if(live!==stop.name)return (live?"Arrived at ":"I'm at ")+stop.name;
  return stop.unloadScu?"Start unloading":started?"Start loading":"Start run";
}

function bayHint(session,plan,boxes){
  if(session.ship==="RSI Galaxy + Cargo Module"&&boxes.length)
    return [...new Set(boxes.map(b=>plan.bays[b.bay].label))].sort((a,b)=>(a==="Lift")-(b==="Lift")).join(" + ");
  if(session.ship!=="Drake Ironclad"||session.reverse||!boxes.length)return "";
  const index=boxes[0].bay;
  if(index>1||boxes.some(b=>b.bay!==index))return "";
  const bay=plan.bays[index];
  const start=Math.min(...boxes.map(b=>b.y)),end=Math.max(...boxes.map(b=>b.y+b.d));
  if(boxes.some(b=>b.sideAccess))return bay.label+" · Via aisle";
  if(end-start>bay.d*.65)return "";
  const center=(start+end)/2;
  return bay.label+" · "+(center<bay.d/3?"Ramp end":center>2*bay.d/3?"Far end":"Middle");
}

// A zone number stays with its destination, including between pickup waves.
export function stackList(session,plan,stops){
  return [...session.zones].sort((a,b)=>a.sortOrder-b.sortOrder).flatMap(zone=>{
    const lines=session.contracts.filter(c=>c.status!=="cancelled").flatMap(c=>c.items
      .filter(i=>i.dropoffLocation===zone.destination&&i.unloadedScu<i.quantityScu)
      .map(i=>({...i,origin:i.pickupLocation||c.pickupLocation})));
    if(!lines.length)return [];
    const boxes=plan.boxes.filter(b=>b.name===zone.destination);
    const shown=boxes.reduce((n,b)=>n+b.size,0);
    const total=lines.reduce((n,i)=>n+i.quantityScu-i.unloadedScu,0);
    const next=stops.find(stop=>stop.loads?.some(l=>lines.some(i=>i.id===l.id)));
    const state=shown?"Bay "+(bayHint(session,plan,boxes)||[...new Set(boxes.map(b=>plan.bays[b.bay].label))].join(", ")):
      next&&next!==stops[0]?"Later pickup · "+next.name:next&&plan.work?"Other load at "+next.name:"Check placement";
    return [{zone,lines,shown,total,state}];
  });
}
export function updateDeck(){refreshLive?.()}
export function deck(api){
  const {app,state,session:s,routeFor,screen,location,telemetry}=api;
  refreshLive=null;
  const bindings=app.querySelector(".app-shell");
  const click=selector=>bindings.querySelector(selector)?.click();
  const go=name=>api.navigate(name,s?.id);
  const root=document.createElement("div");
  root.id="deck";app.append(root);
  document.body.classList.add("deck-open");
  const q=sel=>root.querySelector(sel);
  const key=[s?.id,screen.name,screen.pickupChoice,location].join("/");
  if(key!==lastScreen){rotation=0;page=0;lastScreen=key}
  const actions=[];
  const btn=(title,fn,cls="",attrs="")=>`<button type="button" class="${cls}" data-do="${actions.push(fn)-1}" ${attrs}>${title}</button>`;
  root.onclick=e=>{
    const button=e.target.closest("[data-do]");
    if(button)return actions[button.dataset.do]?.(button);
    const stack=e.target.closest(".visual [data-stack]");
    if(stack&&plan)showStack(model.zones.find(z=>z.sortOrder===Number(stack.dataset.stack)));
  };
  function showStack(zone){
      if(!zone)return;
      const boxes=plan.boxes.filter(b=>b.name===zone.destination);
      const items=cargo(model);
      const total=boxes.reduce((n,b)=>n+b.size,0);
      const rows=[...new Set(boxes.map(b=>b.id))].map(id=>{
        const item=items.find(i=>i.id===id);
        const counts=new Map();
        let sum=0;
        for(const box of boxes)if(box.id===id){
          counts.set(box.size,(counts.get(box.size)||0)+1);
          sum+=box.size;
        }
        const sizes=[...counts].sort(([a],[b])=>b-a).map(([size,n])=>n+"×"+size).join(" + ");
        return esc((item?.commodity||"Cargo")+" · "+sum+" SCU · max "+(item?.boxLimit||32)+" SCU")+"<small>"+sizes+" SCU</small>";
      });
      pages("Stack "+(zone.sortOrder+1)+" · "+zone.destination+" · "+total+" SCU · Estimate",rows);
  }
  function details(){
    if(!plan)return contracts();
    const rows=stackList(model,plan,stops).map(({zone,lines,shown,total,state})=>{
      const number=zone.sortOrder+1;
      const inspect=()=>pages("Stack "+number+" · "+zone.destination,[
        ...(shown?[btn("Crates · "+shown+" SCU",()=>showStack(zone))]:[]),
        ...lines.map(i=>esc(i.commodity+" · "+(i.quantityScu-i.unloadedScu)+" SCU")+"<small>"+esc(i.origin+" → "+i.dropoffLocation)+"</small>")
      ]);
      const obscured=shown&&!q('.visual [data-stack="'+zone.sortOrder+'"] circle');
      return btn(stackBadge(zone)+esc(zone.destination),inspect,"stack-link")+"<small>"+
        esc(state+" · "+shown+"/"+total+" SCU on grid"+(obscured?" · Label hidden in this view":""))+"</small>";
    });
    pages("Details · All stacks",rows.length?rows:["No active cargo"]);
  }
  function popup(title,body){
    const win=q("dialog");
    win.innerHTML=`<div class="between"><strong>${esc(title)}</strong>${btn("Close ×",()=>win.close())}</div><div>${body}</div>`;
    if(!win.open)win.showModal();
    return win;
  }
  function pages(title,rows,index=0){
    const size=innerHeight<550?2:4;
    popup(title,rows.slice(index,index+size).map(t=>`<div class="lineinfo">${t}</div>`).join("")+
      `<div class="between">${index?btn("‹ Prev",()=>pages(title,rows,index-size)):""}<small>${index+1}–${Math.min(index+size,rows.length)} / ${rows.length}</small>${index+size<rows.length?btn("Next ›",()=>pages(title,rows,index+size)):""}</div>`);
  }
  function settings(){
    const win=popup("Run settings",'<div class="opts">'+shipControls(s)+'</div>');
    win.querySelectorAll("[data-setting]").forEach(el=>el.onchange=()=>api.setting(el.dataset.setting,el.value));
  }
  function route(){
    const list=stops.map((r,i)=>`<div class="between"><span>${i+1} · ${esc(r.name)}<small>+${r.loadScu} / −${r.unloadScu} SCU</small></span>${btn("Open stop",()=>openStop(r))}</div>`);
    pages("Planned stops",list.length?list:["No stops planned"]);
  }
  const stops=s?routeFor(s):[],first=stops[0],scan=screen.name==="contract",loading=screen.name==="load";
  const work=loading?activeVisit(s,stops,location,screen.pickupChoice):null;
  const sessions=state.data.sessions.filter(r=>state.showArchived||r.status==="active");
  function manual(){
    const form=bindings.querySelector("#contract-form");
    const fields=[["pickupLocation","Default pickup"],["contractName","Contract"],["rewardAuec","Reward"],["rank","Rank"],["issuer","Issuer"],["notes","Notes"]];
    const lines=[...form.querySelectorAll(".cargo-line-editor")];
    const edits=new Map();
    const recorded=s.contracts.find(c=>c.id===screen.contractId)?.items||[];
    const locked=i=>recorded.some(r=>r.id===lines[i].querySelector('[name="itemId"]').value&&r.loadedScu>0);
    function changeLines(index){
      for(const [el,input] of edits)el.value=input.value;
      const draft=api.draft();
      if(index<0)draft.items.push({commodity:"",quantityScu:1,boxLimit:draft.items.at(-1)?.boxLimit||32,dropoffLocation:draft.items.at(-1)?.dropoffLocation||""});
      else draft.items.splice(index,1);
      screen.preset=draft;
      screen.editLine=index<0?draft.items.length-1:Math.min(index,draft.items.length-1);
      api.paint();
    }
    function show(i){
      const src=i<0?form:lines[i];
      const review=()=>{
        for(const [el,input] of edits)el.value=input.value;
        const draft=api.draft(),errors=api.validate(draft);
        if(recorded.some(r=>r.loadedScu>0&&!(draft.items.find(i=>i.id===r.id)?.quantityScu>=r.loadedScu)))errors.push("Keep all loaded cargo in this contract.");
        if(errors.length){win.querySelector("output").textContent=errors[0];return}
        screen.preset=draft;api.paint();
      };
      const win=popup(i<0?"Contract":"Cargo "+(i+1)+" / "+lines.length,
        '<div class="opts editor"></div><output></output><div class="between">'+
        btn("+ Line",()=>changeLines(-1))+
        (i>=0&&lines.length>1&&!locked(i)?btn("Remove",()=>changeLines(i)):"")+
        (i>=0?btn("‹ Back",()=>show(i-1)):"")+
        (i+1<lines.length?btn("Next ›",()=>show(i+1)):"")+btn("Review",review,"hot")+"</div>");
      for(const [name,title] of i<0?fields:[["itemPickup","Pickup override"],["itemDropoffLocation","Destination"],["itemCommodity","Cargo"],["itemQuantityScu","SCU"],["boxLimit","Max crate"],["itemAssignedZoneId","Zone"]]){
        const el=src.querySelector('[name="'+name+'"]');
        if(!el||el.type==="hidden"||name==="itemAssignedZoneId"&&s.ship)continue;
        const input=edits.get(el)||el.cloneNode(true);
        if(!edits.has(el))input.value=el.value;
        edits.set(el,input);
        const label=document.createElement("label");
        label.append(title,input);
        const add=el.closest(".catalog-field")?.querySelector(".catalog-add");
        if(add){
          const button=document.createElement("button");
          button.type="button";button.textContent="+ Add "+input.dataset.catalog;
          button.onclick=e=>{
            e.preventDefault();
            el.addEventListener("change",()=>{input.value=el.value},{once:true});
            add.click();
          };
          label.append(button);
        }
        win.querySelector(".editor").append(label);
      }
    }
    show(screen.editLine??-1);delete screen.editLine;
  }
  const link=()=>{q("dialog")?.close();openLink()};
  function tools(){
    const win=popup("Flight tools",'<div class="opts">'+[
      ...(!s&&(state.showArchived||state.data.sessions.some(r=>r.status!=="active"))?[btn(state.showArchived?"Hide archived runs":"Show archived runs",()=>{win.close();state.showArchived=!state.showArchived;page=0;api.paint()})]:[]),
      btn("Refresh app",api.refreshAppCache),...(bindings.querySelector("[data-depart]")?[btn(s.departure?"Cancel timer":"Start flight timer",()=>click("[data-depart]"))]:[]),btn("Link",link),
      btn("Backup & import",()=>{win.close();app.querySelector("#hd-menu").showModal()}),
      ...(s?[btn("Ship settings",settings),btn("Contracts",contracts),btn("Change start",start)]:[]),
      ...(s&&!scan&&!loading?[btn("Crew",()=>{win.close();click("[data-crew]")}),btn("Optimize",b=>api.optimize(s,b))]:[]),
      ...(s&&!scan&&!loading?[btn("Manage run",manage),btn("Copy debug export",()=>click('[data-action="copy-debug-export"]'))]:[]),
      ...(api.research?[btn("Samples",()=>{win.close();api.research()})]:[])
    ].join("")+'</div>');
  }
  function manage(){
    const win=popup("Manage run",'<div class="opts"><label>Run name<input value="'+esc(s.name)+'"></label>'+
      btn("Rename",()=>api.renameSession(s.id,win.querySelector("input").value))+
      btn(s.status==="active"?"Archive run":"Restore run",()=>api.toggleArchive(s.id))+
      btn("Delete run",()=>api.deleteSession(s.id))+
      btn("Stop history",()=>pages("Stop history",s.log?.length?s.log.map(v=>esc(v.name+" · "+v.aboard+" SCU · "+new Date(v.time).toLocaleString())):["No stops yet"]))+
      (!s.ship?btn("Zones",()=>pages("Zones",s.zones.map(z=>btn(esc(z.name),()=>{
        const edit=popup("Rename zone",'<input value="'+esc(z.name)+'">'+btn("Save",()=>api.renameZone(z.id,edit.querySelector("input").value)));
      }))))+btn("Auto assign",()=>click('[data-action="auto-assign"]'))+
      btn("Capacity",()=>{const edit=popup("Capacity · SCU",'<input type="number" min="0" value="'+s.shipCapacityScu+'">'+btn("Save",()=>api.updateShipCapacity(s.id,edit.querySelector("input").value))) }):"")+"</div>");
  }
  function start(){
    const win=popup("Start location",'<select><option value="">Automatic</option>'+state.catalogs.locationOptions.map(n=>`<option ${n===s.startLocation?"selected":""}>${esc(n)}</option>`).join("")+'</select>');
    win.querySelector("select").onchange=e=>api.start(s.id,e.target.value);
  }
  function contracts(){
    pages("Contracts",s.contracts.length?s.contracts.map((c,i)=>`<div class="between"><span>${esc(c.contractName||"Contract "+(i+1))}<small>${c.quantityScu} SCU · ${esc(c.status)}</small><small>From ${esc([...new Set(c.items.map(i=>i.pickupLocation||c.pickupLocation))].join(", "))}</small></span>${["delivered","cancelled"].includes(c.status)||scan?"":btn("Rescan amounts",()=>api.startRescan(c.id),"mint")}${btn("Manage",()=>popup(c.contractName||"Contract",btn("Edit",()=>api.navigate("contract",s.id,c.id))+btn("Duplicate",()=>api.duplicateContract(s.id,c.id))+btn("Delete",()=>api.deleteContract(s.id,c.id))))}</div>`):["No contracts yet"]);
  }
  function row(title,sub,amount,fn,zone,style="entry",attrs=""){
    return btn(`${stackBadge(zone)}<span>${esc(title)}<small>${esc(sub)}</small></span><em>${esc(amount)} ›</em>`,fn,style,attrs);
  }
  function list(rows,limit=3){
    const count=Math.max(1,Math.ceil(rows.length/limit));page=Math.min(page,count-1);
    const step=n=>{page=(page+n+count)%count;api.paint()};
    return rows.slice(page*limit,(page+1)*limit).join("")+(count>1?`<div class="between">${btn("‹",()=>step(-1))}<b>${page+1} / ${count}</b>${btn("›",()=>step(1))}</div>`:"");
  }
  const top=s?esc(s.ship||"Manual zones"):"Cargo operations";
  let model=s,plan=s?.ship?(work?localPlan(s,stops,work):planHold(s,stops)):null;
  let title="Flight plan",body="",foot="",legend="",left="Cargo grid",status="Overview";
  const home=()=>api.navigate("home");
  const locationList=[...new Set(stops.map(r=>r.name))];
  const places=()=>pages("Already on this route",locationList.length?locationList.map((n,i)=>esc((i+1)+" · "+n)):["No stops yet"]);
  const scanner=()=>go("contract");
  let directory="",review=false;
  const shared=new Set();
  const capture=()=>btn(captureLabel({}),captureNow,"hot","data-shoot");
  const timer=()=>btn("Link",link,"","data-delay-label");
  const started=!!s?.log?.length||!!s&&cargo(s).some(i=>i.loadedScu>0||i.unloadedScu>0);
  function openStop(stop){
    const live=telemetry()?.location;
    if(live&&live!==stop.name){
      popup("Confirm stop",esc("Link reports "+live+". Open "+stop.name+" instead?")+" "+btn("Open stop",()=>api.arrive(stop.name)));
    }else api.arrive(stop.name);
  }
  const narrow=innerHeight<530||innerWidth<600;
  if(!s){
    left="HaulDeck";title=state.showArchived?"Active & archived runs":"Active runs";status="Ready";
    body=list(sessions.map(r=>'<div class="run-row">'+row((r.status==="active"?"":"Archived · ")+r.name,r.ship||"Manual zones",r.contracts.length+" contracts",()=>api.navigate("dashboard",r.id))+btn("Delete",()=>api.deleteSession(r.id),"delete-run",'aria-label="Delete '+esc(r.name)+'"')+'</div>'),narrow?2:4)||"<h2>Start your first run</h2>";
    legend=btn("Explore Ironclad",()=>click("[data-demo]"));
    foot=btn("Earnings",()=>popup("Earnings",api.earnings(state.data.sessions)||"No deliveries yet"))+btn("Tools",tools)+btn("New run +",()=>click('[data-action="new-session"]'),"hot");
  }else if(scan){
    status="Scanner";title="Contract scanner";left="Grid preview";
    const draft=api.draft(),valid=!api.validate(draft).length;
    const panel=bindings.querySelector(".capture");
    const last=screen.lastContractId&&s.contracts.find(c=>c.id===screen.lastContractId);
    const rescanLast=()=>btn("Rescan amounts",()=>{
      if(captureState.pending||captureState.message?.includes("cancel"))return;
      api.startRescan(last.id,true);
      captureNow();
    },"mint","data-rescan-last");
    const inspect=()=>{
      const win=popup("Contract scanner",(last?rescanLast():"")+'<div class="scanbox"></div>');
      win.querySelector(".scanbox").append(panel);
      win.onclose=()=>{if(root.isConnected){bindings.querySelector("main").append(panel);win.onclose=null}};
    };
    left="Already on route · "+locationList.length;
    legend=btn("All locations",places)+btn("Grid",button=>{
      const full=q(".scan-layout").classList.toggle("grid-only");
      button.textContent=full?"Locations":"Grid";
    })+timer();
    const skip=()=>{api.clear();scanner()};
    const rescan=screen.rescan;
    const target=rescan&&s.contracts.find(c=>c.id===screen.contractId);
    if(rescan)title="Rescan amounts · Accepted";
    const cancel=()=>api.finishRescan(false);
    if(rescan?.result){
      const {items,total,error}=rescan.result;
      const again=()=>api.startRescan(screen.contractId);
      const old=i=>target.items.find(o=>o.id===i.id);
      const limitChange=i=>(old(i)?.boxLimit||32)!==(i.boxLimit||32);
      const difference=i=>[
        old(i)?.quantityScu!==i.quantityScu||!limitChange(i)?(old(i)?.quantityScu??"New")+" → "+i.quantityScu+" SCU":"",
        limitChange(i)?"Max "+(old(i)?.boxLimit||32)+" → "+i.boxLimit+" SCU":""
      ].filter(Boolean).join(" · ");
      const limitsChanged=items?.some(limitChange);
      const changed=limitsChanged||items?.some(i=>old(i)?.quantityScu!==i.quantityScu);
      body='<div><small>Check contract · '+esc(target.contractName)+'</small><strong>'+
        esc(error||(changed?target.quantityScu+" → "+total+" SCU":"Amounts match · "+total+" SCU"))+'</strong></div>';
      if(items)body+=list(items.map(i=>row(i.commodity,i.dropoffLocation,difference(i),()=>popup(i.commodity,
        esc((i.pickupLocation||target.pickupLocation)+" → "+i.dropoffLocation+" · "+difference(i))))),narrow?1:3);
      if(rescan.warning)body+='<small class="amber">'+esc(rescan.warning)+'</small>';
      body+=btn("View scan",inspect);
      foot=(changed||error?btn(rescan.afterOffer?"Keep original":"Cancel",cancel):"")+btn("Scan again",again)+(changed?btn(limitsChanged?"Update cargo":"Update amounts",()=>api.finishRescan(true),"hot"):
        error?"":btn(rescan.afterOffer?"Next offer":rescan.back.name==="load"?"Back to load":"Back to route",cancel,"hot"));
    }else if(valid&&!rescan){
      const {candidate,contract}=api.candidate(s,draft);
      model=candidate;
      const after=routeFor(model),check=assess(model,after,new Set(contract.items.map(i=>i.id)));
      plan=check.grid|| (model.ship?planHold(model,after):null);
      review=true;
      const hits=new Set(contract.items.flatMap(i=>[i.pickupLocation||contract.pickupLocation,i.dropoffLocation]).filter(n=>locationList.includes(n)));
      for(const name of hits)shared.add(name);
      const warn=check.missing||check.hard||check.incomplete||check.blocked||check.split||!s.ship;
      title=screen.scanSnapshot?"Scan · Check values":"Contract preview";
      status="Review";
      const estimate=containerEstimate(contract.items);
      const limits=new Set(contract.items.map(i=>Number(i.boxLimit)||32));
      const limitLabel=limits.size===1?"Max "+[...limits][0]+" SCU":"Mixed limits";
      const chooseLimit=()=>popup("Largest container · All cargo lines",
        '<div class="opts">'+[1,2,4,8,16,24,32].map(boxLimit=>btn(boxLimit+" SCU",()=>{
          screen.preset={...draft,items:draft.items.map(item=>({...item,boxLimit}))};
          screen.limitUnknown=false;
          api.paint();
        })).join("")+"</div>");
      const impact=stopImpact(stops,after,check.incomplete);
      const pickups=after.flatMap((v,i)=>v.loads.some(l=>contract.items.some(item=>item.id===l.id))?[i+1]:[]);
      const verdict=check.failedAt?"Stop "+(check.failedIndex+1)+" · "+check.status:
        check.incomplete||!s.ship?check.status:"Whole run fits (est.)"+(check.split?" · Repeat pickup":"");
      const info=()=>pages("Fit & route",[
        esc(verdict+(check.failedAt?" at "+check.failedAt:"")),
        "Pickup stops · "+(pickups.join(", ")||"Unscheduled"),
        impact,
        estimate.label+" · "+estimate.breakdown,
        esc(check.status+" "+check.failedAt)+(check.close?" · Reduced spacing":""),
        esc("Shared locations · "+([...hits].join(", ")||"None")),
        esc("New locations · "+([...new Set(after.map(v=>v.name))].filter(n=>!locationList.includes(n)).join(", ")||"None")),
        "Peak "+Math.max(0,...after.map(v=>v.onboardAfterScu))+" SCU · Estimated sizes. Confirm the accepted quantities."
      ]);
      body=`<div><div class="between"><small>${contract.quantityScu} SCU · ${estimate.label} · ${esc(contract.rewardAuec||"—")} aUEC</small>${btn(screen.limitUnknown?"Verify · "+limitLabel:limitLabel,chooseLimit,screen.limitUnknown?"amber":"")}</div><strong>${esc(contract.contractName||contract.pickupLocation)}</strong></div>`+
        list(contract.items.map(i=>{
          const line=containerEstimate([i]);
          const route=(i.pickupLocation||contract.pickupLocation)+" → "+i.dropoffLocation;
          return row(i.commodity,route,i.quantityScu+" SCU",()=>popup(i.commodity,
            esc(route+" · "+i.quantityScu+" SCU · max "+i.boxLimit+" SCU")+"<p>"+line.label+" · "+line.breakdown+"</p>"+btn("Edit",manual)));
        }),narrow?1:2)+
        btn(esc(verdict)+"<br>"+impact,info,warn?"amber":"mint")+
        (screen.scanSnapshot&&panel.querySelector("img")?btn('<img class="thumb" src="'+esc(panel.querySelector("img").src)+'"> '+(screen.warning?esc(screen.warning):"View scan"),inspect,screen.warning?"amber":""):"");
      const save=()=>api.save(s.id,screen.contractId);
      foot=btn("Skip",skip)+btn("Edit",manual)+btn("Route",places)+btn(screen.contractId?"Save changes":"Add to plan",()=>screen.limitUnknown?chooseLimit():warn||screen.warning?popup("Review before saving",esc(verdict+(check.failedAt?" at "+check.failedAt:check.hard?" · "+check.status:"")+" · "+(screen.warning||"Check route and reach in-game."))+'<br>'+btn('Edit values',manual)+btn("Save anyway",save,"hot")):save(),"hot");
    }else{
      body='<div><small>New offer</small><strong>Open a contract in Star Citizen</strong></div>'+
        '<small data-read>Capture the offer, paste a screenshot or choose an image.</small>'+btn("Choose image / Review",inspect);
      foot=btn("Back to route",()=>go("dashboard"))+btn("Add manually",manual,"","data-manual")+capture();
      if(last){
        body='<div><small>Added to plan · '+last.quantityScu+' SCU</small><strong>'+esc(last.contractName)+'</strong></div>'+
          '<small class="amber">Star Citizen can change SCU after acceptance. Open this contract in Accepted to check it.</small>'+
          rescanLast()+'<small data-read>Use Capture now for the next offer.</small>'+btn("Choose image / Review",inspect);
      }
      if(rescan){
        body='<div><small>Open Accepted in Star Citizen</small><strong>'+esc(target.contractName)+'</strong><small>'+
          esc(target.quantityScu+" SCU · "+(target.rewardAuec||"—")+" aUEC · "+target.pickupLocation)+'</small></div>'+
          '<small data-read>Open this contract, then capture or paste a screenshot.</small>'+btn("Choose image / Review",inspect);
        if(rescan.afterOffer){
          body='<small class="mint">Added to plan · Rescan amounts</small>'+body+
            '<small class="amber">Star Citizen can change SCU after acceptance. Open this contract in Accepted, then select Capture now.</small>';
          foot=btn("Back to route",()=>{api.clear();go("dashboard")})+btn("Skip check",cancel)+
            capture();
        }else foot=btn("Cancel",cancel)+capture();
      }
      const sync=()=>{
        if(!root.isConnected)return observer.disconnect();
        const msg=panel.querySelector("p[role=status]").textContent;
        if(msg)q("[data-read]").textContent=msg;
        if(panel.querySelector(".suggestions").childElementCount&&!q("dialog").open)inspect();
      };
      const observer=new MutationObserver(sync);observer.observe(panel,{subtree:true,childList:true});
      queueMicrotask(sync);
    }
    directory=locationList.map((name,i)=>{
      const visits=stops.filter(v=>v.name===name);
      const totals=visits.reduce((a,v)=>[a[0]+v.loadScu,a[1]+v.unloadScu],[0,0]);
      const match=shared.has(name);
      return btn("<b>"+(match?"✓":i+1)+"</b><span>"+esc(name)+"</span>"+(visits.length>1?visits.length+"×":""),
        ()=>popup(name,"Load "+totals[0]+" SCU · Unload "+totals[1]+" SCU"+(match?" · Shared with this offer":"")),
        "place"+(match?" mint":""));
    }).join("")||"<small>No stops planned yet</small>";
  }else if(loading){
    title=(work.phase==="unload"?"Unload":work.phase==="load"?"Load":"Stop")+" · "+esc(location);status=work.phase;
    const back=btn("Route",()=>go("dashboard"));
    const undo=state.undo?btn("Undo",()=>click('[data-action="undo-progress"]')):"";
    const zoneFor=i=>s.zones.find(z=>z.destination===i.dropoffLocation);
    const rows=cargo(s).filter(i=>work.phase==="unload"?work.unloadIds.has(i.id):work.loads.has(i.id));
    if(work.phase==="load"){
      const names=work.queue.map((c,i)=>{
        const ids=new Set(c.items.filter(item=>(item.pickupLocation||c.pickupLocation)===location).map(item=>item.id));
        const loads=work.physical?.sequence||first.loads;
        const here=loads.reduce((n,r)=>n+(ids.has(r.id)?r.size??r.amount:0),0);
        return (i?"":"★ ")+(c.contractName||"Contract "+(s.contracts.indexOf(c)+1))+" · "+here+" SCU here"+(here<c.quantityScu?" / "+c.quantityScu+" total":"");
      });
      const pick=id=>{
        if(id==="*")screen.previousPickup=work.contract.id;
        state.screen.pickupChoice=id;
        api.paint();
      };
      const risks=work.physical?.risks.get(work.contract);
      const switcher=()=>pages("Choose a contract · "+location,work.queue.map((c,i)=>btn(esc(names[i]),()=>pick(c.id))));
      const controls=work.remaining<2?"":'<div class="load-options"><div class="between">'+
        (work.combined?btn("Back to per contract",()=>pick(screen.previousPickup||"")):
          btn("Choose contract ("+work.remaining+")",switcher)+(work.conflicts.length?"":btn("Load all "+work.remaining+" together",()=>pick("*"),"mint")))+
        '</div><small class="'+(work.conflicts.length?"amber":"mint")+'">'+esc(work.conflicts.length?
          "Load separately · Multiple contracts contain "+work.conflicts.join(", "):
          "No shared goods · Check elevator space for "+work.stopScu+" SCU")+'</small></div>';
      const estimated=work.queue.some(c=>c.notes==="Estimated pickup amounts"&&c.items.some(i=>work.loads.has(i.id)));
      const seq=work.physical?.sequence.filter(b=>work.loads.has(b.id))||[];
      const liftHint=work.liftConflict?"Lift blocked · Check load order":plan?.bays.some(b=>b.centerLift)?
        (seq.length&&seq.every(b=>plan.bays[b.bay].centerLift)?"Load onto lift":"Other grids first · Lift last"):"Match stack numbers";
      const order=()=>pages("Crates · Bottom up",seq.length?seq.map((b,i)=>stackBadge(s.zones.find(z=>z.destination===b.name))+esc((i+1)+". "+plan.bays[b.bay].label+" · X"+(b.x+1)+" Y"+(b.y+1)+" Z"+(b.z+1)+" · "+b.size+" SCU · "+rows.find(r=>r.id===b.id).commodity)):["Manual zones"]);
      rows.sort((a,b)=>seq.findIndex(x=>x.id===a.id)-seq.findIndex(x=>x.id===b.id));
      body='<div><small>Load '+rows.length+(rows.length===1?' line':' lines')+' · '+work.loadScu+' SCU · '+liftHint+'</small><strong>'+esc(work.combined?"All contracts":names[work.queue.indexOf(work.contract)])+'</strong></div>'+
        (estimated?'<small class="amber">Estimated pickup amounts · Check freight elevator before loading</small>':'')+controls+
        list(rows.map(i=>row(i.commodity,((plan&&bayHint(s,plan,plan.boxes.filter(b=>b.id===i.id)))||"")+" → "+i.dropoffLocation,loadAmountLabel(i,work.loads.get(i.id)),order,zoneFor(i))),narrow?1:innerHeight>=700?4:2)+
        (risks?'<small class="amber">May block deeper cargo · Switch to recommended</small>':"");
      const done=()=>click('[data-action="load-contract"]');
      foot=back+undo+(!work.combined?btn("Rescan amounts",()=>api.startRescan(work.contract.id)):"")+btn("Load order",order)+btn("Load done · "+work.loadScu+" SCU",()=>work.liftConflict?popup("Lift access","Load other grids before the lift. Clear the lift before unloading other grids. "+btn("Recommended order",()=>pick(""))):risks?popup("Access warning",esc([...risks].join(", "))+" may be blocked. "+btn("Recommended",()=>pick(""))+btn("Proceed",done)):done(),"hot");
    }else if(work.phase==="unload"){
      const lift=plan?.bays.some(b=>b.centerLift);
      const onLift=i=>lift&&plan.boxes.some(b=>b.id===i.id&&plan.bays[b.bay].centerLift);
      if(lift)rows.sort((a,b)=>onLift(b)-onLift(a));
      body=list(rows.map(i=>row(i.commodity,onLift(i)?"Clear lift first · "+location:"Unload · "+location,(i.loadedScu-i.unloadedScu)+" SCU",()=>popup("Confirm unload",esc(i.commodity+" · "+(i.loadedScu-i.unloadedScu)+" SCU ")+btn("Unloaded",()=>api.unload(i),"hot")),zoneFor(i))),narrow?2:4);
      const freight=bindings.querySelector("#freight");
      const zones=[...new Set(rows.map(i=>(i.assignedZoneIds||[]).join("|")))];
      const chooseStack=()=>pages("Unload stack",zones.map(key=>{
        const amount=rows.filter(i=>(i.assignedZoneIds||[]).join("|")===key).reduce((n,i)=>n+i.loadedScu-i.unloadedScu,0);
        const label=s.zones.find(z=>z.id===key)?.name||key||"Unassigned";
        return btn(esc(amount+" SCU · "+label),()=>api.maxUnloadZone(key));
      }));
      foot=back+undo+btn("Freight details",details)+(freight?btn("Elevator",()=>{
        const win=popup("Accepted amounts","");
        win.lastElementChild.append(freight);
        win.onclose=()=>bindings.querySelector("main").append(freight);
      }):"")+(zones.length>1?btn("Unload stack",chooseStack):"")+
        btn("Unload done · "+work.unloadScu+" SCU",button=>{
          button.disabled=true;
          api.maxUnloadZone(null);
        },"hot");
    }else{
      body=work.phase==="blocked"?"<h2>No accessible space</h2>":"<h2>Stop complete</h2>";
      foot=back+undo+btn("Continue",()=>go("dashboard"),"hot");
    }
  }else{
    title="Route · "+stops.length+" stops";
    const report=s.ship&&stops.length?assess(s,stops,new Set(),true):null;
    const routeLimit=innerWidth<=innerHeight?(innerHeight<680?4:6):innerHeight<530?5:8;
    const stopOptions=(v,i)=>popup(v.name,btn(esc(stopAction(v,telemetry()?.location,started,s)),()=>openStop(v))+
      btn("Pin stop",()=>api.setting("pinnedStop",s.pinnedStop===v.name?"":v.name)));
    const routeRows=stops.map((v,i)=>row((i+1)+" · "+v.name,"Load "+v.loadScu+" / Unload "+v.unloadScu+" SCU",
      Math.ceil(v.estimate/60)+" min",()=>report?preview(i):stopOptions(v,i),null,"entry route-stop",'data-stop-index="'+i+'"'));
    let selected=-1;
    function preview(index){
      selected=index;
      const stop=stops[index],frame=report.frames[index];
      const problem=report.failedIndex>=0&&index>=report.failedIndex;
      plan=frame;
      const info=problem?"Stop "+(report.failedIndex+1)+" · "+report.status:
        frame.boxes.reduce((sum,b)=>sum+b.size,0)+" / "+s.shipCapacityScu+" SCU";
      q(".pane .bar").innerHTML='<span class="stop-name">'+esc("After "+(index+1)+" · "+stop.name)+'</span><span class="amber">'+esc(info)+'</span>';
      q(".visual").innerHTML=frame?visual():"<div class='welcome'>Resolve the earlier loading issue first.</div>";
      if(!q("[data-prev]"))q(".legend").innerHTML=nav;
      q("[data-prev]").disabled=index===0;
      q("[data-next-stop]").disabled=index===stops.length-1;
      q("[data-preview-options]").textContent="Stop "+(index+1)+" / "+stops.length+" · Options";
      page=Math.floor(index/routeLimit);
      q(".readout").innerHTML=list(routeRows,routeLimit)+actionsBar;
      root.querySelectorAll(".route-stop")[index%routeLimit].setAttribute("aria-current","step");
      markLocation(telemetry());
      q("[data-status]").textContent=problem?"Preview · Issue":"Preview";
    }
    const nav=btn("‹ Prev",()=>preview(selected-1),"","data-prev")+
      btn("Stop options",()=>stopOptions(stops[selected],selected),"","data-preview-options")+
      btn("↻",()=>{rotation++;preview(selected)})+btn("Exit",()=>api.paint())+btn("Next ›",()=>preview(selected+1),"","data-next-stop");
    body=list(routeRows,routeLimit)||
      "<h2>"+(s.contracts.some(c=>c.status!=="delivered")?"Check capacity & route":"Ready for a contract")+"</h2>";
    const verdict=report?.failedAt?"Issue at stop "+(report.failedIndex+1):report?.incomplete?"Incomplete route":"Run fits (est.)";
    const actionsBar='<div class="between run-actions">'+btn("Contracts · "+s.contracts.length,contracts)+
      (report?btn(verdict+" · Preview ›",()=>preview(Math.max(0,report.failedIndex)),report.incomplete?"amber":"mint"):"")+"</div>";
    body+=actionsBar;
    foot=btn("Ship",settings)+btn("Add manually",()=>{scanner();app.querySelector("#deck [data-manual]")?.click()})+btn("Contract scanner",scanner,"hot")+(first?btn("Open stop",()=>openStop(first),"hot","data-arrive"):"");
  }
  const visual=()=>plan?draw(plan,model,mode,-1,(entryRotation(model)+rotation)%4):`<div class="welcome"><h2>${s?"Manual zones":"HAULDECK"}</h2>${s?btn("Choose ship",settings):"<small>Star Citizen · Freight operations</small>"}</div>`;
  const scanLayout=()=>'<div class="scan-layout '+(review?"review":"")+'"><div class="directory">'+directory+'</div><div class="scan-grid">'+visual()+'</div></div>';
  const repaint=()=>q(".visual").innerHTML=visual();
  if(!legend)legend=(plan?btn("Rotate ↻",()=>{rotation++;repaint()})+btn("3D / Deck",()=>{mode=mode==="3D"?"Deck":"3D";repaint()}):"")+btn("Details",details);
  const tag=plan?.missing?plan.missing+" SCU unplaced":plan?.blocked?(plan.bays.some(b=>b.centerLift)?"Check lift access":"Access warning"):plan?.hard?plan.hard+" SCU limited reach":s?.ship?effectiveBeam(s)+" · Grid max "+maxCrate(s.ship)+" SCU":"";
  root.innerHTML=`<header>${btn("/// HaulDeck",home,"logo")}<b class="wide">${top} // Freight operations</b>${btn("Link",link,"mint","data-live")}${btn("Tools",tools)}</header>
  <div class="strip"><div><small>Location</small><strong data-loc>${esc(location||s?.startLocation||"—")}</strong></div><div><small>Operation</small><strong class="amber" data-status>${esc(status)}</strong></div><div><small>On board · SCU</small><strong>${s?aboard(s)+" / "+(s.shipCapacityScu||"—"):"—"}</strong></div><div class="wide"><small>${esc(first?.statusLabel||"Next stop")}</small><strong data-next>${esc(first?.name||"—")}</strong></div></div>
  <div class="panels"><div class="pane"><div class="bar">01 / ${left}<span class="amber">${esc(tag||"")}</span></div><div class="visual">${scan?scanLayout():visual()}</div><div class="legend">${legend}</div></div>
  <div class="pane"><div class="bar">02 / ${title}</div><div class="readout">${body}</div><div></div></div></div><footer>${foot}</footer><dialog class="hd-pop"></dialog>`;
  if(scan&&locationList.length){
    const box=q(".directory"),entries=[...box.children];
    let start=0;
    const fit=()=>{
      const columns=box.clientWidth>=640?2:1;
      const rows=Math.max(1,Math.floor(box.clientHeight/Math.max(28,parseFloat(getComputedStyle(box).fontSize)*2.1)));
      const size=columns*rows;
      start=Math.min(start,Math.floor((entries.length-1)/size)*size);
      box.style.gridTemplateColumns="repeat("+columns+",minmax(0,1fr))";
      for(const [i,entry] of entries.entries())entry.hidden=i<start||i>=start+size;
      const nav=q(".legend button");
      nav.textContent=size<entries.length?"Locations "+(1+Math.floor(start/size))+"/"+Math.ceil(entries.length/size)+" ›":"All locations";
      nav.onclick=e=>{
        e.stopPropagation();
        if(size>=entries.length)return places();
        start=start+size>=entries.length?0:start+size;
        fit();
      };
    };
    fit();
  }
  if(scan&&screen.editLine!==undefined)manual();
  function markLocation(live){
    const index=currentStopIndex(stops,live,s);
    for(const button of root.querySelectorAll("[data-stop-index]")){
      const here=Number(button.dataset.stopIndex)===index;
      if(here===button.hasAttribute("data-here"))continue;
      button.toggleAttribute("data-here",here);
      if(here){
        const label=document.createElement("span");
        label.className="here-label";
        label.textContent="● You are here";
        button.querySelector("em").prepend(label);
      }else button.querySelector(".here-label")?.remove();
    }
  }
  refreshLive=()=>{
    if(!root.isConnected)return;
    const t=telemetry();
    markLocation(t);
    const action=q("[data-arrive]");
    if(action)action.textContent=stopAction(first,t?.location,started,s);
    q("[data-live]").textContent=t?t.ship?"● Link · Ship":"● Link · Actor":captureState.connected?"● Link · No data":"Link";
    q("[data-loc]").textContent=t?.location?"● "+t.location:t?"Awaiting location":location||s?.startLocation||"—";
    const next=q("[data-next]");
    if(next)next.textContent=t?.destination?api.quantum(t,first):first?.name||"—";
    const delay=q("[data-delay-label]");
    if(delay)delay.textContent=(captureState.local?"Local":"Link")+" · "+(captureState.delay||0)+"s";
    const shot=q("[data-shoot]");
    if(shot){
      shot.textContent=captureLabel(captureState);
      shot.disabled=captureState.pending;
      root.querySelectorAll("[data-rescan-last]").forEach(b=>b.disabled=captureState.pending||!!captureState.message?.includes("cancel"));
      if(captureState.message&&!captureState.pending&&!captureState.message.includes("cancel"))q("[data-status]").textContent=captureState.message;
    }
  };
  refreshLive();
}

export function captureLabel(state){
  if(state.pending)return "Capturing…";
  if(state.message?.includes("cancel"))return "Cancel · "+state.message.split(" · ")[1];
  return "Capture now";
}

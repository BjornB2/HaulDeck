// One paired crew member. Only the host can commit a progress change.
let room;
const maxBytes = 60000;
const clean = value => String(value ?? "").slice(0,120);
const quantity = value => Number.isSafeInteger(value) && value >= 0;
const channelLabel = "hauldeck-crew-1";

function element(tag, text, cls="") {
  const node=document.createElement(tag);
  node.className=cls;
  if(text!==undefined) node.textContent=text;
  return node;
}
function button(label, fn, cls="secondary") {
  const node=element("button",label,cls);
  node.type="button";
  node.onclick=fn;
  return node;
}

function stop(r) {
  if(room!==r) return;
  room=undefined;
  r.peer?.close();
  r.dialog.close();
  r.dialog.remove();
  r.badge.remove();
}
function status(r,text) {
  r.status.textContent=text;
  r.badge.textContent=r.pending?"Crew · Request":"Crew · "+(r.live?"Connected":"Pairing");
}
function send(r,data) {
  const packet=JSON.stringify(data);
  if(new TextEncoder().encode(packet).length>maxBytes) {
    status(r,"Manifest exceeds the sharing limit. Split this run to share it.");
    return false;
  }
  if(r.channel?.readyState!=="open" || r.channel.bufferedAmount>maxBytes*3) {
    status(r,"Connection busy. Wait or reconnect.");
    return false;
  }
  r.channel.send(packet);
  return true;
}
function snapshot(s) {
  const refs=[],rows=[];
  for(const [index,c] of s.contracts.entries()) {
    if(c.status==="cancelled") continue;
    for(const i of c.items) {
      refs.push([c.id,i.id]);
      rows.push({
        contract:clean(c.contractName || "Contract "+(index+1)),
        pickup:clean(i.pickupLocation||c.pickupLocation), drop:clean(i.dropoffLocation),
        cargo:clean(i.commodity), total:i.quantityScu, loaded:i.loadedScu, unloaded:i.unloadedScu,
        zones:clean(s.zones.filter(z=>(i.assignedZoneIds||[i.assignedZoneId]).includes(z.id)).map(z=>z.name).join(", ")),
      });
    }
  }
  return {refs,data:{name:clean(s.name),ship:clean(s.ship),stop:clean(s.routeLocation||s.startLocation),rows}};
}

function validRow(row) {
  return row && ["cargo","pickup","drop","zones","contract"].every(k=>typeof row[k]==="string"&&row[k].length<=120)
    && [row.total,row.loaded,row.unloaded].every(quantity) && row.unloaded<=row.loaded && row.loaded<=row.total;
}
function validChange(row,mode,value) {
  return row && quantity(value) && ((mode==="load" && value>row.loaded && value<=row.total)
    || (mode==="unload" && value>row.unloaded && value<=row.loaded));
}
function changeLabel(row,mode,value) {
  return (mode==="load"?"Load ":"Unload ")+(value-(mode==="load"?row.loaded:row.unloaded))+" SCU · "+row.cargo;
}

function showRows(r) {
  const {name,ship,stop:location,rows}=r.data;
  r.body.replaceChildren(element("h3",name),element("p",[ship,location,rows.length+" cargo lines"].filter(Boolean).join(" · "),"muted"));
  for(const [index,row] of rows.entries()) {
    const card=element("article");
    card.append(element("p",row.contract+" · "+row.pickup+" → "+row.drop,"muted"),
      element("strong",row.cargo+" · "+row.total+" SCU"),
      element("p",rowsStatus(row),"muted"));
    if(!r.host && !r.waiting) {
      const actions=element("div",undefined,"crew-actions");
      const max=Math.max(row.loaded-row.unloaded,row.total-row.loaded);
      if(max>0) {
        const input=element("input");
        input.type="number"; input.min="1"; input.max=String(max);
        input.value=String(row.loaded-row.unloaded||row.total-row.loaded);
        input.setAttribute("aria-label","SCU to request for "+row.cargo);
        actions.append(input);
        for(const mode of ["unload","load"]) {
          const current=mode==="load"?row.loaded:row.unloaded;
          if(!validChange(row,mode,current+1)) continue;
          actions.append(button("Request "+mode,()=>{
            const value=current+input.valueAsNumber;
            if(!validChange(row,mode,value)) return status(r,"Check the amount against onboard or remaining SCU.");
            if(send(r,{type:"change",rev:r.rev,index,mode,value})) {
              r.waiting=true;
              showRows(r);
              status(r,"Waiting for host approval · "+changeLabel(row,mode,value));
            }
          }));
        }
        card.append(actions);
      }
    }
    r.body.append(card);
  }
}
function rowsStatus(row) {
  return [row.zones,(row.loaded-row.unloaded)+" aboard",row.unloaded+" delivered"].filter(Boolean).join(" · ");
}

function receive(r,event) {
  if(room!==r || typeof event.data!=="string" || event.data.length>maxBytes) return;
  let m;
  try {m=JSON.parse(event.data)} catch {return}
  if(!m || !quantity(m.rev)) return;
  if(!r.host) {
    if(m.type==="declined" && m.rev===r.rev) {
      r.waiting=false;
      status(r,"Request declined or unchanged.");
      showRows(r);
    }
    if(m.type!=="manifest" || m.rev<=r.rev || !Array.isArray(m.data?.rows) || !m.data.rows.every(validRow)) return;
    r.rev=m.rev;
    r.waiting=false;
    r.data={name:clean(m.data.name),ship:clean(m.data.ship),stop:clean(m.data.stop),rows:m.data.rows};
    status(r,"Live manifest · Changes require host approval.");
    showRows(r);
    return;
  }
  if(m.type!=="change" || r.pending || !quantity(m.index) || m.rev!==r.rev) return;
  const row=r.data.rows[m.index];
  if(!validChange(row,m.mode,m.value)) return;
  r.pending=true;
  const [contractId,itemId]=r.refs[m.index];
  status(r,"Crew requests a progress update.");
  const finish=()=>{
    if(room!==r || r.rev!==m.rev) return;
    r.pending=false;
    r.request.replaceChildren();
    send(r,{type:"declined",rev:r.rev});
    status(r,"No change made. Sharing live manifest.");
  };
  r.request.replaceChildren(
    element("strong",changeLabel(row,m.mode,m.value)),
    element("p",row.contract+" · "+row.pickup+" → "+row.drop+" · "+row.zones),
    button("Approve",async()=>{
      if(room!==r || r.rev!==m.rev || !r.pending) return;
      r.request.replaceChildren(element("p","Applying change…"));
      try { await r.apply(contractId,itemId,m.mode,m.value); }
      finally {finish()}
    },"primary"),button("Decline",finish)
  );
}

export function updateCrew(session) {
  const r=room;
  if(!r) return;
  if(!session || r.runId!==session.id) return stop(r);
  r.session=session;
  if(!r.host || !r.live) return;
  const {refs,data}=snapshot(session);
  const signature=JSON.stringify([refs,data]);
  if(signature===r.signature) return;
  if(!send(r,{type:"manifest",rev:r.rev+1,data})) return;
  r.rev++;
  r.signature=signature;
  r.pending=false;
  r.refs=refs;
  r.data=data;
  r.request.replaceChildren();
  status(r,"Sharing manifest · Progress changes require your approval.");
  showRows(r);
}

function bindChannel(r,ch) {
  if(ch.label!==channelLabel || r.channel || room!==r) return ch.close();
  r.channel=ch;
  ch.onmessage=event=>receive(r,event);
  ch.onclose=()=>stop(r);
  ch.onopen=()=>{
    if(room!==r) return;
    r.live=true;
    r.body.replaceChildren();
    status(r,"Connected. Waiting for manifest…");
    updateCrew(r.session);
  };
}
function decode(code,type) {
  if(!code.trim().startsWith("HDC1.") || code.length>24000) throw Error();
  const data=JSON.parse(atob(code.trim().slice(5)));
  if(data.type!==type || typeof data.sdp!=="string" || !data.sdp.includes("m=application ")
    || /^m=(?!application )/m.test(data.sdp)) throw Error();
  return {type,sdp:data.sdp};
}
async function pair(r,invite) {
  r.host=!invite;
  r.body.replaceChildren();
  status(r,"Preparing private network link…");
  try {
    const pc=r.peer=new RTCPeerConnection({iceServers:[]});
    pc.onconnectionstatechange=()=>{if(["failed","closed"].includes(pc.connectionState)) stop(r)};
    if(r.host) bindChannel(r,pc.createDataChannel(channelLabel));
    else {
      pc.ondatachannel=e=>bindChannel(r,e.channel);
      await pc.setRemoteDescription(decode(invite,"offer"));
    }
    await pc.setLocalDescription();
    if(pc.iceGatheringState!=="complete") await new Promise(resolve=>{
      pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==="complete") resolve()};
      setTimeout(resolve,5000);
    });
    if(room!==r || r.live) return;
    const out=element("textarea");
    out.readOnly=true;
    out.value="HDC1."+btoa(JSON.stringify(pc.localDescription));
    out.setAttribute("aria-label",r.host?"Private invite":"Private answer");
    out.onfocus=()=>out.select();
    const copy=button(r.host?"Copy invite":"Copy answer",async()=>{
      try {await navigator.clipboard.writeText(out.value); copy.textContent="Copied"}
      catch {out.select(); status(r,"Copy the selected code manually.")}
    },"primary");
    status(r,r.host?"Send this invite privately to one trusted crew member.":"Send this answer privately to the host. Keep this window open.");
    r.body.append(out,copy);
    if(r.host) {
      const answer=element("textarea");
      answer.placeholder="Paste their answer here";
      const connect=button("Connect",async()=>{
        try {
          await pc.setRemoteDescription(decode(answer.value,"answer"));
          connect.disabled=true;
          status(r,"Connecting on local network…");
        } catch {status(r,"Invalid answer. Paste the complete crew response.")}
      });
      r.body.append(answer,connect);
    }
  } catch {
    r.body.replaceChildren();
    status(r,"Pairing failed. Stop and retry with a fresh invite in a WebRTC browser.");
  }
}

export function openCrew({session,onProgress}) {
  if(!session) return;
  if(room) updateCrew(session);
  if(room) return room.dialog.showModal();
  const r=room={runId:session.id,session,apply:onProgress,rev:0};
  const d=r.dialog=element("dialog",undefined,"crew-panel");
  r.badge=button("Crew · Pairing",()=>d.showModal(),"crew-badge");
  r.status=element("p",undefined,"muted");
  r.status.setAttribute("role","status");
  r.request=element("section",undefined,"crew-request");
  r.body=element("section",undefined,"crew-list");
  status(r,"Same network · One trusted peer. Share only the manifest, ship and current stop. Keep pairing codes private.");
  const input=element("textarea");
  input.placeholder="Paste a crew invite here";
  r.body.append(button("Share this run",()=>pair(r),"primary"),element("h3","Join another run"),input,
    button("Create answer",()=>{if(input.value.trim()) pair(r,input.value)}));
  const bar=element("header");
  bar.append(element("h2","Crew link"),button("Minimize",()=>d.close()),button("Stop",()=>stop(r),"danger-button"));
  d.append(bar,r.status,r.request,r.body);
  d.onclose=()=>{if(room===r) r.badge.hidden=false};
  d.addEventListener("keydown",event=>event.stopPropagation());
  document.body.append(d,r.badge);
  d.showModal();
}

let dialog,sendCapture,delayTimer,refresh;
export const captureState={pending:false,message:"",connected:false};
export function captureNow(){
  if(delayTimer){clearInterval(delayTimer);delayTimer=null;refresh("Cancelled");return}
  if(captureState.pending)return;
  if(sendCapture && captureState.delay){
    const until=Date.now()+captureState.delay*1000;
    const run=sendCapture;
    const tick=()=>{
      const seconds=Math.ceil((until-Date.now())/1000);
      if(seconds>0){refresh("Switch to Star Citizen · "+seconds+"s · click again to cancel");return}
      clearInterval(delayTimer);delayTimer=null;
      if(sendCapture===run)run();
    };
    delayTimer=setInterval(tick,200);tick();return;
  }
  if(sendCapture)return sendCapture();
  if(!captureState.connected)openLink();
}
export function resolveLocation(frame,places){
  const names=[...(Array.isArray(frame.locations)?frame.locations:[]),frame.location]
    .filter(n=>typeof n==="string"&&n.trim()).map(n=>n.trim()).reverse();
  const norm=n=>n.toLowerCase().replace(/[^a-z0-9]/g,"");
  for(const name of names){
    const key=norm(name);
    if(!key)continue;
    const match=places.find(p=>[p.name,...(p.aliases||[])].some(n=>norm(n)===key));
    if(match)return match.name;
  }
  return names[0]||"";
}
export function openLink() {
  if (dialog && !dialog.open) dialog.showModal();
}

function decodeOffer(value) {
  const part = value.trim().split("#offer=").at(-1);
  if (!part || part.length > 65000) throw Error();
  const offer = JSON.parse(atob(part.replaceAll("-", "+").replaceAll("_", "/")));
  if (offer.type !== "offer" || typeof offer.sdp !== "string" ||
      !/^m=application /m.test(offer.sdp) || /^m=(?!application )/m.test(offer.sdp)) throw Error();
  return offer;
}

function encodeAnswer(description) {
  return btoa(JSON.stringify(description)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}

export function initLink({onImage,onTelemetry,onCapture=()=>{}}) {
  if (dialog) return;
  dialog = document.createElement("dialog");
  dialog.id = "link-panel";
  dialog.setAttribute("aria-labelledby","link-heading");
  dialog.innerHTML = `
    <div class="card-header">
      <div><p class="eyebrow">Game PC / Local network</p><h2 id="link-heading">HaulDeck Link</h2></div>
      <button class="secondary compact-button" data-close>Close</button>
    </div>
    <p><a href="https://github.com/BjornB2/HaulDeck/releases/download/link-v2.4.0/HaulDeck-Link-Windows-x64.exe" target="_blank" rel="noopener noreferrer">Download Link 2.4.0 for Windows</a> · Run on the game PC.</p>
    <p data-message role="status">No device connected</p>
    <div data-signals hidden></div>
    <details data-guide><summary>Set up live location &amp; telemetry</summary>
      <ol><li>In Star Citizen, open Options → Comms → Game Telemetry. Enable telemetry and set a unique passphrase.</li>
      <li>Click the Link console on your game PC. Type the same passphrase at the prompt and press Enter. Each character appears as *.</li>
      <li>Wait for “SC telemetry connected”. Link 2.4 saves it in plain text in %APPDATA%\\HaulDeck\\link.json. Type a new passphrase to change it, or enter /forget to clear it.</li></ol>
      <p>Screenshots work without telemetry. Never use your account password.</p>
    </details>
    <label>Capture delay<select data-delay><option value="0">Immediate</option><option value="3">3 seconds</option><option value="5">5 seconds</option><option value="10">10 seconds</option></select></label>
    <p>Playing on this PC? Choose a delay so you can switch from HaulDeck to Star Citizen after pressing Capture now. On a second device, choose Immediate.</p>
    <div data-pair>
      <div data-resume hidden>
        <button class="primary" data-retry>Reconnect without code</button>
        <p>Keep Link running. Reconnect in this tab within one minute of disconnecting. Allow the temporary Link window if prompted.</p>
        <button data-new-code>Use a new code or another PC</button>
      </div>
      <button data-local>Find helper on this PC</button>
        <form data-connect>
        <label>Game PC address<input data-ip required placeholder="192.168.1.20" autocomplete="off" maxlength="15"></label>
        <label>Six-digit code<input data-pin required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="000000" autocomplete="one-time-code"></label>
        <div data-popup-note hidden>Connect opens a temporary window on your game PC’s LAN address. Allow pop-ups for HaulDeck.</div>
        <div data-blocked role="alert" hidden>
          <strong>Pop-up blocked</strong>
          <p>Allow pop-ups for this site in your browser’s address bar or site settings. Then try again below. You can leave Star Citizen closed.</p>
        </div>
        <button class="primary" data-join>Connect</button>
        <button class="secondary" data-window type="button" hidden>Connect via local window</button>
      </form>
      <details data-legacy><summary>Older helper · manual pairing</summary>
      <label>01 · Private link from the sender<textarea rows="2" data-offer spellcheck="false" placeholder="Paste the link here"></textarea></label>
      <button class="primary" data-start>Create answer</button></details>
    </div>
    <div data-reply hidden>
      <label>02 · Paste this code into Link, then choose Start sharing<textarea rows="2" data-answer readonly spellcheck="false"></textarea></label>
      <button class="primary" data-copy>Copy answer</button>
    </div>
    <p data-help hidden>Keep Star Citizen in the foreground on the game PC. Close this panel and select Capture now in your run or contract scanner. Closing the tab ends sharing.</p>
    <button class="danger-button" data-stop hidden>Disconnect</button>`;
  document.body.append(dialog);
  const el = key => dialog.querySelector("[data-"+key+"]");
  const show = message => {el("message").textContent=message};
  let active,timeout,bridge,captureTimeout;
  let resume=null;
  try{
    const entry=JSON.parse(sessionStorage.getItem("hd-resume"));
    if(entry&&/^[a-f0-9]{64}$/.test(entry.token)&&typeof entry.ip==="string")resume=entry;
  }catch{}
  function remember(value){
    resume=value;
    try{
      if(value)sessionStorage.setItem("hd-resume",JSON.stringify(value));
      else sessionStorage.removeItem("hd-resume");
    }catch{}
  }
  function resumePanel(){
    el("resume").hidden=!resume;
    el("connect").hidden=el("local").hidden=!!resume;
    el("retry").disabled=el("new-code").disabled=!!active;
    if(resume)el("retry").textContent="Reconnect to "+resume.ip+" without code";
  }
  el("new-code").onclick=()=>{
    remember(null);
    resumePanel();
    show("Enter the code shown by Link.");
    el("pin").focus();
  };
  function report(message="",pending=false){
    captureState.pending=pending;
    captureState.message=message;
    onCapture();
  }
  refresh=report;
  dialog.addEventListener("toggle",()=>{if(dialog.open)onCapture()});
  const setDelay=local=>{
    captureState.local=local;
    let delay=local?3:0;
    try{delay=Number(localStorage.getItem("hd-delay-"+local)??delay)}catch{}
    el("delay").value=captureState.delay=[0,3,5,10].includes(delay)?delay:0;
  };
  setDelay(false);
  el("delay").onchange=()=>{
    captureState.delay=+el("delay").value;
    try{localStorage.setItem("hd-delay-"+captureState.local,el("delay").value)}catch{}
  };
  function resetCapture(){
    clearTimeout(captureTimeout);
    captureState.pending=false;
  }
  try {el("ip").value=localStorage.getItem("link-ip")||""} catch {}
  const release=()=>{
    clearTimeout(timeout);
    if(bridge){
      window.removeEventListener("message",bridge.receive);
      bridge.popup.close();
      bridge=null;
    }
  };
  function end(message) {
    clearInterval(delayTimer);delayTimer=null;
    const peer=active;
    active=null;
    resumePanel();
    resetCapture();
    sendCapture=null;
    captureState.connected=false;
    report();
    release();
    el("join").disabled=false;
    el("pin").value="";
    peer?.close();
    el("pair").hidden=false;
    el("reply").hidden=el("stop").hidden=el("help").hidden=true;
    el("answer").value="";
    el("start").disabled=false;
    show(message);
    if(peer) onTelemetry(null);
  }
  el("stop").onclick=()=>{remember(null);end("Disconnected. Check Link for a fresh code.")};
  el("close").onclick=()=>dialog.close();
  el("copy").onclick=async()=>{
    try {
      await navigator.clipboard.writeText(el("answer").value);
      show("Answer copied. Waiting for the game PC…");
    } catch {
      el("answer").select();
      show("Copy the selected code with Ctrl+C or ⌘C.");
    }
  };
  el("start").onclick=()=>connect(false);
  // Safari and Firefox may reject HTTPS-to-LAN HTTP fetch before it reaches Link.
  const preferWindow=location.protocol==="https:" && !/Chrom(e|ium)\//.test(navigator.userAgent);
  el("popup-note").hidden=!preferWindow;
  let windowRequired=preferWindow||!!resume?.viaWindow;
  // A reload has no user activation. If the LAN window is blocked,
  // retry once during ordinary use without interrupting the original click.
  function resumeOnClick(event){
    if(!event.isTrusted)return;
    window.removeEventListener("click",resumeOnClick,true);
    if(!dialog.open&&resume&&!active)reconnect();
  }
  function reconnect(automatic=false){
    if(!resume||active)return;
    el("ip").value=resume.ip;
    connect(true,!automatic&&windowRequired,false,resume.token,automatic);
  }
  el("retry").onclick=()=>reconnect();
  el("connect").onsubmit=e=>{e.preventDefault();connect(true,preferWindow||!el("blocked").hidden)};
  el("window").onclick=()=>{
    if(resume&&el("ip").value===resume.ip&&!el("pin").value)connect(true,true,false,resume.token);
    else if(el("connect").reportValidity())connect(true,true);
  };
  async function connect(lan,useWindow=false,local=false,token="",automatic=false){
    if(active) return;
    window.removeEventListener("click",resumeOnClick,true);
    el("blocked").hidden=true;
    el("popup-note").hidden=!preferWindow;
    el("join").textContent="Connect";
    let peer;
    const pin=local?"local!":token||el("pin").value;
    try {
      const ip=local?"127.0.0.1":el("ip").value.trim();
      const octets=ip.split(".");
      if(lan && !local && !(octets.length===4 && octets.every(n=>String(Number(n))===n&&Number.isInteger(+n)&&+n>=0&&+n<=255) &&
        (octets[0]==="10"||ip.startsWith("192.168.")||(octets[0]==="172"&&+octets[1]>=16&&+octets[1]<=31))))
        return show("Enter the private IPv4 address shown by Link.");
      const address="http://"+ip+":48261";
      const offer=lan?null:decodeOffer(el("offer").value);
      peer=active=new RTCPeerConnection({iceServers:[]});
      resumePanel();
      el("start").disabled=true;
      el("stop").hidden=false;
      el("join").disabled=true;
      show(lan?"Connecting to "+ip+"…":"Creating a private answer…");
      timeout=setTimeout(()=>{if(active===peer)end("Connection timed out. Check the address and Windows firewall.")},local?5500:25000);
      peer.onconnectionstatechange=()=>{
        if (peer===active && ["disconnected","failed","closed"].includes(peer.connectionState))
          end("Connection lost. Check the local network and reconnect.");
      };
      if(useWindow){
        // Keep the popup within the user's click, before WebRTC yields control.
        const popup=window.open("about:blank","_blank","popup,width=380,height=180");
        if(!popup||popup.closed){
          end("Waiting for pop-up permission");
          if(token){
            show("Select Reconnect to open the Link window. No code needed.");
            if(automatic)window.addEventListener("click",resumeOnClick,true);
            return;
          }
          el("popup-note").hidden=true;
          el("blocked").hidden=false;
          el("window").hidden=true;
          el("join").textContent="Try opening the Link window again";
          el("blocked").scrollIntoView({block:"nearest"});
          el("pin").value=token?"":pin;
          return;
        }
        bridge={popup,receive:null};
        show("Opening the local Link window on "+ip+"…");
      }
      let receiving=false;
      const bindChannel=channel=>{
        if(peer!==active || channel.label!=="hauldeck" || receiving) return channel.close();
        receiving=true;
        channel.binaryType="arraybuffer";
        el("reply").hidden=true;
        el("help").hidden=lan;
        el("answer").value="";
        if(lan){
          channel.onopen=()=>{if(peer===active){channel.send(pin);show("Checking code…")}};
        }else{
          release();
          captureState.connected=true;
          report("Use Link 2.4.0 and six-digit pairing to capture from this device.");
          el("help").hidden=true;
          show("Connected · Manual pairing");
        }
        let chunks=[], left=0, count=0;
        let advertised=false;
        const request=()=>{
          if(peer!==active||captureState.pending)return;
          if(channel.readyState!=="open")return end("Connection lost. Reconnect Link.");
          try{channel.send("capture:0")}catch{return end("Capture failed. Reconnect Link.")}
          report("Capturing Star Citizen…",true);
          captureTimeout=setTimeout(()=>{
            resetCapture();
            if(peer===active)report(advertised?"Capture timed out. Check the game PC.":"No capture response. Start Link 2.4.0 on the game PC and reconnect.");
          },20000);
        };
        channel.onclose=()=>{if(peer===active)end("Sender disconnected.")};
        channel.onmessage=({data})=>{
          if(peer!==active) return;
          try {
            if(typeof data==="string") {
              if(data.length>65536 || left) throw Error();
              const frame=JSON.parse(data);
              if(frame.type==="denied"){
                remember(null);
                return end(token?"Session expired. Enter the new six-digit code.":"Incorrect code. Check the six digits on your game PC.");
              }
              if(lan&&!local&&frame.type==="resume"&&/^[a-f0-9]{64}$/.test(frame.token)){
                windowRequired=useWindow||preferWindow;
                remember({ip,token:frame.token,viaWindow:useWindow});
                return;
              }
              if(lan && (frame.type==="game"||frame.type==="telemetry")){
                // A verified LAN channel can accept the command even when
                // a status message omits the optional capability flag.
                advertised ||= frame.remoteCapture===true;
                if(!captureState.connected){
                  if(local)remember(null);
                  setDelay(local);sendCapture=request;
                  captureState.connected=true;
                  report();
                }
                release();
                el("pair").hidden=true;
                el("help").hidden=false;
                el("pin").value="";
                if(!local)try{localStorage.setItem("link-ip",ip)}catch{}
              }
              if(lan && frame.type==="captureError"){
                resetCapture();
                report("No image sent · "+String(frame.message).slice(0,160));
                return;
              }
              if(frame.type==="game"){
                onTelemetry(null);
                const reason={
                  password:"Enable Game Telemetry in SC and enter its passphrase in the Link console on your game PC.",
                  rejected:"SC rejected the passphrase. Enter it again in the Link console.",
                  retry:"Telemetry unavailable. Check Game Telemetry in SC. Link is retrying.",
                  connecting:"Connecting to SC telemetry…"
                };
                return show(frame.running?"Connected · "+(reason[frame.reason]||"Star Citizen detected. Waiting for telemetry. Check the passphrase in Link."):"Connected · Waiting for Star Citizen");
              }
              if(frame.type==="telemetry") {
                if(!["ship","location","title","issuer","objective"].every(key=>typeof frame[key]==="string") ||
                   ![frame.done,frame.total].every(Number.isSafeInteger)) throw Error();
                show("Connected · Live telemetry");
                onTelemetry(frame);
              } else if(frame.type==="image" && Number.isSafeInteger(frame.size) && frame.size>0 && frame.size<=16*1024*1024) {
                left=frame.size;
              } else throw Error();
            } else {
              if(!data.byteLength || data.byteLength>left || chunks.length>=2048) throw Error();
              chunks.push(data);
              left-=data.byteLength;
              if(!left) {
                if(captureState.pending){resetCapture();report()}
                onImage(new File(chunks,"HaulDeck-"+(++count)+".jpg",{type:"image/jpeg"}));
                chunks=[];
              }
            }
            show("Connected · "+count+" captures received"+(left?" · Receiving…":""));
          } catch {end("Could not read the sender data. Check both versions.")}
        };
      };
      if(lan){
        const channel=peer.createDataChannel("hauldeck",{protocol:"hauldeck-resume-v1"});
        bindChannel(channel);
        const description=await peer.createOffer();
        await peer.setLocalDescription(description);
        if(peer!==active)return;
        const apply=async answer=>{
          if(peer!==active)return;
          if(answer?.type!=="answer")return end("Link is busy or unavailable. Check the game PC.");
          await peer.setRemoteDescription(answer);
        };
        if(useWindow){
          const {popup}=bridge;
          let retries=0;
          const receive=e=>{
            if(!bridge||e.source!==bridge.popup||e.origin!==address)return;
            if(e.data?.type==="ready")bridge.popup.postMessage({type:description.type,sdp:description.sdp},address);
            else if(token && e.data?.type==="failed" && retries++<6){
              // The old WebRTC peer may still occupy Link during a refresh.
              setTimeout(()=>{
                if(peer===active&&bridge?.popup===popup&&!popup.closed)popup.location.replace(address+"/pair");
              },600);
            }
            else {window.removeEventListener("message",receive);popup.close();bridge=null;apply(e.data).catch(()=>end("Cannot read Link response."))}
          };
          bridge.receive=receive;
          window.addEventListener("message",receive);
          popup.location.replace(address+"/pair");
          return;
        }
        const desktop=location.protocol==="hauldeck:";
        let response;
        for(let attempt=0;attempt<7;attempt++){
          if(peer!==active)return;
          response=await fetch(desktop?(local?"/local-link":"/link/"+ip):address+"/offer",{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:description.type,sdp:description.sdp}),
          credentials:"omit",redirect:"error",signal:AbortSignal.timeout(15000)
        });
          if(response.status!==409||(!local&&!token))break;
          await new Promise(resolve=>setTimeout(resolve,500));
        }
        if(peer!==active)return;
        if(!response.ok)return end(response.status===409?"Link is busy. Disconnect the other display or try again shortly.":"Check the address and game PC.");
        await apply(await response.json());
        return;
      }
      peer.ondatachannel=e=>bindChannel(e.channel);
      await peer.setRemoteDescription(offer);
      await peer.setLocalDescription(await peer.createAnswer());
      if(peer.iceGatheringState!=="complete") await new Promise(resolve=>{
        peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==="complete") resolve()};
        setTimeout(resolve,5000);
      });
      if(peer!==active) return;
      clearTimeout(timeout);
      el("answer").value=encodeAnswer(peer.localDescription);
      el("offer").value="";
      el("pair").hidden=true;
      el("reply").hidden=false;
      show("Waiting for the game PC…");
    } catch {
      if(peer&&peer!==active)return;
      if(useWindow)return end("Could not start local pairing. Check your browser’s pop-up and WebRTC settings.");
      if(local)return end("No local Link detected. Start the helper or pair via LAN.");
      if(lan){
        if(token&&location.protocol!=="hauldeck:"){
          windowRequired=true;
          end("Select Reconnect to try the local Link window without a code.");
          if(automatic)connect(true,true,false,token,true);
          return;
        }
        el("window").hidden=location.protocol==="hauldeck:";
        end("Could not reach Link. Check the LAN address and firewall."+(el("window").hidden?"":" Allow local network access or try the local window."));
        if(!el("window").hidden)el("pin").value=token?"":pin;
        return;
      }
      end("Could not pair. Paste a complete sender link and use a WebRTC-capable browser.");
    }
  };
  function receiveFragment() {
    if(!location.hash.startsWith("#offer=")) return;
    const value=location.hash;
    history.replaceState(null,"",location.pathname+location.search);
    el("legacy").open=true;
    if(!active) el("offer").value=value;
    openLink();
  }
  window.addEventListener("hashchange",receiveFragment);
  receiveFragment();
  el("local").onclick=()=>connect(true,false,true);
  window.addEventListener("pagehide",e=>{if(!e.persisted)active?.close()});
  resumePanel();
  if(!dialog.open&&resume){
    reconnect(true);
  }else if(!dialog.open && (location.protocol==="hauldeck:"||location.origin==="https://bjornb2.github.io"))connect(true,false,true);
}

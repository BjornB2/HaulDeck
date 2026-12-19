let dialog;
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

export function initLink({onImage,onTelemetry}) {
  if (dialog) return;
  dialog = document.createElement("dialog");
  dialog.id = "link-panel";
  dialog.setAttribute("aria-labelledby","link-heading");
  dialog.innerHTML = `
    <div class="card-header">
      <div><p class="eyebrow">Game PC / Local network</p><h2 id="link-heading">HaulDeck Link</h2></div>
      <button class="secondary compact-button" data-close>Close</button>
    </div>
    <div data-pair>
      <p>Run <a href="https://github.com/BjornB2/HaulDeck/releases/latest/download/HaulDeck-Link-Windows-x64.exe" target="_blank" rel="noopener noreferrer">Link for Windows x64</a> on the game PC. Only pair your own devices. Keep both codes private.</p>
      <label>01 · Private link from the sender<textarea rows="2" data-offer spellcheck="false" placeholder="Paste the link here"></textarea></label>
      <button class="primary" data-start>Create answer</button>
    </div>
    <div data-reply hidden>
      <label>02 · Paste this code into Link, then choose Start sharing<textarea rows="2" data-answer readonly spellcheck="false"></textarea></label>
      <button class="primary" data-copy>Copy answer</button>
    </div>
    <p data-message role="status">No device connected</p>
    <p data-help hidden>With Star Citizen focused, press <kbd>Ctrl + Alt + F8</kbd> to send the visible game area. Close this panel to continue. Closing the tab ends sharing.</p>
    <button class="danger-button" data-stop hidden>Disconnect</button>`;
  document.body.append(dialog);
  const el = key => dialog.querySelector("[data-"+key+"]");
  const show = message => {el("message").textContent=message};
  let active;
  function end(message) {
    const peer=active;
    active=null;
    peer?.close();
    el("pair").hidden=false;
    el("reply").hidden=el("stop").hidden=el("help").hidden=true;
    el("answer").value="";
    el("start").disabled=false;
    show(message);
    if(peer) onTelemetry(null);
  }
  el("stop").onclick=()=>end("Disconnected. Use a fresh link to reconnect.");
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
  el("start").onclick=async()=>{
    if(active) return;
    let peer;
    try {
      const offer=decodeOffer(el("offer").value);
      peer=active=new RTCPeerConnection({iceServers:[]});
      el("start").disabled=true;
      el("stop").hidden=false;
      show("Creating a private answer…");
      peer.onconnectionstatechange=()=>{
        if (peer===active && ["disconnected","failed","closed"].includes(peer.connectionState))
          end("Connection lost. Check the local network and create a fresh link.");
      };
      let receiving=false;
      peer.ondatachannel=event=>{
        const channel=event.channel;
        if(peer!==active || channel.label!=="hauldeck" || receiving) return channel.close();
        receiving=true;
        channel.binaryType="arraybuffer";
        el("reply").hidden=true;
        el("help").hidden=false;
        el("answer").value="";
        show("Connected · Waiting for data");
        let chunks=[], left=0, count=0;
        channel.onclose=()=>{if(peer===active)end("Sender disconnected.")};
        channel.onmessage=({data})=>{
          if(peer!==active) return;
          try {
            if(typeof data==="string") {
              if(data.length>65536 || left) throw Error();
              const frame=JSON.parse(data);
              if(frame.type==="telemetry") {
                if(!["ship","location","title","issuer","objective"].every(key=>typeof frame[key]==="string") ||
                   ![frame.done,frame.total].every(Number.isSafeInteger)) throw Error();
                onTelemetry(frame);
              } else if(frame.type==="image" && Number.isSafeInteger(frame.size) && frame.size>0 && frame.size<=16*1024*1024) {
                left=frame.size;
              } else throw Error();
            } else {
              if(!data.byteLength || data.byteLength>left || chunks.length>=2048) throw Error();
              chunks.push(data);
              left-=data.byteLength;
              if(!left) {
                onImage(new File(chunks,"HaulDeck-"+(++count)+".jpg",{type:"image/jpeg"}));
                chunks=[];
              }
            }
            show("Connected · "+count+" captures received");
          } catch {end("Could not read the sender data. Check both versions.")}
        };
      };
      await peer.setRemoteDescription(offer);
      await peer.setLocalDescription(await peer.createAnswer());
      if(peer.iceGatheringState!=="complete") await new Promise(resolve=>{
        peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==="complete") resolve()};
        setTimeout(resolve,5000);
      });
      if(peer!==active) return;
      el("answer").value=encodeAnswer(peer.localDescription);
      el("offer").value="";
      el("pair").hidden=true;
      el("reply").hidden=false;
      show("Waiting for the game PC…");
    } catch {
      if(!peer || peer===active) end("Could not pair. Paste a complete sender link and use a WebRTC-capable browser.");
    }
  };
  function receiveFragment() {
    if(!location.hash.startsWith("#offer=")) return;
    const value=location.hash;
    history.replaceState(null,"",location.pathname+location.search);
    if(!active) el("offer").value=value;
    openLink();
  }
  window.addEventListener("hashchange",receiveFragment);
  receiveFragment();
}

// Run using an unpackaged Electron executable and a staged application directory.
const {app}=require("electron");
const {mkdtempSync}=require("node:fs");
const {join,resolve}=require("node:path");
app.setPath("userData",mkdtempSync(join(require("node:os").tmpdir(),"hd-test-")));
app.on("browser-window-created",(_e,window)=>{
  const page=window.webContents;
  page.on("console-message",event=>console.log(event.message));
  page.once("did-finish-load",async()=>{
    try {
      const result=await page.executeJavaScript(`(async()=>{
        const pause=()=>new Promise(r=>setTimeout(r,100));
        for(let i=0;i<60&&!document.querySelector('[data-action=new-session]');i++) await pause();
        if(!document.querySelector('[data-action=new-session]'))throw Error(document.body.innerText);
        const peer=new RTCPeerConnection({iceServers:[]});
        const ch=peer.createDataChannel("hauldeck");
        const {initLink}=await import("hauldeck://app/assets/link.js?test");
        let received, image;
        initLink({onTelemetry:frame=>received=frame,onImage:file=>image=file});
        const panel=document.querySelectorAll("#link-panel");
        const get=k=>panel[panel.length-1].querySelector("[data-"+k+"]");
        await peer.setLocalDescription(await peer.createOffer());
        for(let i=0;i<60&&peer.iceGatheringState!=="complete";i++) await pause();
        get("offer").value="#offer="+btoa(JSON.stringify(peer.localDescription));
        get("start").click();
        for(let i=0;i<60&&!get("answer").value;i++)await pause();
        await peer.setRemoteDescription(JSON.parse(atob(get("answer").value.replaceAll("-","+").replaceAll("_","/"))));
        for(let i=0;i<60&&ch.readyState!=="open";i++)await pause();
        ch.send(JSON.stringify({type:"telemetry",ship:"Ironclad",location:"Area18",title:"Test",issuer:"Test",objective:"Deliver",done:1,total:2}));
        ch.send(JSON.stringify({type:"image",size:4}));
        ch.send(new Uint8Array([0xff,0xd8,0xff,0xd9]));
        for(let i=0;i<30&&!image;i++)await pause();
        if(received?.location!=="Area18" || image?.size!==4)throw Error("WebRTC");
        ch.close();await pause();peer.close();
        document.querySelector('[data-action=new-session]').click();
        for(let i=0;i<60&&!document.querySelector('[data-nav=contract]');i++)await pause();
        document.querySelector('[data-nav=contract]').click();
        const c=document.createElement('canvas');c.width=730;c.height=180;
        const ctx=c.getContext('2d');ctx.fillStyle='black';ctx.fillRect(0,0,730,180);ctx.fillStyle='white';ctx.font='36px Arial';ctx.fillText('Deliver Copper to Orison',30,60);
        let dt=new DataTransfer();dt.items.add(new File([await new Promise(r=>c.toBlob(r))],'sc.png',{type:'image/png'}));
        document.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true}));
        for(let i=0;i<100&&!document.querySelector(".suggestions button");i++)await pause();
        const text=document.querySelector(".capture")?.innerText;
        if(!text?.includes("Copper"))throw Error("OCR "+text);
        return "WebRTC, IndexedDB and OCR passed";
      })()`);
      console.log(result);app.exit(0);
    } catch(error) {console.error(error);app.exit(1)}
  });
});
require(resolve(process.argv[2],"main.cjs"));
setTimeout(()=>app.exit(1),40000);

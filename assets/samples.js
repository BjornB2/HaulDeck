import {crates} from "./hold.js?v=86";
import {startWorker} from "./capture.js?v=83";

export function predicted(scu,max){
  const result={};
  for(const [size] of crates)if(size<=max){
    result[size]=Math.floor(scu/size);scu%=size;
  }
  return result;
}
async function records(entry){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open("hauldeck-observations",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("samples",{autoIncrement:true});
    req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
  });
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("samples",entry?"readwrite":"readonly"),store=tx.objectStore("samples");
    if(entry)store.add(entry);
    const all=store.getAll();
    tx.oncomplete=()=>{db.close();resolve(all.result)};
    tx.onabort=()=>{db.close();reject(tx.error)};
  });
}
export async function samples(s){
  const rows=s.contracts.flatMap(c=>c.items.map(i=>({...i,title:c.contractName,origin:i.pickupLocation||c.pickupLocation})));
  const win=document.createElement("dialog");win.className="hd-pop";
  win.innerHTML=`<div class="between"><strong>Warehouse samples · local only</strong><button>Close</button></div>
    <div><select aria-label="Contract line"></select></div>
    <div class="opts"><label>Patch<input value="5.0"></label><label>Warehouse screenshot<input type="file" accept="image/*"></label></div>
    <div><small>Paste a warehouse image or crop. Verify counts per size. Only the numbers are saved.</small><output></output></div>
    <div data-fields class="opts"></div>
    <div class="between"><button data-save>Log sample</button><button data-copy>Copy log</button></div>
    <div role="status"></div>`;
  document.body.append(win);win.showModal();
  const q=k=>win.querySelector(k),message=t=>q('[role=status]').textContent=t;
  q('button').onclick=()=>win.close();
  win.onclose=()=>win.remove();
  const select=q("select");
  rows.forEach(i=>select.add(new Option([i.title,i.commodity,i.origin+" → "+i.dropoffLocation,i.quantityScu+" SCU"].join(" · "))));
  let detected=[];
  function change(){
    const row=rows[select.selectedIndex];
    q("[data-fields]").replaceChildren();q("[data-save]").disabled=!row;
    if(!row)return message("Add a contract before recording a sample.");
    const estimates=predicted(row.quantityScu,row.boxLimit||32);
    for(const [size] of crates){
      const label=document.createElement("label");
      label.textContent=size+" SCU · expected "+(estimates[size]||0);
      const input=document.createElement("input");input.type="number";input.min=0;input.placeholder="0";input.dataset.size=size;label.append(input);q("[data-fields]").append(label)
    }
    message("Only log a single, complete cargo line.");
  }
  change();select.onchange=change;
  async function scan(file){
    if(!file?.type.startsWith("image/"))return;
    detected=[];message("Reading warehouse locally…");q("[data-save]").disabled=true;
    let engine;
    try{
      const image=await createImageBitmap(file),canvas=document.createElement("canvas");
      const full=image.width/image.height>1.5;
      const x=full?image.width*.5:0,y=full?image.height*.32:0;
      canvas.width=image.width-x;canvas.height=full?image.height*.47:image.height;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(image,-x,-y);image.close();
      engine=await startWorker();
      detected=await badges(ctx,canvas.width,canvas.height,engine);
      if(!detected.length){
      const {data}=await engine.recognize(canvas,{tessedit_pageseg_mode:"11",tessedit_char_whitelist:""});
      detected=[...data.text.matchAll(/[x×]\s*(\d{1,3})\b/gi)].map(m=>Number(m[1]));
      }
      q("output").textContent=detected.length?"Read counts · "+detected.join(", "):"No reliable badges. Enter counts manually.";
      message("Match the counts to the correct crate sizes in-game.");
    }catch{message("Could not read the image. Enter observed counts manually.")}
    finally{engine?.terminate();q("[data-save]").disabled=!rows.length}
  }
  q('[type=file]').onchange=e=>scan(e.target.files[0]);
  win.onpaste=e=>{if(e.clipboardData.files.length){e.stopPropagation();scan(e.clipboardData.files[0])}};
  q("[data-save]").onclick=async()=>{
    const row=rows[select.selectedIndex],actual={};let sum=0;
    for(const input of win.querySelectorAll("[data-size]")){
      if(!input.checkValidity())return message("Use whole, non-negative counts.");
      const size=input.dataset.size;
      actual[size]=Number(input.value);sum+=size*actual[size];
    }
    if(sum!==row.quantityScu)return message(sum+" SCU observed · expected "+row.quantityScu);
    const {origin,commodity,dropoffLocation,quantityScu,boxLimit}=row;
    const entry={date:new Date().toISOString(),patch:q("input").value,ship:s.ship,origin,commodity,dropoffLocation,quantityScu,boxLimit,actual,expected:predicted(quantityScu,boxLimit||32),detected};
    try{const all=await records(entry);change();message("Saved · "+all.length+" samples")}catch{message("Local storage unavailable")}
  };
  q("[data-copy]").onclick=async()=>{
    try{const log=await records();await navigator.clipboard.writeText(JSON.stringify(log));message(log.length+" samples copied")}catch{message("Could not copy. Check clipboard permission.")}
  };
}
// Find the light, roughly rectangular quantity badges on the orange warehouse UI.
// Preserve screen order so a tester can match the counts to the displayed models.
export async function badges(ctx,w,h,engine){
  const rgb=ctx.getImageData(0,0,w,h).data,mask=new Uint8Array(w*h),regions=[];
  for(let i=0;i<mask.length;i++){
    const r=rgb[i*4],g=rgb[i*4+1],b=rgb[i*4+2];
    mask[i]=Number(g>85&&g<210&&g>=r-4&&b>=r-23);
  }
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    const queue=[i];mask[i]=0;
    let x=w,y=h,X=0,Y=0;
    for(const n of queue){
      const a=n%w,b=Math.floor(n/w);
      x=Math.min(x,a);y=Math.min(y,b);X=Math.max(X,a);Y=Math.max(Y,b);
      for(const j of [n-1,n+1,n-w,n+w])if(mask[j]){mask[j]=0;queue.push(j)}
    }
    const width=X-x+1,height=Y-y+1;
    if(height>=9&&height<=w*.12&&width>=height&&width<=height*2.7&&queue.length>width*height*.52)
      regions.push({x,y,width,height});
  }
  const numbers=[];
  regions.sort((a,b)=>Math.abs(a.y-b.y)<Math.max(a.height,b.height)*1.5?a.x-b.x:a.y-b.y);
  for(const r of regions.slice(0,30)){
    if(r.height<Math.max(9,w*.009))continue;
    const c=document.createElement("canvas");
    c.width=Math.round(84*r.width/r.height);c.height=84;
    const g=c.getContext("2d");g.fillStyle="white";g.fillRect(0,0,c.width,84);
    const crop=ctx.getImageData(r.x,r.y,r.width,r.height);
    const greens=[];
    for(let i=1;i<crop.data.length;i+=4)greens.push(crop.data[i]);
    greens.sort((a,b)=>a-b);
    const threshold=(greens[Math.floor(greens.length*.12)]+greens[Math.floor(greens.length*.75)])/2;
    const start=Math.floor(r.height*.69);
    for(let y=3;y<r.height-3;y++)for(let x=start;x<r.width-2;x++){
      const index=(y*r.width+x)*4;
      if(crop.data[index+1]<threshold){
        g.fillStyle="black";
        g.fillRect(15+(x-start)*2,10+y*1.8,2,2);
      }
    }
    const {data}=await engine.recognize(c,{tessedit_pageseg_mode:"7",tessedit_char_whitelist:"0123456789"});
    numbers.push(/^[1-9]\d{0,2}$/.test(data.text.trim())?Number(data.text.trim()):"?");
  }
  return numbers;
}

import {predicted} from "./hold.js?v=117";
let capture;
let worker;

export function readContract(text, catalog) {
  // OCR often doubles the round zero or reads a trailing 5 as S.
  text=text.replace(/\blcarus\b/gi,"Icarus").replace(/\bS(\d)DC[O0]{1,2}(S5?|\d)\b/gi,(_,site,last)=>"S"+site+"DC0"+(last.startsWith("S")?"5":last));
  const clean = value => value.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const contains = (line,value) => clean(value) && (" "+clean(line)+" ").includes(" "+clean(value)+" ");
  const locationsIn = line => catalog.locations.filter(row => contains(line,row.name) || contains(line,row.name.replace(/^[A-Z]{3}-L\d+\s+/,"")) || row.aliases.some(alias=>contains(line,alias))).map(row=>row.name);
  const unique = values => [...new Set(values)];
  text=text.replace(/(\d)\s*[I|\[\]]?\s*S[CE]{1,2}U\b/gi,"$1 SCU");
  const locations = locationsIn(text);
  const pickup = [], dropoff = [];
  // A merged OCR line may contain both instructions.
  const instructions = text.split(/\r?\n|(?=\b(?:deliver(?:y)?|collect|retrieve|pick\s*up|drop\s*off)\b)/i);
  for(const line of instructions) {
    if(/\b(?:collect|from|retrieve|pick\s*up)\b/i.test(line)) pickup.push(...locationsIn(line));
    if(/\b(?:deliver(?:y)?|to|drop\s*off)\b/i.test(line)) dropoff.push(...locationsIn(line));
  }
  // Claim longer names first. A separate Food objective can still match.
  let remaining=" "+clean(text)+" ";
  const commodities=[];
  for(const name of [...catalog.commodities].sort((a,b)=>b.length-a.length)){
    const token=" "+clean(name)+" ";
    if(!remaining.includes(token))continue;
    commodities.push(name);
    while(remaining.includes(token))remaining=remaining.replaceAll(token," ");
  }
  const numbers = (source,pattern) => unique([...source.matchAll(pattern)].map(m=>m[1].replace(/[,. ]/g,"")));
  // The denominator is the contract quantity, even after a partial delivery.
  // Prefer objective lines over crate sizes, page controls and other nearby text.
  const amounts = source => numbers(source,/\b(\d+(?:[, ]\d{3})*)\s*SCU\b/gi);
  // A wrapped unit can be corrupted or missing. Only trust bare counters
  // inside delivery instructions, never in the accepted-contract header.
  const deliveries=text.split(/(?=\b(?:deliver(?:y)?|collect|retrieve|pick\s*up|drop\s*off)\b)/i)
    .filter(part=>/^(?:deliver(?:y)?|drop\s*off)\b/i.test(part));
  const totals=unique(deliveries.flatMap(part=>{
    const counters=numbers(part,/(?<![\w/])[\dOo]+\s*\/\s*(\d+(?:[, ]\d{3})*)\b(?!\/|[.,]\d)/gi);
    return counters.length?counters:amounts(part);
  }));
  const progress = numbers(text,/\b[\dOo]+\s*\/\s*(\d+(?:[, ]\d{3})*)\s*SCU\b/gi);
  return {locations,pickup:unique(pickup),dropoff:unique(dropoff),commodities,
    scu:totals.length?totals:progress.length?progress:amounts(text),
    rewards:numbers(text,/\b(\d+(?:[,. ]\d{3})*)\s*a?UEC\b/gi)};
}

// Only repair a damaged pickup when the same name was already read clearly
// elsewhere and no other catalogue entry is close.
function repeatedPickup(fragment,known,catalog){
  const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
  const token=normalize(fragment);
  if(token.length<7)return;
  const close=name=>{
    const target=normalize(name);
    const limit=Math.min(3,Math.floor(target.length/4));
    if(Math.abs(target.length-token.length)>limit)return false;
    let prev=Array.from({length:token.length+1},(_,i)=>i);
    for(const ch of target){
      const next=[prev[0]+1];
      for(let j=1;j<=token.length;j++){
        next.push(Math.min(prev[j]+1,next[j-1]+1,prev[j-1]+(ch!==token[j-1])));
      }
      prev=next;
    }
    return prev.at(-1)<=limit;
  };
  const options=catalog.locations.filter(row=>[row.name,...row.aliases].some(close));
  if(options.length===1&&known.has(options[0].name))return options[0].name;
}

// Bind each delivery quantity to its own commodity and corresponding pickup.
// Refuse a partial draft if a visible objective cannot be resolved.
export function crateLimit(details){
  const text=details.replace(/\s+/g," ").replace(/\bSC[uU]{2}\b/g,"SCU");
  const match=text.match(/\b(?:max(?:imum)?\.?|largest)(?: (?:container|crate|box))?(?: size)?(?: (?:will be|is|of|up to))?\s*[:=-]?\s*(32|24|16|8|4|2|1)\s*SCU\b/i)
    ||text.match(/\b(?:container|crate|box) size (?:of|will be|is)\s*(32|24|16|8|4|2|1)\s*SCU\b/i)
    ||text.match(/\b(32|24|16|8|4|2|1)\s*SCU\s*(?:containers?|crates?|boxes|or smaller|max(?:imum)?|or less)\b/i);
  return match?Number(match[1]):null;
}

export function objectiveDraft({objectives,details="",heading="",reward=""},catalog){
  const parts=objectives.replace(/\s+/g," ").split(/(?=\b(?:deliver|collect|retrieve|pick\s*up|drop\s*off)\b)/i)
    .filter(line=>/^(deliver|collect|retrieve|pick\s*up|drop\s*off)\b/i.test(line));
  const deliveries=[],collections=[],review=new Set();
  for(const [index,part] of parts.entries()){
    const isDelivery=/^(deliver|drop\s*off)/i.test(part);
    const match=readContract(part,catalog);
    const locations=isDelivery?match.dropoff:match.pickup;
    if(!isDelivery&&!locations.length){
      const fragment=part.match(/\bfrom\s+([^.\n]+)/i)?.[1];
      if(!fragment)return null;
      collections.push({index,fragment,commodity:match.commodities[0],amount:null});
      if(match.commodities.length!==1||match.scu.length)return null;
      continue;
    }
    if(locations.length!==1||match.commodities.length>1)return null;
    const row={index,commodity:match.commodities[0],location:locations[0]};
    if(isDelivery){
      if(match.scu.length!==1||!(Number(match.scu[0])>0))return null;
      deliveries.push({...row,quantityScu:Number(match.scu[0])});
    }else{
      if(match.scu.length>1)return null;
      collections.push({...row,amount:match.scu.length?Number(match.scu[0]):null});
    }
  }
  if(!deliveries.length||!collections.length)return null;
  const known=new Set(collections.map(c=>c.location).filter(Boolean));
  for(const c of collections.filter(c=>c.fragment)){
    c.location=repeatedPickup(c.fragment,known,catalog);
    if(!c.location)return null;
    review.add(c.location);
  }
  const limit=crateLimit(details);
  const items=[],splits=[];
  // The parent objective comes first. A collection can also own several deliveries.
  const deliveryFirst=deliveries[0].index===0;
  for(const [i,d] of deliveries.entries()){
    const candidates=deliveryFirst
      ? collections.filter(c=>c.index>d.index&&c.index<(deliveries[i+1]?.index??Infinity))
      : collections.filter(c=>c.index<d.index).slice(-1);
    const compatible=c=>!d.commodity||!c.commodity||c.commodity===d.commodity;
    const origins=candidates.length?candidates:collections.filter(compatible);
    if(!origins.length||origins.some(c=>!compatible(c)||c.location===d.location))return null;
    const commodity=d.commodity||origins[0].commodity;
    if(!commodity||origins.some(c=>c.commodity&&c.commodity!==commodity))return null;
    const pickups=[...new Set(origins.map(c=>c.location))];
    if(pickups.length>1&&(!candidates.length||d.quantityScu<pickups.length))return null;
    const start=items.length;
    const amounts=pickups.map(place=>origins.find(c=>c.location===place).amount);
    const missing=amounts.filter(n=>n===null).length;
    const remainder=d.quantityScu-amounts.reduce((sum,n)=>sum+(n??0),0);
    if(pickups.length>1&&(!missing&&remainder!==0||remainder<missing))return null;
    for(const [j,pickupLocation] of pickups.entries()){
      items.push({commodity,quantityScu:pickups.length===1?d.quantityScu:(amounts[j]??(missing===1?remainder:null)),pickupLocation,
        dropoffLocation:d.location,boxLimit:limit||32});
    }
    if(missing>1){
      const indices=amounts.flatMap((n,j)=>n===null?[start+j]:[]);
      splits.push({indices,total:remainder});
    }
  }
  if(collections.some(c=>!items.some(i=>i.pickupLocation===c.location&&(!c.commodity||i.commodity===c.commodity))))return null;
  const pickupLocation=items[0].pickupLocation;
  for(const item of items)if(item.pickupLocation===pickupLocation)item.pickupLocation="";
  const contractName=heading.replace(/\s+/g," ").trim();
  const amount=reward.match(/\bReward[^\n]*?\b(\d{1,3}(?:[.,]\d{3})+|\d{3,})\s*(?:a?UEC)?\s*$/im)?.[1]?.replace(/\D/g,"");
  return {pickupLocation,items,splits,limitUnknown:!limit,review:[...review],contractName:/\bHaul\b/i.test(contractName)?contractName:"",
    rank:contractName.match(/^([A-Za-z ]+) Rank\b/i)?.[1]||"",
    issuer:reward.match(/Contracted By\s+([^\n]+)/i)?.[1]?.trim()||"",rewardAuec:amount||""};
}

// The contract board is centred. Read the selected offer separately from
// the list, wallet, narrative and objective progress counters.
async function scanBoard(img,engine,job,catalog){
  const W=img.naturalWidth,H=img.naturalHeight;
  if(W<1000||H<600||W/H<1.45)return;
  const width=Math.min(W,H*16/9),left=(W-width)/2;
  const scale=Math.min(2.5,Math.max(1,3600/width));
  const region=async(x,y,w,h,mode="6",retry=false)=>{
    if(capture!==job)return "";
    const c=document.createElement("canvas");
    const zoom=retry==="detail"?scale*1.65:scale;
    c.width=Math.round(width*w*zoom);c.height=Math.round(H*h*zoom);
    const ctx=c.getContext("2d");
    // Separate bright white objective text from coloured cockpit glare.
    // Keep grey antialiasing on smaller captures and blue text in Details.
    const isolate=x===.64&&width>=3000&&!retry;
    if(!isolate)ctx.filter=retry?"grayscale(1) invert(1) brightness(140%) contrast(280%)":"grayscale(1) invert(1) contrast(180%)";
    if(retry==="detail")ctx.filter="grayscale(1) invert(1) contrast(220%)";
    ctx.drawImage(img,left+width*x,H*y,width*w,H*h,0,0,c.width,c.height);
    if(isolate){
      const pixels=ctx.getImageData(0,0,c.width,c.height);
      const data=pixels.data;
      for(let i=0;i<data.length;i+=4){
        const ink=data[i]>155;
        data[i]=data[i+1]=data[i+2]=ink?0:255;
      }
      ctx.putImageData(pixels,0,0);
    }
    return (await engine.recognize(c,{tessedit_pageseg_mode:mode})).data.text.trim();
  };
  const objectives=await region(.64,.28,.28,.45);
  if(!/primary\s+objectives/i.test(objectives)||!/(collect|deliver|pick\s*up)/i.test(objectives))return;
  let details=await region(.35,.27,.25,.36);
  if(!crateLimit(details)){
    const retry=await region(.35,.27,.27,.41,"6",true);
    if(crateLimit(retry))details=retry;
  }
  const reward=await region(.68,.16,.245,.09);
  const heading=await region(.35,.17,.30,.07,"7");
  const board={objectives,details,reward,heading};
  const first=objectiveDraft(board,catalog);
  {
    const retry=await region(.635,.28,.30,.48,"6",true);
    const counts=text=>["deliver","collect"].map(word=>(text.match(new RegExp("\\b"+word+"\\b","gi"))||[]).length);
    const before=counts(objectives);
    if(counts(retry).every((n,i)=>n===before[i])){
      const second=objectiveDraft({...board,objectives:retry},catalog);
      if(second&&(!first||second.review.length<first.review.length)){
        // Do not replace good counters when only a location needs repair.
        const firstBlocks=deliveryBlocks(objectives);
        board.objectives=deliveryBlocks(retry).map((block,i)=>
          firstBlocks[i] && objectiveDraft({objectives:firstBlocks[i]},catalog)?firstBlocks[i]:block).join("\n");
      }else if(!first&&!second){
        const blocks=deliveryBlocks(objectives),other=deliveryBlocks(retry);
        if(blocks.length&&blocks.length===other.length){
          board.objectives=blocks.map((block,i)=>objectiveDraft({objectives:block},catalog)?block:other[i]).join("\n");
        }
      }
    }
    board.checkAmounts=compareAmounts(objectives,retry,catalog);
    if(board.checkAmounts&&capture===job){
      const detail=await region(.635,.28,.30,.48,"6","detail").catch(()=>"");
      const result=resolveAmounts([objectives,retry,detail],board.objectives,catalog);
      board.objectives=result.text;
      board.checkAmounts=result.warning;
    }
  }
  return board;
}

// Vote only on matching deliveries and pickup locations. Never splice unrelated cargo.
export function resolveAmounts(scans,base,catalog){
  const blocks=deliveryBlocks(base),reads=scans.map(deliveryBlocks);
  const fallback={text:base,warning:"Verify SCU · Inconsistent objectives"};
  if(!blocks.length)return fallback;
  if(reads.some(rows=>rows.length!==blocks.length)){
    // Only recover missing lines if two passes agree on every cargo field,
    // including the shorter scan's existing rows.
    const signature=text=>{
      const d=objectiveDraft({objectives:text},catalog);
      if(!d||d.splits.length||d.review.length)return null;
      return d.items.map(r=>JSON.stringify([r.commodity,r.pickupLocation||d.pickupLocation,r.dropoffLocation,r.quantityScu]));
    };
    const prior=signature(base),full=Math.max(...reads.map(rows=>rows.length));
    const a=reads.findIndex(rows=>rows.length===full);
    const b=reads.findIndex((rows,i)=>i!==a&&rows.length===full);
    if(prior&&full>blocks.length&&b>=0){
      const rows=signature(scans[a]);
      if(rows&&JSON.stringify(rows)===JSON.stringify(signature(scans[b]))){
        const remaining=rows.slice();
        for(const row of prior){
          const index=remaining.indexOf(row);
          if(index<0)return fallback;
          remaining.splice(index,1);
        }
        if(remaining.length)return {text:scans[a],warning:"Check extra cargo · "+full+" deliveries in 2 scans"};
      }
    }
    return fallback;
  }
  const messages=[];
  const selected=blocks.map((block,i)=>{
    const parse=objectives=>objectiveDraft({objectives},catalog);
    const original=parse(block);
    const key=d=>JSON.stringify(d?.items.map(r=>[r.commodity,r.pickupLocation||d.pickupLocation,r.dropoffLocation]));
    const lines=reads.map(rows=>rows[i]),drafts=lines.map(parse);
    if(!original||drafts.some(d=>!d||key(d)!==key(original))){
      messages.push("Verify delivery "+(i+1));
      return block;
    }
    const values=drafts.map(d=>JSON.stringify(d.items.map(r=>r.quantityScu)));
    const winner=values.findIndex((v,j)=>values.indexOf(v)!==j);
    const amounts=drafts.map(d=>d.items[0].quantityScu);
    const label=original.items[0].commodity;
    if(drafts.some(d=>d.items.length!==1||d.splits.length)){
      messages.push("Verify "+label+" pickups");
      return block;
    }
    if(winner<0){
      messages.push(label+" · Check "+amounts.join(" / ")+" SCU");
      return block;
    }
    if(new Set(values).size>1)messages.push(label+" · "+amounts[winner]+" SCU (2 of 3 scans)");
    return lines[values.indexOf(values[winner])];
  }).join("\n");
  if(!objectiveDraft({objectives:selected},catalog))return fallback;
  return {text:selected,warning:messages.join(" · ")||fallback.warning};
}

// A valid number can still be a misread digit. Compare only objective counters.
export function compareAmounts(first,second,catalog){
  const read=text=>text.replace(/\s+/g," ").split(/(?=\b(?:deliver|collect|retrieve|pick\s*up|drop\s*off)\b)/i)
    .filter(line=>/^(deliver|collect|retrieve|pick\s*up|drop\s*off)\b/i.test(line))
    .map(line=>readContract(line,catalog));
  const a=read(first),b=read(second);
  if(!a.length||a.length!==b.length)return "Verify SCU · Second scan incomplete";
  const warnings=[];
  for(const [i,row] of a.entries()){
    const x=row.scu.join("/"),y=b[i].scu.join("/");
    if(x===y)continue;
    const label=row.commodities[0]||"Objective "+(i+1);
    warnings.push(label+" · "+(x&&y?x+" or "+y+" SCU":"Check SCU"));
  }
  return warnings.join(" · ");
}

// Keep each delivery with all of its nested collections, including wrapped lines.
export function deliveryBlocks(text){
  const first=text.search(/\b(?:collect|deliver|retrieve|pick\s*up|drop\s*off)\b/i);
  if(first<0||!/^deliver\b/i.test(text.slice(first)))return [];
  return text.slice(first).split(/(?=\bdeliver\b)/i);
}

function repairBlocks(panel,job,catalog,applyDraft){
  const blocks=deliveryBlocks(job.objectives||"");
  if(blocks.length<2)return false;
  const parsed=blocks.map(objectives=>objectiveDraft({objectives},catalog));
  if(!parsed.some(Boolean)||parsed.every(Boolean))return false;
  const apply=document.createElement("button");
  apply.type="button";
  apply.textContent="Apply corrected objectives";
  apply.disabled=true;
  const refresh=()=>{
    job.corrected=blocks.every(block=>/^deliver\b/i.test(block.trim())&&/\bcollect\b/i.test(block))&&objectiveDraft({...job.board,objectives:blocks.join("\n")},catalog);
    apply.disabled=!job.corrected;
  };
  blocks.forEach((block,i)=>{
    const line=document.createElement("div");
    if(parsed[i]){
      line.textContent=(i+1)+" · "+block.replace(/\s+/g," ").trim();
    }else{
      const label=document.createElement("label");
      label.textContent="Check delivery "+(i+1)+" and its pickups";
      const field=document.createElement("textarea");
      field.rows=4;
      field.value=block.trim();
      field.oninput=()=>{blocks[i]=field.value;refresh()};
      label.append(field);
      line.append(label);
    }
    panel.append(line);
  });
  apply.onclick=()=>{
    if(!job.corrected)return;
    job.draft=job.corrected;
    if(job.draft.splits.length)job.update();
    else applyDraft(job,true);
  };
  panel.append(apply);
  return true;
}

export function clearCapture() {
  if (capture) URL.revokeObjectURL(capture.url);
  capture = undefined;
  worker?.then(w => w.terminate()).catch(()=>{});
  worker = undefined;
}

export function capturePanel() {
  return `<aside class="card capture">
    <div class="card-header"><p class="eyebrow">Contract scanner</p>
    <div class="button-row">
      <button type="button" class="compact-button" id="clear-capture" hidden>Clear</button>
      <button type="button" class="primary compact-button" data-capture-now>Capture now</button>
    </div></div>
    <small data-capture-status role="status" hidden></small>
    <div class="capture-drop">
      <strong>Paste a contract screenshot</strong>
      <span>Win + Shift + S &nbsp; → &nbsp; Ctrl + V</span>
      <small>On Mac use ⌘ V. You can also drop an image here.</small>
      <label class="choose">Choose image<input type="file" accept="image/*"></label>
    </div>
    <div class="capture-image" hidden><img alt="Contract screenshot. Click to zoom." /></div>
    <p class="muted" role="status"></p>
    <div class="suggestions"></div>
    <details hidden><summary>Recognized text</summary><pre></pre></details>
    <small>Processed on this device. Screenshots are discarded when you leave this form.</small>
  </aside>`;
}

export async function startWorker() {
  const {default:Tesseract} = await import("../public/ocr/tesseract.esm.min.js");
  const base = new URL("../public/ocr/",import.meta.url).href;
  const w = await Tesseract.createWorker("eng",1,{
    workerPath:base+"worker.min.js", corePath:base+"tesseract-core-lstm.wasm.js",
    langPath:base.slice(0,-1), workerBlobURL:false, cacheMethod:"none",
  });
  await w.setParameters({tessedit_pageseg_mode:"11"});
  return w;
}

// Full-size containers can be transferred to the final pickup without
// changing the count, so only try 1..limit SCU for each earlier pickup.
export function splitSummary({items,splits,pickupLocation}){
  const unknown=new Set(splits.flatMap(g=>g.indices));
  const count=(n,max)=>Object.values(predicted(n,max)).reduce((a,b)=>a+b,0);
  let min=0,max=0,scu=0;
  items.forEach((item,i)=>{
    if(unknown.has(i))return;
    const n=count(item.quantityScu,item.boxLimit||32);
    min+=n;max+=n;scu+=item.quantityScu;
  });
  for(const {indices,total} of splits){
    const limit=items[indices[0]].boxLimit||32;
    const memo=new Map();
    function bounds(n,k){
      if(k===1){const c=count(n,limit);return [c,c]}
      const key=n+"/"+k;
      if(memo.has(key))return memo.get(key);
      let lo=Infinity,hi=0;
      for(let i=1;i<=Math.min(limit,n-k+1);i++){
        const [a,b]=bounds(n-i,k-1),c=count(i,limit);
        lo=Math.min(lo,a+c);hi=Math.max(hi,b+c);
      }
      memo.set(key,[lo,hi]);
      return [lo,hi];
    }
    const [lo,hi]=bounds(total,indices.length);
    min+=lo;max+=hi;scu+=total;
  }
  const stops=new Set(items.map(i=>i.pickupLocation||pickupLocation)).size;
  return scu+" SCU · "+stops+" pickups · Est. "+min+(max===min?"":"–"+max)+" containers";
}

export function estimatePickups(draft){
  const copy=structuredClone(draft);
  for(const {indices,total} of copy.splits){
    const missing=indices.filter(i=>copy.items[i].quantityScu==null);
    const rest=total-indices.reduce((n,i)=>n+(copy.items[i].quantityScu??0),0);
    if(!Number.isInteger(rest)||rest<missing.length||(!missing.length&&rest))return null;
    missing.forEach((i,j)=>{
      copy.items[i].quantityScu=Math.floor(rest/missing.length)+(j<rest%missing.length?1:0);
    });
  }
  copy.estimated=true;
  return copy;
}

function renderSplits(panel,draft,onApply,onEstimate){
  const summary=document.createElement("strong");
  summary.textContent=splitSummary(draft);
  panel.append(summary);
  const apply=document.createElement("button");
  apply.textContent="Apply "+draft.items.length+" cargo lines";
  apply.onclick=onApply;
  const estimate=document.createElement("button");
  if(onEstimate){
    estimate.type="button";
    estimate.textContent="Plan with estimated pickup amounts";
    estimate.onclick=()=>onEstimate(estimatePickups(draft));
    panel.append(estimate);
  }
  const refresh=()=>{
    apply.disabled=draft.items.some(row=>!Number.isInteger(row.quantityScu)||row.quantityScu<1);
    estimate.disabled=!apply.disabled||!estimatePickups(draft);
  };
  for(const row of draft.items.filter((_,i)=>!draft.splits.some(group=>group.indices.includes(i)))){
    const line=document.createElement("div");
    line.textContent=(row.pickupLocation||draft.pickupLocation)+" → "+row.dropoffLocation+" · "+row.quantityScu+" SCU "+row.commodity;
    panel.append(line);
  }
  for(const {indices,total} of draft.splits){
    const rows=indices.map(index=>draft.items[index]);
    const count=rows.length;
    const title=document.createElement("strong");
    title.textContent=rows[0].commodity+" · "+total+" SCU → "+rows[0].dropoffLocation;
    panel.append(title);
    const inputs=rows.map(row=>{
      const label=document.createElement("label"),input=document.createElement("input");
      label.textContent=(row.pickupLocation||draft.pickupLocation)+" · SCU";
      input.type="number";input.min=1;input.max=total-count+1;
      input.value=row.quantityScu??"";
      label.append(input);panel.append(label);
      return input;
    });
    let auto=count-1;
    inputs.forEach((input,index)=>{
      input.oninput=()=>{
        if(index===auto)auto=inputs.findIndex((other,i)=>i!==index&&!other.value);
        if(auto<0)auto=index===0?count-1:0;
        const values=inputs.filter((_,i)=>i!==auto).map(field=>field.valueAsNumber);
        const rest=total-values.reduce((a,b)=>a+b,0);
        inputs[auto].value=rest>0&&Number.isInteger(rest)?rest:"";
        rows.forEach((row,i)=>row.quantityScu=inputs[i].valueAsNumber||null);
        refresh();
      };
    });
  }
  refresh();
  panel.append(apply);
}

export function bindCapture(catalog, file, applyDraft, allowEstimate=false) {
  const panel = document.querySelector(".capture");
  if (!panel) return clearCapture();
  const img = panel.querySelector("img");
  const status = panel.querySelector("p[role=status]");
  const clear = panel.querySelector("#clear-capture");
  const drop = panel.querySelector(".capture-drop");
  const suggestions = panel.querySelector(".suggestions");
  const details = panel.querySelector("details");
  const update = () => {
    img.parentElement.hidden = clear.hidden = !capture;
    drop.hidden = !!capture;
    details.hidden = !capture?.text;
    suggestions.replaceChildren();
    details.querySelector("pre").textContent = capture?.text || "";
    status.textContent = capture?.message || "";
    if (!capture) return img.removeAttribute("src");
    img.src = capture.url;
    if (!capture.text) return;
    if(!capture.draft&&repairBlocks(suggestions,capture,catalog,applyDraft)){
      status.textContent="Check the highlighted text. Your other deliveries are preserved.";
      return;
    }
    if(capture.draft){
      if(capture.board?.checkAmounts){
        const warning=document.createElement("strong");
        warning.textContent=capture.board.checkAmounts;
        suggestions.append(warning);
      }
      const job=capture,draft=job.draft;
      if(draft.review.length){
        const note=document.createElement("strong");
        note.textContent="Check inferred pickup · "+draft.review.join(", ");
        suggestions.append(note);
      }
      if(draft.splits.length&&!job.applied){
        status.textContent="Star Citizen only shows totals. "+(allowEstimate?"Plan with an even split or enter known SCU per pickup.":"Enter known SCU per pickup.")+" The last amount is calculated.";
        renderSplits(suggestions,draft,()=>applyDraft(job,true),allowEstimate?estimated=>{
          if(!estimated)return;
          job.draft=estimated;
          applyDraft(job,true);
          if(!job.applied)job.draft=draft;
        }:null);
        return;
      }
      for(const row of draft.items){
        const line=document.createElement("div");
        line.textContent=(row.pickupLocation||draft.pickupLocation)+" → "+row.dropoffLocation+" · "+row.quantityScu+" SCU "+row.commodity;
        suggestions.append(line);
      }
      if(!job.applied){
        const apply=document.createElement("button");
        apply.textContent=job.replacePrompt||("Apply "+draft.items.length+" cargo line"+(draft.items.length===1?"":"s"));
        apply.onclick=()=>applyDraft(job,true);
        suggestions.append(apply);
      }
      return;
    }
    const {locations,pickup,dropoff,commodities,scu,rewards} = readContract(capture.objectives||capture.text,catalog);
    const fields=[
      ["pickupLocation",pickup],["itemDropoffLocation",dropoff],
      ["itemCommodity",commodities],["itemQuantityScu",scu],["rewardAuec",rewards],
    ].filter(([,values])=>values.length===1);
    if(fields.length){
      const fill=document.createElement("button");
      fill.textContent="Apply "+fields.length+(fields.length===1?" match":" matches");
      fill.onclick=()=>{
        for(const [name,[value]] of fields){
          const field=[...document.querySelectorAll(`#contract-form [name="${name}"]`)].at(-1);
          if(!field.value || (name==="itemQuantityScu"&&field.value==="1"))field.value=value;
        }
        status.textContent="Check the draft. Existing values were kept except the default quantity.";
      };
      suggestions.append(fill);
    }
    const add = (label,values,name) => {
      if (!values.length) return;
      const line = document.createElement("div");
      line.textContent = label;
      for (const value of values) {
        const button = document.createElement("button");
        button.textContent = value;
        button.onclick = () => {
          const field = [...document.querySelectorAll(`#contract-form [name="${name}"]`)].at(-1);
          field.value = value;
          field.focus();
        };
        line.append(button);
      }
      suggestions.append(line);
    };
    add("Pickup",pickup.length?pickup:locations.filter(v=>!dropoff.includes(v)),"pickupLocation");
    add("Drop-off",dropoff.length?dropoff:locations.filter(v=>!pickup.includes(v)),"itemDropoffLocation");
    add("Cargo",commodities,"itemCommodity");
    add("SCU",scu,"itemQuantityScu");
    add("aUEC",rewards,"rewardAuec");
    if (!suggestions.childElementCount) status.textContent = "No matches. Check the text or paste a closer crop.";
  };
  clear.onclick = () => {clearCapture(); update()};
  img.onclick = () => img.classList.toggle("zoom");
  panel.ondragover = event => event.preventDefault();
  panel.ondrop = event => {event.preventDefault(); scan(event.dataTransfer.files[0])};
  panel.querySelector("input").onchange = e => {scan(e.target.files[0]);e.target.value=""};
  async function scan(blob) {
    if (!blob?.type.startsWith("image/")) return;
    if (capture) URL.revokeObjectURL(capture.url);
    const job = capture = {update,url:URL.createObjectURL(blob),message:"Reading screenshot locally…"};
    img.classList.remove("zoom");
    panel.scrollTop=0;
    window.scrollTo({top:0,behavior:"instant"});
    update();
    try {
      const engine = await (worker ??= startWorker());
      if (capture !== job) return;
      await img.decode();
      const board=await scanBoard(img,engine,job,catalog).catch(()=>null);
      if(capture!==job)return;
      job.text=board?[board.heading,board.reward,board.objectives,board.details].join("\n"):
        (await engine.recognize(new Uint8Array(await blob.arrayBuffer()))).data.text.trim();
      if(capture!==job)return;
      job.board=board;
      job.objectives=board?.objectives;
      job.draft=objectiveDraft(board||{objectives:job.text},catalog);
      job.message=job.text?"Check the recognized values before saving.":"No text found. Try a closer crop.";
      if(job.draft&&!job.draft.splits.length&&applyDraft)applyDraft(job,false);
    } catch {
      job.message = "Scanner unavailable. Use the preview or paste a smaller crop.";
      if (job === capture) worker = undefined;
    }
    if (job === capture) job.update();
  }
  if (file) scan(file);
  if (capture) capture.update = update;
  update();
}

// Rescan amounts only. Keep the saved cargo identities, order and progress.
export function reconcileScan(contract,scan){
  const key=(item,parent)=>JSON.stringify([item.commodity,item.pickupLocation||parent.pickupLocation,item.dropoffLocation]
    .map(v=>String(v||"").trim().toLowerCase().replace(/\s+/g," ")));
  const mismatch={error:"Check the selected contract. Goods, pickups or destinations differ."};
  if(!contract||!scan?.items?.length)return mismatch;
  if(contract.rewardAuec&&scan.rewardAuec&&Number(contract.rewardAuec)!==Number(scan.rewardAuec))
    return {error:"Reward differs. Check the selected contract."};
  const existing=new Map(contract.items.map(i=>[key(i,contract),i]));
  const incoming=new Map(scan.items.map(i=>[key(i,scan),i]));
  if(existing.size!==contract.items.length||incoming.size!==scan.items.length)
    return {error:"Identical cargo lines. Edit quantities manually."};
  if(existing.size!==incoming.size)return {error:"Cargo line count differs. Check the full contract before editing."};
  const items=[];
  for(const [k,old] of existing){
    if(!incoming.has(k))return mismatch;
    const quantityScu=incoming.get(k).quantityScu;
    if(!Number.isSafeInteger(quantityScu)||quantityScu<1)return {error:"Check missing SCU values."};
    if(quantityScu<old.loadedScu)return {error:"Scanned amount is below cargo already loaded."};
    const limit=incoming.get(k).boxLimit;
    const updated={...old,quantityScu};
    if(!scan.limitUnknown&&[1,2,4,8,16,24,32].includes(limit))updated.boxLimit=limit;
    items.push(updated);
  }
  return {items,total:items.reduce((n,i)=>n+i.quantityScu,0)};
}

// Retrying a verification must return to the scanner, not start a loading visit.
export function rescanScreen(sessionId,contractId,afterOffer=false){
  const back=afterOffer?{name:"contract",sessionId}:{name:"load",sessionId,pickupChoice:contractId};
  return {name:"contract",sessionId,contractId,rescan:{afterOffer,back}};
}

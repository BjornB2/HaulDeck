let capture;
let worker;

export function readContract(text, catalog) {
  const clean = value => value.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const contains = (line,value) => clean(value) && (" "+clean(line)+" ").includes(" "+clean(value)+" ");
  const locationsIn = line => catalog.locations.filter(row => contains(line,row.name) || row.aliases.some(alias=>contains(line,alias))).map(row=>row.name);
  const unique = values => [...new Set(values)];
  const locations = locationsIn(text);
  const pickup = [], dropoff = [];
  // A merged OCR line may contain both instructions.
  const instructions = text.split(/\r?\n|(?=\b(?:deliver(?:y)?|collect|retrieve|pick\s*up|drop\s*off)\b)/i);
  for(const line of instructions) {
    if(/\b(?:collect|from|retrieve|pick\s*up)\b/i.test(line)) pickup.push(...locationsIn(line));
    if(/\b(?:deliver(?:y)?|to|drop\s*off)\b/i.test(line)) dropoff.push(...locationsIn(line));
  }
  const commodities = catalog.commodities.filter(value=>contains(text,value));
  const numbers = (source,pattern) => unique([...source.matchAll(pattern)].map(m=>m[1].replace(/[,. ]/g,"")));
  // The denominator is the contract quantity, even after a partial delivery.
  // Prefer objective lines over crate sizes, page controls and other nearby text.
  const amounts = source => numbers(source,/\b(\d+(?:[, ]\d{3})*)\s*SCU\b/gi);
  const delivery = instructions.filter(line=>/\b(?:deliver(?:y)?|drop\s*off)\b/i.test(line)).join("\n");
  const totals = amounts(delivery);
  const progress = numbers(text,/\b[\dOo]+\s*\/\s*(\d+(?:[, ]\d{3})*)\s*SCU\b/gi);
  return {locations,pickup:unique(pickup),dropoff:unique(dropoff),commodities,
    scu:totals.length?totals:progress.length?progress:amounts(text),
    rewards:numbers(text,/\b(\d+(?:[,. ]\d{3})*)\s*a?UEC\b/gi)};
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
    <button type="button" class="compact-button" id="clear-capture" hidden>Clear</button></div>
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

async function startWorker() {
  const {default:Tesseract} = await import("../public/ocr/tesseract.esm.min.js");
  const base = new URL("../public/ocr/",import.meta.url).href;
  const w = await Tesseract.createWorker("eng",1,{
    workerPath:base+"worker.min.js", corePath:base+"tesseract-core-lstm.wasm.js",
    langPath:base.slice(0,-1), workerBlobURL:false, cacheMethod:"none",
  });
  await w.setParameters({tessedit_pageseg_mode:"11"});
  return w;
}

export function bindCapture(catalog, file) {
  const panel = document.querySelector(".capture");
  if (!panel) return clearCapture();
  const img = panel.querySelector("img");
  const status = panel.querySelector("[role=status]");
  const clear = panel.querySelector("button");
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
    const {locations,pickup,dropoff,commodities,scu,rewards} = readContract(capture.text,catalog);
    const fields=[
      ["pickupLocation",pickup],["itemDropoffLocation",dropoff],
      ["itemCommodity",commodities],["itemQuantityScu",scu],["rewardAuec",rewards],
    ].filter(([,values])=>values.length===1);
    if(fields.length){
      const fill=document.createElement("button");
      fill.textContent="Apply "+fields.length+" matches";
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
    add("Pickup",pickup.length?pickup:locations,"pickupLocation");
    add("Drop-off",dropoff.length?dropoff:locations,"itemDropoffLocation");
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
    update();
    try {
      const engine = await (worker ??= startWorker());
      if (capture !== job) return;
      const result = await engine.recognize(new Uint8Array(await blob.arrayBuffer()));
      job.text = result.data.text.trim();
      job.message = job.text ? "Click a match to fill the form. Cargo values apply to the last line. Verify before saving." : "No text found. Try a closer crop.";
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

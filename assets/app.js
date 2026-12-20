import {deck,updateDeck} from "./mfd.js?v=106";
import {assess} from "./assessment.js?v=106";
import {samples} from "./samples.js?v=106";
import {exampleContracts} from "./example.js?v=57";
import {resolveLocation,initLink,openLink,captureState,captureNow} from "./link.js?v=88";
import {updateCrew,openCrew} from "./crew.js?v=51";
import {readBackup} from "./backup.js?v=106";
import {effectiveBeam, ships, capacity, cargo, aboard, assignSections, planHold} from "./hold.js?v=106";
import {visit,activeVisit,loadContract,numberedZones,routeOrigin} from "./stop.js?v=106";
import {mapPanel, bindMap, shipControls, gridPreview, bindPreview} from "./map.js?v=106";
import {homeHero} from "./home.js?v=51";
import { rescanScreen, reconcileScan, clearCapture, capturePanel, bindCapture } from "./capture.js?v=106";
import { freightRows, handIn } from "./freight.js?v=51";
import { getRouteChecklist } from "./route-planner.js?v=51";

const DB_NAME = "hauldeck";
const STORE_NAME = "app";
const DATA_KEY = "data";
const SCHEMA_VERSION = 2;
const CARGO_HINT_KEY = "hauldeck.dismissedCargoElevatorHint";
const DEFAULT_ZONES = ["Left Front", "Right Front", "Left Rear", "Right Rear"];
const ZONE_PALETTE = [
  "#15b8a6",
  "#e7bf45",
  "#4f9cff",
  "#e56b8c",
  "#a78bfa",
  "#f97316",
  "#74c365",
  "#f472b6",
];

const app = document.querySelector("#app");

let state = {
  data: createEmptyData(),
  catalogs: { locations: [], locationOptions: [], locationSystems: new Map(), commodities: [] },
  screen: { name: "home" },
  showArchived: false,
  activeLocation: "",
  dismissedCargoHint: readDismissedCargoHint(),
  undo: null,
};

let telemetry=null, pendingImage=null,lastShip=null,classic=false;
const researching=new URLSearchParams(location.search).has("research");
boot();

document.addEventListener("paste", event => {
  if (!["dashboard","contract"].includes(state.screen.name) || app.querySelector("dialog[open]:not(:has(.scanbox))")) return;
  const image = [...event.clipboardData.files].find(file => file.type.startsWith("image/"));
  if (!image) return;
  event.preventDefault();
  receiveImage(image);
});

function startRescan(id,afterOffer=state.screen.rescan?.afterOffer){
  clearCapture();
  const {sessionId}=state.screen;
  state.screen=rescanScreen(sessionId,id,afterOffer);
  render();
}

async function finishRescan(save=false){
  const {rescan,contractId}=state.screen;
  if(!rescan)return;
  const session=getCurrentSession();
  const target=session.contracts.find(c=>c.id===contractId);
  const correction=save&&reconcileScan(target,rescan.scan);
  if(save&&(!correction?.items||correction.error))return;
  clearCapture();
  state.screen=rescan.back;
  if(!save)return render();
  pushUndo(session);
  const changed=normalizeContract({...target,items:correction.items,updatedAt:new Date().toISOString()});
  const contracts=session.contracts.map(c=>c.id===contractId?changed:c);
  await saveSession(autoAssignZones({...session,contracts,updatedAt:changed.updatedAt}));
}

function applyScan(job,explicit){
  if(state.screen.name!=="contract")return;
  if(job.applied)return;
  const {rescan,contractId}=state.screen;
  if(rescan){
    job.applied=true;
    rescan.scan=structuredClone(job.draft);
    rescan.result=reconcileScan(getCurrentSession().contracts.find(c=>c.id===contractId),rescan.scan);
    rescan.warning=job.board?.checkAmounts|| (job.draft.review?.length?"Verify pickup":"");
    render();
    return;
  }
  const current=collectDraftFromForm();
  const [line]=current.items;
  const blank=current.items.length===1&&!line.id&&!line.commodity&&!line.dropoffLocation&&
    !line.pickupLocation&&line.quantityScu==="1"&&line.boxLimit===32&&!line.assignedZoneId&&
    !current.notes&&!current.contractName&&!current.rank&&!current.issuer&&!current.rewardAuec&&
    (!current.pickupLocation||current.pickupLocation===getCurrentSession().startLocation||current.pickupLocation===job.draft.pickupLocation);
  const unchanged=state.screen.scanSnapshot===JSON.stringify(current);
  const editing=Boolean(state.screen.contractId);
  if(editing||(!blank&&!unchanged)){
    job.replacePrompt=editing?"Open as new contract":"Replace draft";
    job.message=editing?"The saved contract will stay unchanged.":"Your draft has manual changes. Review the scan before replacing it.";
    if(!explicit)return;
    if(!confirm(editing?"Open a new contract from this scan? Unsaved edits will be lost.":"Replace all draft fields and cargo lines with this scan?"))return;
  }
  const scan=job.draft;
  const draft={
    pickupLocation:scan.pickupLocation,contractName:scan.contractName,issuer:scan.issuer,
    rank:scan.rank,rewardAuec:scan.rewardAuec,notes:"",
    items:scan.items.map(item=>({...emptyCargoDraft(),...item})),
  };
  job.applied=true;
  job.message="Draft filled · "+scan.items.reduce((n,i)=>n+i.quantityScu,0)+" SCU · Check before saving.";
  state.screen={name:"contract",sessionId:state.screen.sessionId,preset:draft,limitUnknown:scan.limitUnknown,scanSnapshot:"pending",warning:job.board?.checkAmounts||(scan.review?.length?"Verify pickup":"")};
  render();
  // Compare rendered form values so numeric inputs and select defaults round-trip.
  state.screen.scanSnapshot=JSON.stringify(collectDraftFromForm());
}

function receiveImage(image) {
  if(!classic&&state.screen.scanSnapshot){
    alert("Add or skip the current offer before scanning another one.");
    return;
  }
  const viewer=app.querySelector("dialog[open] .scanbox");
  if(viewer){
    app.querySelector(".app-shell main").append(viewer.querySelector(".capture"));
    const dialog=viewer.closest("dialog");
    dialog.onclose=null;
    dialog.close();
  }
  if(!["dashboard","contract"].includes(state.screen.name)||document.querySelector("dialog[open]")){
    pendingImage=image;
    updateTelemetry();
    return;
  }
  if (state.screen.name === "dashboard") {
    state.screen = {name:"contract",sessionId:state.screen.sessionId};
    render();
    window.scrollTo(0,0);
  }
  pendingImage=null;
  bindCapture(state.catalogs,image,applyScan);
  updateTelemetry();
}

async function boot() {
  try {
    const [data, catalogs] = await Promise.all([loadData(), loadCatalogs()]);
    state = { ...state, data, catalogs };
    extendCatalog(data.extraLocations || [], data.extraCommodities || []);
    render();
    registerServiceWorker();
    initLink({onImage:receiveImage,onCapture:updateTelemetry,onTelemetry:frame=>{
      telemetry=frame?{...frame,location:resolveLocation(frame,state.catalogs.locations)}:null;
      if(frame?.ship)lastShip={name:frame.ship,time:Date.now()};
      if(!frame)lastShip=null;
      const session=getCurrentSession();
      if(!classic&&["dashboard","contract"].includes(state.screen.name)&&session&&
        routeCache.get(session)?.startLocation!==getRouteOrigin(session)&&!document.querySelector("dialog[open]")){
        if(state.screen.name==="contract")state.screen.preset=collectDraftFromForm();
        render();
      }else updateTelemetry();
    }});
  } catch (error) {
    app.innerHTML = `<main class="empty-state danger"><h1>HaulDeck could not start</h1><p>${escapeHtml(error.message)}</p></main>`;
  }
}

function createEmptyData() {
  return {
    schemaVersion: SCHEMA_VERSION,
    sessions: [],
    settings: { theme: "dark", quantityLabel: "SCU" },
  };
}

function createSession() {
  const now = new Date().toISOString();
  return {
    id: createId("session"),
    name: `Hauling Run ${new Date().toLocaleDateString()}`,
    status: "active",
    ship: state.data.settings.ship || "",
    openAccess: ["External","Lift"].includes(ships[state.data.settings.ship]?.[0]),
    spacing: state.data.settings.spacing || "Balanced",
    beam: state.data.settings.beam || "Ship tractor",
    shipCapacityScu: capacity(state.data.settings.ship),
    startLocation: "",
    routeLocation: "",
    createdAt: now,
    updatedAt: now,
    contracts: [],
    zones: createDefaultZones(),
  };
}

function createContract(draft) {
  const now = new Date().toISOString();
  return normalizeContract({
    id: createId("contract"),
    issuer: clean(draft.issuer),
    rank: clean(draft.rank),
    contractName: clean(draft.contractName),
    pickupLocation: draft.pickupLocation.trim(),
    rewardAuec: numberOrUndefined(draft.rewardAuec),
    notes: clean(draft.notes),
    status: "planned",
    createdAt: now,
    updatedAt: now,
    items: draft.items.map(item => createCargoItem(item)),
  });
}

function updateContract(contract, draft) {
  const existingItems = new Map((contract.items ?? []).map((item) => [item.id, item]));
  return normalizeContract({
    ...contract,
    issuer: clean(draft.issuer),
    rank: clean(draft.rank),
    contractName: clean(draft.contractName),
    pickupLocation: draft.pickupLocation.trim(),
    rewardAuec: numberOrUndefined(draft.rewardAuec),
    notes: clean(draft.notes),
    updatedAt: new Date().toISOString(),
    items: draft.items.map((item) => createCargoItem(item, existingItems.get(item.id))),
  });
}

function createCargoItem(draft, existing) {
  const locksZone = existing && existing.loadedScu > 0;
  const selectedZoneId = clean(draft.assignedZoneId);
  const assignedZoneIds = locksZone
    ? getItemZoneIds(existing)
    : existing && selectedZoneId === existing.assignedZoneId
      ? getItemZoneIds(existing)
      : selectedZoneId ? [selectedZoneId] : [];
  return normalizeCargoItem({
    id: draft.id || existing?.id || createId("item"),
    pickupLocation: draft.pickupLocation?.trim() || "",
    commodity: draft.commodity.trim(),
    dropoffLocation: draft.dropoffLocation.trim(),
    quantityScu: Number(draft.quantityScu),
    boxLimit: Number(draft.boxLimit)||32,
    loadedScu: existing?.loadedScu ?? 0,
    unloadedScu: existing?.unloadedScu ?? 0,
    assignedZoneId: assignedZoneIds[0],
    assignedZoneIds,
  });
}

function normalizeData(data) {
  const base = { ...createEmptyData(), ...(data ?? {}) };
  return {
    ...base,
    schemaVersion: SCHEMA_VERSION,
    sessions: (base.sessions ?? []).map((session) => autoAssignZones({
      ...session,
      shipCapacityScu: Math.max(0, Math.floor(Number(session.shipCapacityScu) || 0)),
      startLocation: String(session.startLocation ?? session.currentLocation ?? "").trim(),
      routeLocation: String(session.routeLocation ?? "").trim(),
      zones: normalizeZones(session.zones),
      contracts: (session.contracts ?? []).map(normalizeContract),
    }, { touch: false })),
  };
}

function normalizeContract(contract) {
  const items = Array.isArray(contract.items) && contract.items.length
    ? contract.items.map(normalizeCargoItem)
    : [normalizeCargoItem({
        id: contract.itemId ?? createId("item"),
        commodity: contract.commodity ?? "",
        dropoffLocation: contract.dropoffLocation ?? "",
        quantityScu: contract.quantityScu ?? 1,
        loadedScu: contract.loadedScu ?? 0,
        unloadedScu: contract.unloadedScu ?? 0,
        assignedZoneId: contract.assignedZoneId,
      })];

  const quantityScu = items.reduce((total, item) => total + item.quantityScu, 0);
  const loadedScu = items.reduce((total, item) => total + item.loadedScu, 0);
  const unloadedScu = items.reduce((total, item) => total + item.unloadedScu, 0);
  const normalized = { ...contract, items, quantityScu, loadedScu, unloadedScu };
  return { ...normalized, status: deriveStatus(normalized) };
}

function normalizeCargoItem(item) {
  const quantityScu = clamp(Number(item.quantityScu), 1);
  const loadedScu = clamp(Number(item.loadedScu), 0, quantityScu);
  const unloadedScu = clamp(Number(item.unloadedScu), 0, loadedScu);
  const assignedZoneIds = normalizeZoneIds(item.assignedZoneIds ?? item.assignedZoneId);
  return {
    id: item.id || createId("item"),
    pickupLocation: String(item.pickupLocation || "").trim(),
    boxLimit: Number(item.boxLimit)||32,
    commodity: String(item.commodity ?? "").trim(),
    dropoffLocation: String(item.dropoffLocation ?? "").trim(),
    quantityScu,
    loadedScu,
    unloadedScu,
    assignedZoneId: assignedZoneIds[0],
    assignedZoneIds,
  };
}

function deriveStatus(contract) {
  if (contract.status === "cancelled") return "cancelled";
  if (contract.items.length && contract.items.every((item) => item.unloadedScu >= item.quantityScu)) return "delivered";
  if (contract.items.some((item) => item.unloadedScu > 0)) return "partial_unloaded";
  if (contract.items.length && contract.items.every((item) => item.loadedScu >= item.quantityScu)) return "loaded";
  if (contract.items.some((item) => item.loadedScu > 0)) return "partial_loaded";
  return "planned";
}

function validateDraft(draft) {
  const errors = [];
  if (!draft.pickupLocation.trim()) errors.push("Pickup location is required.");
  if (!draft.items.length) errors.push("Add at least one cargo line.");
  draft.items.forEach((item, index) => {
    const label = `Line ${index + 1}`;
    if (!item.dropoffLocation.trim()) errors.push(`${label}: drop-off location is required.`);
    if (!item.commodity.trim()) errors.push(`${label}: commodity is required.`);
    if (!Number.isFinite(Number(item.quantityScu)) || Number(item.quantityScu) <= 0) {
      errors.push(`${label}: quantity must be greater than zero.`);
    }
  });
  if (draft.rewardAuec && Number(draft.rewardAuec) < 0) errors.push("Reward must be positive.");
  return errors;
}

function render() {
  const session = getCurrentSession();
  if(session?.ship&&session.zones.length>1)
    session.zones=numberedZones(session,routeFor(session),state.screen.name==="load"?state.screen.pickupChoice:"");
  app.innerHTML = `
    <div class="app-shell">
      ${renderTopbar(session)}
      <main class="screen-${state.screen.name}"><div id="telemetry"></div>${renderScreen(session)}</main>
      <dialog id="hd-menu">
        <h2>Flight tools</h2>
        <button data-export>Download backup</button>
        <button data-import>Import runs</button><input type="file" accept=".json" hidden id="backup-file">
        <small>Import adds copies of your runs. Existing runs are kept.</small>
        <a href="https://github.com/BjornB2/HaulDeck/releases/download/link-v2.4.0/HaulDeck-Link-Windows-x64.exe" target="_blank" rel="noopener">Download Windows Link ↗</a>
        <button data-close>Close</button>
      </dialog>
      <dialog id="catalog-dialog">
        <form class="form-grid">
          <h3 class="wide">Add to local catalog</h3>
          <label class="wide">Name<input required name="entry" maxlength="100" autocomplete="off"></label>
          <label class="wide">System<select name="system"><option>Nyx</option><option>Stanton</option><option>Pyro</option></select></label>
          <button type="button">Cancel</button><button class="primary">Save</button>
        </form>
      </dialog>
    </div>
  `;
  bindEvents();
  updateTelemetry();
  updateCrew(session);
  if(pendingImage && session && state.screen.name==="dashboard" && !document.querySelector("dialog[open]")) {
    const file=pendingImage;pendingImage=null;receiveImage(file);return;
  }
  if (app.querySelector(".hold")) {
    if(state.screen.name==="load")bindMap(session,routeFor(session),getActionLocation(),state.screen.pickupChoice);
    else bindPreview(session,routeFor(session));
  }
  bindCapture(state.catalogs,null,applyScan);
  const enabled=!classic&&state.screen.name!=="zones";
  document.body.classList.toggle("deck-open",enabled);
  const toggle=app.querySelector("[data-deck]");
  toggle.onclick=()=>{
    classic=false;
    if(state.screen.name==="contract")state.screen.preset=collectDraftFromForm();
    if(state.screen.name==="zones")state.screen.name="dashboard";
    render();
  };
  if(enabled){
    for(const d of app.querySelectorAll(".app-shell > dialog"))app.append(d);
    deck({app,state,session,screen:state.screen,location:session?getRouteOrigin(session):"",routeFor,paint:render,classic:()=>{classic=true},
      navigate:(name,sessionId,contractId)=>{
        if(name==="home"||sessionId!==state.screen.sessionId)state.activeLocation="";
        state.screen={name,sessionId,contractId}; render()
      },
      telemetry:()=>telemetry,signals,quantum,setting:changeSetting,start:setStartLocation,arrive:goToActions,
      startRescan,finishRescan,draft:collectDraftFromForm,validate:validateDraft,candidate:trial,save:saveContract,clear:clearCapture,
      optimize:refineRoute,unload:i=>maxProgress(session.contracts.find(c=>c.items.includes(i)).id,i.id,"unload"),
      research:researching&&session?()=>samples(session):null});
  }
}

function renderTopbar(session) {
  return `
    <header class="topbar">
      <button class="ghost icon-button" data-nav="home" aria-label="Home">HD</button>
      <div>
        <p class="eyebrow">HaulDeck 2.3 · SC 5.0</p>
        <h1>${escapeHtml(session?.name ?? "Cargo runs")}</h1>
      </div>
      <nav class="deck-tools"><button data-deck>MFD</button>
        ${state.screen.name==="dashboard"?`<button class="ghost" data-crew>Crew</button>`:""}
        <button class="ghost" data-link>Link</button><button class="ghost" data-menu>Tools</button>
      </nav>
    </header>
  `;
}

function renderScreen(session) {
  if (state.screen.name === "home") return renderHome();
  if (!session) return `<section class="empty-state"><h1>Session not found</h1><button class="primary" data-nav="home">Back home</button></section>`;
  if (state.screen.name === "dashboard") return renderDashboard(session);
  if (state.screen.name === "contract") return renderContractForm(session) + capturePanel();
  if (state.screen.name === "load") return renderLoadMode(session);
  if (state.screen.name === "zones") return renderZones(session);
  return "";
}

function renderHome() {
  const sessions = state.data.sessions.filter((session) => state.showArchived || session.status === "active");
  return `
    ${homeHero()}
    <button data-demo class="secondary">Explore an Ironclad run · 3 pickups → 3 deliveries</button>
    ${earnings(state.data.sessions)}
    <section class="toolbar">
      <label class="toggle"><input type="checkbox" data-action="toggle-archived" ${state.showArchived ? "checked" : ""}><span>Show archived</span></label>
    </section>
    ${sessions.length ? `<section class="stack">${sessions.map(renderSessionCard).join("")}</section>` : `
      <section class="empty-state"><h2>No hauling runs yet</h2><p>Create a run when you start stacking contracts.</p></section>
    `}
  `;
}

function renderSessionCard(session) {
  return `
    <article class="card session-card">
      <div>
        <p class="eyebrow">${session.status}</p>
        <h3>${escapeHtml(session.name)}</h3>
        <p class="muted">${session.contracts.length} contracts · ${allCargo(session).length} cargo lines · Updated ${new Date(session.updatedAt).toLocaleString()}</p>
      </div>
      <div class="button-row">
        <button class="primary" data-nav="dashboard" data-session-id="${session.id}">Open</button>
        <button class="danger-button" data-action="delete-session" data-session-id="${session.id}">Delete</button>
      </div>
    </article>
  `;
}

function renderDashboard(session) {
  const active = session.contracts.filter((contract) => contract.status !== "cancelled");
  const cargo = allCargo(session).filter(({ contract }) => contract.status !== "cancelled");
  const visibleContracts = getVisibleContractsForCurrentLocation(session);
  const activeContracts = visibleContracts.filter((contract) => !isCompletedContract(contract));
  const completedContracts = visibleContracts.filter(isCompletedContract);
  const totalScu = cargo.reduce((total, row) => total + row.item.quantityScu, 0);
  const loadedScu = cargo.reduce((total, row) => total + row.item.loadedScu, 0);
  const unloadedScu = cargo.reduce((total, row) => total + row.item.unloadedScu, 0);
  const totalReward = active.reduce((total, contract) => total + (contract.rewardAuec ?? 0), 0);
  const destinations = new Set(cargo.map((row) => row.item.dropoffLocation)).size;
  const stops=routeFor(session);
  const warnings = getWarnings(session,stops);
  return `
    ${stops.length?`<section class="flight-status"><div><p class="eyebrow">${session.routeLocation===stops[0].name?"Current stop":"Travel to"} · ${stops[0].statusLabel} · ${stops[0].workScu} SCU</p><h2>${escapeHtml(stops[0].name)}</h2></div>
    <div><small>${aboard(session)} SCU aboard · ${stops.length} stops</small><small>${totalScu?Math.round(unloadedScu/totalScu*100):0}% delivered</small></div>
    ${session.routeLocation && session.routeLocation!==stops[0].name ? `<button data-depart class="secondary">${session.departure?"Cancel timer":"Start flight timer"}</button>`:""}
    <button class="primary" data-action="go-actions" data-location="${escapeAttribute(stops[0].name)}">I am here now</button></section>`:""}
    <div class="flight-grid"><section class="card form-card">
      ${shipControls(session)}
      <label>Hauling run name<input value="${escapeAttribute(session.name)}" data-action="rename-session" data-session-id="${session.id}"></label>
      ${renderStartLocationField(session)}
      <div class="field-group" style="${session.ship?"display:none":""}">
        <label for="ship-capacity">Ship max SCU</label>
        <input id="ship-capacity" value="${escapeAttribute(session.shipCapacityScu || "")}" inputmode="numeric" data-action="ship-capacity" data-session-id="${session.id}" placeholder="Optional" aria-describedby="ship-capacity-hint">
        <span id="ship-capacity-hint" class="field-hint">Keep a safety margin: combo contracts and container sizes may not pack perfectly.</span>
      </div>
      <div class="contract-actions">
        <button class="primary" data-nav="contract" data-session-id="${session.id}">Add contract</button>
        <button type="button" class="secondary" data-capture-now>Capture now</button>
      </div>
      <small data-capture-status role="status" hidden></small>
      <span class="paste-tip">Or paste a screenshot here with Ctrl + V</span>
      ${session.ship?'<button class="secondary" data-grid>View cargo grid ↓</button>':`<button class="secondary full-width deck-secondary-action" data-nav="zones" data-session-id="${session.id}">Zones</button>`}
    </section>
    ${renderRouteChecklist(session) || (activeContracts.length?'<section class="empty-state"><h2>Check cargo capacity</h2><p>No feasible next stop was found.</p></section>':'<section class="empty-state"><h2>No pending stops</h2><p>Add a contract to plan your next trip.</p></section>')}</div>
    ${gridPreview(session,stops)}
    <section class="summary-grid">
      ${summary("Contracts", active.length)}
      ${summary("Lines", cargo.length)}
      ${summary("Total", `${totalScu} SCU`)}
      ${summary("Loaded", `${loadedScu} SCU`)}
      ${summary("Stops", destinations)}
      ${summary("Reward", `${totalReward.toLocaleString()} aUEC`)}
    </section>
    ${renderWarnings(warnings)}
    ${earnings([session])}
    ${session.log?.length?`<details class="card"><summary>Stop history · ${session.log.length}</summary>${session.log.slice().reverse().map(v=>`<p>${escapeHtml(v.name)} · ${new Date(v.time).toLocaleString()} · ${v.aboard} SCU aboard</p>`).join("")}</details>`:""}
    ${session.contracts.length ? `<h3 class="section-title">Contracts</h3>` : ""}
    ${activeContracts.length ? `<section class="stack">${activeContracts.map((contract) => renderContractCard(session, contract)).join("")}</section>` : session.contracts.length ? `
      <section class="empty-state compact-empty"><h2>No active contracts</h2><p>Completed contracts are tucked away below.</p></section>
    ` : `
      <section class="empty-state"><h2>No contracts in this run</h2><p>Add the first contract after accepting it in-game.</p></section>
    `}
    ${completedContracts.length ? `
      <details class="card completed-contracts">
        <summary>Completed contracts · ${completedContracts.length}</summary>
        <section class="stack">${completedContracts.map((contract) => renderContractCard(session, contract)).join("")}</section>
      </details>
    ` : ""}
    <section class="card form-card run-management-card">
      <div class="button-row">
        <button class="secondary" data-action="toggle-archive" data-session-id="${session.id}">${session.status === "active" ? "Archive run" : "Restore run"}</button>
        <button class="danger-button" data-action="delete-session" data-session-id="${session.id}">Delete run</button>
      </div>
      <button class="secondary full-width" data-action="copy-debug-export">Copy debug export</button>
      <button class="secondary full-width" data-action="refresh-app-cache">Refresh app cache</button>
    </section>
  `;
}

function renderStartLocationField(session) {
  const locations = getSessionLocations(session);
  return `
    <div class="current-location-card">
      ${selectField("Start location", "", session.startLocation, locations, "Select route start", "current-location", { sessionId: session.id })}
      ${session.startLocation ? `<button class="secondary" data-action="clear-current-location" data-session-id="${session.id}">Clear</button>` : ""}
    </div>
  `;
}

function renderContractCard(session, contract) {
  const destinations = [...new Set(contract.items.map((item) => item.dropoffLocation))];
  return `
    <article class="card contract ${contract.status}">
      <div class="card-header">
        <div>
          <p class="eyebrow">${escapeHtml(unique(contract.items.map(item => item.pickupLocation || contract.pickupLocation)).join(", "))} → ${destinations.map(escapeHtml).join(", ")}</p>
          <p class="muted">${[contract.issuer, contract.rank].filter(Boolean).map(escapeHtml).join(" · ")}</p>
          <h3>${escapeHtml(contract.contractName || `${contract.items.length} cargo line${contract.items.length === 1 ? "" : "s"}`)}</h3>
        </div>
        <span class="pill">${contract.quantityScu} SCU</span>
      </div>
      <div class="cargo-lines">
        ${contract.items.map((item) => `
          <div class="cargo-line-summary">
            <span><strong>${escapeHtml(item.commodity)}</strong><br>${item.pickupLocation ? escapeHtml(item.pickupLocation) + " → " : ""}${escapeHtml(item.dropoffLocation)}</span>
            <span>${item.quantityScu} SCU<br><span class="muted">${item.loadedScu}/${item.quantityScu} loaded</span></span>
            <span>${renderZonePills(session, item, "mini")}</span>
          </div>
        `).join("")}
      </div>
      <div class="meta-grid">
        <span>Loaded <strong>${contract.loadedScu}/${contract.quantityScu}</strong></span>
        <span>Unloaded <strong>${contract.unloadedScu}/${contract.quantityScu}</strong></span>
        <span>Status <strong>${contract.status.replaceAll("_", " ")}</strong></span>
        <span>Lines <strong>${contract.items.length}</strong></span>
      </div>
      ${contract.notes ? `<p class="muted">${escapeHtml(contract.notes)}</p>` : ""}
      <div class="button-row">
        <button class="secondary" data-nav="contract" data-session-id="${session.id}" data-contract-id="${contract.id}">Edit</button>
        <button class="secondary" data-action="duplicate-contract" data-session-id="${session.id}" data-contract-id="${contract.id}">Duplicate</button>
        <button class="danger-button" data-action="delete-contract" data-session-id="${session.id}" data-contract-id="${contract.id}">Delete</button>
      </div>
    </article>
  `;
}

function renderContractForm(session) {
  const contract = state.screen.contractId ? session.contracts.find((item) => item.id === state.screen.contractId) : null;
  const preset = state.screen.preset ?? {};
  const draft = {
    issuer: preset.issuer ?? contract?.issuer ?? "",
    rank: preset.rank ?? contract?.rank ?? "",
    contractName: preset.contractName ?? contract?.contractName ?? "",
    pickupLocation: preset.pickupLocation ?? contract?.pickupLocation ?? session.startLocation ?? "",
    rewardAuec: preset.rewardAuec ?? contract?.rewardAuec ?? "",
    notes: preset.notes ?? contract?.notes ?? "",
    items: (preset.items ?? contract?.items ?? [emptyCargoDraft()]).map((item) => ({ ...item })),
  };
  return `
    <section class="card form-card">
      <div class="card-header"><div><p class="eyebrow">${contract ? "Edit contract" : "New contract"}</p><h2>${contract ? "Tune the details" : "Add cargo"}</h2></div></div>
      <div id="form-errors"></div>
      <form id="contract-form" class="form-grid" data-session-id="${session.id}" data-contract-id="${contract?.id ?? ""}">
        ${field("Pickup", "pickupLocation", draft.pickupLocation, "locations")}
        ${field("Reward aUEC", "rewardAuec", draft.rewardAuec, "", "text", "0", "Optional", "", "numeric")}
        ${field("Contract name/reference", "contractName", draft.contractName, "", "text", "", "Optional", "wide")}
        <details class="wide" ${draft.issuer || draft.rank ? "open" : ""}>
          <summary>Contract board · optional</summary>
          ${field("Faction / issuer", "issuer", draft.issuer)}
          ${field("Guild rank required", "rank", draft.rank)}
        </details>
        <label class="wide">Notes<textarea name="notes" rows="3" placeholder="Optional">${escapeHtml(draft.notes)}</textarea></label>
        <section class="wide cargo-lines-editor">
          <div class="card-header">
            <div>
              <p class="eyebrow">Cargo lines</p>
              <h3>Commodities and destinations</h3>
              <p class="muted">Add as many cargo lines as this contract contains. Each line uses the main pickup unless overridden.</p>
            </div>
          </div>
          ${draft.items.map((item, index) => renderCargoLineEditor(session, item, index, draft.items.length)).join("")}
          <button class="secondary add-line-button" type="button" data-action="add-cargo-line" aria-label="Add cargo line" title="Add cargo line">+</button>
        </section>
      </form>
      <div id="advice" role="status"></div>
      <button type="button" class="secondary" data-advice>Check fit &amp; route impact</button>
      <div class="button-row sticky-actions">
        <button class="secondary" data-nav="dashboard" data-session-id="${session.id}">Cancel</button>
        <button class="primary" data-action="save-contract" data-session-id="${session.id}" data-contract-id="${contract?.id ?? ""}">Save contract</button>
      </div>
    </section>
  `;
}

const routeCache=new WeakMap();
function routeFor(session) {
  const startLocation=getRouteOrigin(session);
  const forceStartStop=state.screen.name==="load"||!session.pinnedStop;
  const old=routeCache.get(session);
  if(old && old.forceStartStop===forceStartStop && old.startLocation===startLocation)return old.stops;
  const stops=getRouteChecklist(session,{startLocation,zoneName,getLocationSystem,travel:travelHistory(),forceStartStop});
  routeCache.set(session,{startLocation,stops,forceStartStop});
  return stops;
}
function renderRouteChecklist(session) {
  const stops=routeFor(session);
  if (!stops.length) return "";
  const showSystems = new Set(stops.map((stop) => getLocationSystem(stop.name)).filter(Boolean)).size > 1;

  return `
    <section class="card destinations-card">
      <div class="card-header">
        <div>
          <p class="eyebrow">Route</p>
          <h2>Stop plan</h2>
          <details class="eta"><summary>~${Math.ceil(stops.reduce((n,v)=>n+v.estimate,0)/60)} min · ${stops.filter(v=>v.measured).length} timed legs</summary>
          <small>Uses your recorded departures and arrivals. Unknown legs assume 5 min locally or 15 min across systems. Adds 2 min per stop plus 2 seconds per SCU handled.</small></details>
        </div>
        <button data-optimize class="compact-button">Optimize</button>
        <span class="pill">${stops.length} stop${stops.length === 1 ? "" : "s"}</span>
      </div>
      <div class="destination-list">
        ${stops.map((stop) => `
          <article class="destination-row ${stop.overCapacity ? "over-capacity" : ""}">
            <div class="stop-number">${stop.sequence}</div>
            <div>
              <button class="link-button destination-link" data-action="set-current-location" data-location="${escapeAttribute(stop.name)}">Travel to ${escapeHtml(formatRouteLocation(stop.name, showSystems))}</button>
              <p class="muted">${stop.statusLabel} · ${stop.lines} line${stop.lines === 1 ? "" : "s"} · ${stop.commodities.map(escapeHtml).join(", ")}</p>
              ${stop.zones.length ? `<p class="muted">Zones: ${stop.zones.map(escapeHtml).join(", ")}</p>` : ""}
              ${stop.note ? `<p class="dependency-note">${escapeHtml(stop.note)}</p>` : ""}
            </div>
            <div class="destination-metrics">
              ${stop.unloadScu ? `<span>${stop.loadScu?"1 · ":""}Unload ${stop.unloadScu} SCU</span>` : ""}
              ${stop.loadScu ? `<span>${stop.unloadScu?"2 · ":""}Load ${stop.loadScu} SCU</span>` : ""}
              <span>On board after: ${stop.onboardAfterScu} SCU</span>
              ${stop.zoneLimit ? `<span>Zone slots aboard: ${stop.onboardDestinationsAfter}/${stop.zoneLimit}</span>` : ""}
              ${stop.capacityScu ? `<span class="${stop.overCapacity ? "capacity-danger" : "capacity-ok"}">Max ${stop.capacityScu}</span>` : ""}
            </div>
            <button class="pin-stop compact-button" data-pin="${escapeAttribute(stop.name)}">${session.pinnedStop===stop.name?"Unpin": "Make next"}</button>
            <button class="primary full-width destination-action" data-action="go-actions" data-location="${escapeAttribute(stop.name)}">I am here now</button>
          </article>
        `).join("")}
      </div>
    </section>
  `;
}

function renderCargoLineEditor(session, item, index, itemCount) {
  const zoneLocked = item.loadedScu > 0;
  return `
    <article class="cargo-line-editor" data-item-index="${index}">
      <div class="card-header">
        <p class="eyebrow">Line ${index + 1}</p>
        <button class="danger-button" type="button" data-action="remove-cargo-line" data-item-index="${index}" ${itemCount <= 1 ? "disabled" : ""}>Remove</button>
      </div>
      <input type="hidden" name="itemId" value="${escapeAttribute(item.id ?? "")}">
      <details class="wide" ${item.pickupLocation ? "open" : ""}><summary>Different pickup</summary>
        ${selectField("Pickup override", "itemPickup", item.pickupLocation, state.catalogs.locationOptions, "Use main pickup")}
      </details>
      ${field("Drop-off", "itemDropoffLocation", item.dropoffLocation, "locations")}
      ${field("Commodity", "itemCommodity", item.commodity, "commodities")}
      ${field("Quantity SCU", "itemQuantityScu", item.quantityScu ?? 1, "", "text", "1", "", "", "numeric")}
      <label>Largest crate<select name="boxLimit">${[32,24,16,8,4,2,1].map(n=>`<option value="${n}" ${n===(item.boxLimit||32)?"selected":""}>${n} SCU${n===32?" · Auto":""}</option>`).join("")}</select></label>
      <label style="${session.ship?"display:none":""}">Zone<select name="itemAssignedZoneId" ${zoneLocked ? "disabled" : ""}>
        <option value="">Auto assign</option>
        ${session.zones.map((zone) => `<option value="${zone.id}" ${zone.id === item.assignedZoneId ? "selected" : ""}>${escapeHtml(zone.name)}</option>`).join("")}
      </select>${zoneLocked ? `<input type="hidden" name="itemAssignedZoneId" value="${escapeAttribute(item.assignedZoneId ?? "")}">` : ""}</label>
    </article>
  `;
}

function renderLoadMode(session) {
  return renderActionsMode(session);
}

function renderActionsMode(session) {
  const actionLocation = getActionLocation();
  const canUndo = state.undo?.session?.id === session.id;
  const stops=routeFor(session);
  const work=activeVisit(session,stops,actionLocation,state.screen.pickupChoice);
  const c=work.contract;
  const name=row=>row.contractName||"Contract "+(session.contracts.indexOf(row)+1);
  const ramp=work.physical?.ramp;
  const risks=work.physical?.risks.get(c);
  const picker=work.remaining>1?`<div class="pickup-picker">
    <label>${work.combined?"Switch to a single contract":"Load per contract"}<select data-action="pick-contract">
      ${work.queue.map((row,i)=>`<option value="${escapeAttribute(row.id)}" ${row===c?"selected":""}>${i+1} · ${i===0&&ramp?"Recommended · ":""}${escapeHtml(name(row))}${row.rewardAuec?" · "+escapeHtml(row.rewardAuec)+" aUEC":""}</option>`).join("")}
      ${work.combined?'<option selected value="*">All contracts together</option>':""}
    </select></label>
    ${risks?`<small class="pickup-warning" role="alert">Loading this first may block ${escapeHtml([...risks].join(", "))}.${c!==work.queue[0]?" Start with "+escapeHtml(name(work.queue[0]))+".":" Check access before loading."}</small>`:""}
    ${work.conflicts.length?`<small class="pickup-warning">Load separately · Multiple contracts contain ${escapeHtml(work.conflicts.join(", "))}.</small>`:
      work.combined?"":`<button class="secondary full-width" data-action="combine-load">Load all at once · ${work.stopScu} SCU</button><small>Distinct goods · Check elevator capacity in-game.</small>`}
    </div>`:"";
  const header=work.phase==="load"?picker+`<header class="contract-load"><p class="eyebrow">${work.combined?"Load all at once":"Load contract"} · ${work.loadScu} SCU</p>
    <h3>${work.combined?work.remaining+" contracts together":escapeHtml(name(c))}</h3>
    <small>${work.combined?work.queue.map(row=>escapeHtml(name(row))).join(" · "):[c.issuer,c.rewardAuec?c.rewardAuec+" aUEC":"",work.remaining>1?(work.remaining-1)+" more here":"Last at this stop"].filter(Boolean).map(escapeHtml).join(" · ")}</small>
    ${ramp?'<small>Load in order · Deepest first, toward the ramp</small>':""}</header>`:"";
  const done=work.phase==="load"?`<button class="primary full-width contract-done" data-action="load-contract" data-contract-id="${work.combined?"*":escapeAttribute(c.id)}">✓ Done · ${work.loadScu} SCU loaded</button>`:"";
  const hasUnload=state.screen.hadUnload||work.unloadScu>0;
  const hasLoad=state.screen.hadLoad||work.loadScu>0;
  const unloading=work.phase==="unload";
  const rows=unloading?getUnloadRows(session):getLoadRows(session).filter(r=>work.loads.has(r.item.id));
  const owners=new Map(rows.map(({item,contract})=>[item.id,contract]));
  const button=(item,amount)=>{
    if(!unloading)return "";
    const label="Unloaded";
    return `<button class="task-check" data-action="max-${work.phase}" data-contract-id="${escapeAttribute(owners.get(item.id).id)}" data-item-id="${escapeAttribute(item.id)}" aria-label="${label} ${amount} SCU · ${escapeAttribute(item.commodity)}">✓ ${label}</button>`;
  };
  const freight=unloading?renderFreight(session,actionLocation):"";
  const tip=unloading?"":renderCargoElevatorHint();
  const zones=new Map();
  if(unloading)for(const {item} of rows){
    const key=getItemZoneIds(item).join("|");
    zones.set(key,(zones.get(key)||0)+1);
  }
  const extras=[...zones].filter(([,n])=>n>1).map(([key,n])=>
    `<details><summary>Bulk unload · ${n} lines</summary>
      <button class="secondary full-width" data-action="max-unload-zone" data-zone-id="${escapeAttribute(key)}">✓ Unloaded all ${n} lines · ${escapeHtml(key.split("|").map(id=>zoneName(session,id)).join(", "))}</button></details>`
  ).join("")+(freight||tip?`<details><summary>${freight?"Freight elevator · accepted amounts":"Cargo elevator tip"}</summary>${freight||tip}</details>`:"");
  const manual=()=>`<section class="card manifest">${header}${rows.map(({item,contract})=>{
    const amount=unloading?item.loadedScu-item.unloadedScu:work.loads.get(item.id);
    return `<div class="task-line"><div>${escapeHtml(item.commodity)} · ${amount} SCU
      <small>${unloading?"From "+escapeHtml(item.pickupLocation||contract.pickupLocation):"Deliver to "+escapeHtml(item.dropoffLocation)}</small>
      ${renderZonePills(session,item)}</div>${button(item,amount)}</div>`;
  }).join("")}${done}${extras}</section>`;
  return `
    <section class="mode-header">
      <h2>${escapeHtml(actionLocation || "Choose a stop")}</h2>
      <div class="visit-steps" data-phase="${work.phase}">
      ${hasUnload?`<span aria-current="${unloading?"step":"false"}">1 · Unload ${unloading?work.unloadScu+" SCU":"✓"}</span>`:""}
      ${hasLoad?`<span aria-current="${work.phase==="load"?"step":"false"}">${hasUnload?2:1} · Load ${unloading?"· Finish unloading first":work.phase==="blocked"?"· No space":work.loadScu?(work.stopScu??work.loadScu)+" SCU here":"✓"}</span>`:""}
      </div>
      <div class="button-row">
        ${canUndo ? `<button class="secondary" data-action="undo-progress">Undo</button>` : ""}
        <button class="${work.phase==="done"?"primary":"secondary"}" data-nav="dashboard" data-session-id="${session.id}">${work.phase==="done"?"Continue to route":"Back to route"}</button>
      </div>
    </section>
    ${work.phase==="done"?'<h3>Visit complete</h3>':work.phase==="blocked"?'<h3>No space for this pickup. Check the hold layout.</h3>':
      session.ship?mapPanel(session,stops,actionLocation,{button,extras,header,done,work}):manual()}
  `;
}

function renderCargoElevatorHint() {
  if (state.dismissedCargoHint) return "";
  return `
    <aside class="cargo-elevator-popup" role="status">
      <button class="ghost compact-button hint-close" data-action="dismiss-cargo-hint" aria-label="Dismiss cargo elevator hint">&times;</button>
      <p class="eyebrow">Cargo elevator</p>
      <p>Combine contracts only when their goods are distinct. Check elevator capacity before moving the crates.</p>
    </aside>
  `;
}

function renderZones(session) {
  const cargo = allCargo(session);
  return `
    <section class="mode-header"><div><p class="eyebrow">Zones</p><h2>Keep destination stacks separate.</h2></div><button class="secondary" data-nav="dashboard" data-session-id="${session.id}">Done</button></section>
    <section class="toolbar"><button class="primary" data-action="auto-assign" data-session-id="${session.id}">Auto assign</button></section>
    <section class="stack">
      ${session.zones.map((zone) => `
        <article class="card form-card zone-settings-card" style="--zone-color: ${escapeAttribute(zone.color)};">
          <div class="zone-settings-row">
            <span class="zone-swatch large" style="--zone-color: ${escapeAttribute(zone.color)};"></span>
            <label>Zone name<input value="${escapeAttribute(zone.name)}" data-action="rename-zone" data-zone-id="${zone.id}"></label>
          </div>
        </article>
      `).join("")}
    </section>
    <section class="stack">
      <h3 class="section-title">Cargo line assignments</h3>
      ${cargo.map(({ contract, item }) => `
        <article class="card assignment-card">
          <div>
            <p class="eyebrow">${escapeHtml(item.dropoffLocation)}</p>
            <h3>${escapeHtml(item.commodity)}</h3>
            <p class="muted">${escapeHtml(item.pickupLocation || contract.pickupLocation)}</p>
            <div class="assignment-zone-current">Current ${renderZonePills(session, item, "mini")}</div>
          </div>
          <select data-action="assign-zone" data-contract-id="${contract.id}" data-item-id="${item.id}" ${item.loadedScu > 0 ? "disabled" : ""}>
            <option value="">Unassigned</option>
            ${session.zones.map((zone) => `<option value="${zone.id}" ${zone.id === item.assignedZoneId ? "selected" : ""}>${escapeHtml(zone.name)}</option>`).join("")}
          </select>
        </article>
      `).join("")}
    </section>
  `;
}

let lastCheck;
function bindEvents() {
  bindCatalog();
  bindTools();
  app.querySelector("[data-grid]")?.addEventListener("click",()=>app.querySelector(".grid-preview, .hold").scrollIntoView({behavior:"smooth"}));
  app.querySelectorAll("[data-setting]").forEach(el=>el.onchange=()=>changeSetting(el.dataset.setting,el.value));
  app.querySelector(".grid-preview, .hold")?.addEventListener("click",event=>{
    if(event.target.closest("[data-flip]"))changeSetting("reverse",!getCurrentSession().reverse);
  });
  app.querySelectorAll("[data-pin]").forEach(el=>el.onclick=()=>changeSetting("pinnedStop",el.dataset.pin===getCurrentSession().pinnedStop?"":el.dataset.pin));
  const freight = app.querySelector("#freight");
  if (freight) {
    const amounts = () => [...freight.querySelectorAll("input")].map(input => input.valueAsNumber);
    freight.oninput = () => {
      const total = amounts().reduce((a,b) => a+b, 0);
      freight.querySelector("button").disabled = !total || !freight.checkValidity();
      freight.querySelector("output").textContent = total || 0;
    };
    freight.onsubmit = async event => {
      event.preventDefault();
      const session = getCurrentSession();
      const contracts = handIn(session, getActionLocation(), amounts()).map(normalizeContract);
      freight.querySelector("button").disabled = true;
      pushUndo(session);
      await saveSession({ ...session, contracts, updatedAt: new Date().toISOString() });
    };
  }
  app.querySelectorAll("[data-nav]").forEach((element) => {
    element.addEventListener("click", () => {
      const name = element.dataset.nav;
      const sessionId = element.dataset.sessionId;
      const contractId = element.dataset.contractId;
      if(name==="home" || sessionId!==state.screen.sessionId){state.activeLocation="";}
      state.screen = name === "home" ? { name } : { name, sessionId, contractId: contractId || undefined };
      render();
      if (name === "contract") window.scrollTo({ top: 0, behavior: "instant" });
    });
  });

  app.querySelectorAll("[data-action]").forEach((element) => {
    const action = element.dataset.action;
    if(action==="pick-contract"||action==="combine-load"){
      element.addEventListener(action==="pick-contract"?"change":"click",()=>{
        state.screen.pickupChoice=action==="pick-contract"?element.value:"*";
        render();
      });
    }
    if (action === "new-session") element.addEventListener("click", createNewSession);
    if (action === "toggle-archived") element.addEventListener("change", (event) => {
      state.showArchived = event.currentTarget.checked;
      render();
    });
    if (action === "delete-session") element.addEventListener("click", () => deleteSession(element.dataset.sessionId));
    if (action === "toggle-archive") element.addEventListener("click", () => toggleArchive(element.dataset.sessionId));
    if (action === "rename-session") element.addEventListener("change", (event) => renameSession(element.dataset.sessionId, event.currentTarget.value));
    if (action === "ship-capacity") element.addEventListener("change", (event) => updateShipCapacity(element.dataset.sessionId, event.currentTarget.value));

    if (action === "ship-capacity") element.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        updateShipCapacity(element.dataset.sessionId, event.currentTarget.value);
      }
    });
    if (action === "save-contract") element.addEventListener("click", () => saveContract(element.dataset.sessionId, element.dataset.contractId));
    if (action === "duplicate-contract") element.addEventListener("click", () => duplicateContract(element.dataset.sessionId, element.dataset.contractId));
    if (action === "delete-contract") element.addEventListener("click", () => deleteContract(element.dataset.sessionId, element.dataset.contractId));
    if (action === "add-cargo-line") element.addEventListener("click", addCargoLine);
    if (action === "remove-cargo-line") element.addEventListener("click", () => removeCargoLine(Number(element.dataset.itemIndex)));
    if (action === "max-unload-zone") element.addEventListener("click", () => maxUnloadZone(element.dataset.zoneId));
    if (action==="load-contract" || action==="max-unload") element.addEventListener("click", event => {
      // The next line can move under the pointer after the DOM is replaced.
      if(event.detail>0){
        const {timeStamp,clientX,clientY}=event;
        if(lastCheck && timeStamp-lastCheck.timeStamp<400 &&
          Math.hypot(clientX-lastCheck.clientX,clientY-lastCheck.clientY)<8)return;
        lastCheck={timeStamp,clientX,clientY};
      }
      if(action==="load-contract"){
        const session=getCurrentSession();
        const next=loadContract(session,routeFor(session),getActionLocation(),element.dataset.contractId,state.screen.pickupChoice);
        if(!next)return;
        element.disabled=true;
        const updatedAt=new Date().toISOString();
        if(next.log?.at(-1)?.name===getActionLocation())next.log=[...next.log.slice(0,-1),{...next.log.at(-1),loadedHere:true}];
        next.contracts=next.contracts.map((c,i)=>c!==session.contracts[i]?normalizeContract({...c,updatedAt}):c);
        pushUndo(session);
        state.screen.pickupChoice="";
        return saveSession({...next,updatedAt});
      }
      maxProgress(element.dataset.contractId,element.dataset.itemId,action.slice(4));
    });
    if (action === "current-location") element.addEventListener("change", (event) => {
      setStartLocation(element.dataset.sessionId, event.currentTarget.value);
    });
    if (action === "current-location") element.addEventListener("blur", (event) => {
      setStartLocation(element.dataset.sessionId, event.currentTarget.value, false);
    });
    if (action === "current-location") element.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        setStartLocation(element.dataset.sessionId, event.currentTarget.value);
      }
    });
    if (action === "clear-current-location") element.addEventListener("click", () => {
      setStartLocation(element.dataset.sessionId, "");
      state.activeLocation = "";
    });
    if (action === "set-current-location") element.addEventListener("click", () => {
      setActiveLocation(element.dataset.location);
    });
    if (action === "go-actions") element.addEventListener("click", () => {
      goToActions(element.dataset.location);
    });
    if (action === "auto-assign") element.addEventListener("click", () => saveSession(autoAssignZones(getCurrentSession())));
    if (action === "rename-zone") element.addEventListener("change", (event) => renameZone(element.dataset.zoneId, event.currentTarget.value));
    if (action === "assign-zone") element.addEventListener("change", (event) => assignZone(element.dataset.contractId, element.dataset.itemId, event.currentTarget.value));
    if (action === "dismiss-cargo-hint") element.addEventListener("click", dismissCargoHint);
    if (action === "undo-progress") element.addEventListener("click", undoProgress);
    if (action === "copy-debug-export") element.addEventListener("click", copyDebugExport);
    if (action === "refresh-app-cache") element.addEventListener("click", refreshAppCache);
  });

}

function dismissCargoHint() {
  state.dismissedCargoHint = true;
  try {
    localStorage.setItem(CARGO_HINT_KEY, "true");
  } catch {
    // Ignore private browsing/storage failures; the hint can reappear next load.
  }
  render();
}

async function refreshAppCache() {
  if (!confirm("Refresh the app cache? Your hauling runs stay saved.")) return;
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter(key => /^hauldeck-v\d+$/.test(key)).map((key) => caches.delete(key)));
    }
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.filter(r => r.scope === new URL("./", location.href).href).map((registration) => registration.unregister()));
    }
  } finally {
    window.location.replace(`${window.location.pathname}?refresh=${Date.now()}`);
  }
}

async function copyDebugExport() {
  const session = getCurrentSession();
  if (!session) return;
  const exportData = createDebugExport(session);
  const text = JSON.stringify(exportData, null, 2);
  try {
    await navigator.clipboard.writeText(text);
    alert("Debug export copied. You can paste it into the chat.");
  } catch {
    window.prompt("Copy this debug export and paste it into the chat.", text);
  }
}

function createDebugExport(session) {
  const routeOrigin = getRouteOrigin(session);
  return {
    app: "HaulDeck",
    exportType: "debug-run",
    exportedAt: new Date().toISOString(),
    appVersion: "hauldeck-2.4.23",
    routeOrigin,
    activeLocation: state.activeLocation,
    routePlan: routeFor(session),
    session,
  };
}

async function createNewSession() {
  state.activeLocation="";
  const session = createSession();
  await persist({ ...state.data, sessions: [session, ...state.data.sessions] });
  state.screen = { name: "dashboard", sessionId: session.id };
  render();
}

function plannedAmount(s,id) {
  const stops=routeFor(s);
  return visit(s,stops,getActionLocation()||stops[0]?.name).loads.get(id)||0;
}

async function changeSetting(key,value) {
  const old=getCurrentSession();
  let s={...old,[key]:value,updatedAt:new Date().toISOString()};
  if(key==="ship"){
    if(aboard(old) && !confirm("Cargo is already aboard. Estimate its position using this profile?")) return render();
    s.beam=effectiveBeam(s);
    if(value==="Origin 400i")s.packing="Largest first";
    s.estimated=!!aboard(old);
    s.pins=[];
    s.reverse=false;
    s.openAccess=["Lift","External"].includes(ships[value]?.[0]);
    s.shipCapacityScu=capacity(value)||old.manualCapacity||0;
    if(!old.ship) {
      s.manualCapacity=old.shipCapacityScu;
      s.manualZones=old.zones;
      s.manualAssignments=Object.fromEntries(cargo(old).map(i=>[i.id,getItemZoneIds(i)]));
    }
    s.zones=value?[]:s.manualZones||createDefaultZones();
    if(!value) s.contracts=s.contracts.map(c=>({...c,items:c.items.map(item=>{
      const ids=s.manualAssignments?.[item.id]||[];
      return {...item,assignedZoneIds:ids,assignedZoneId:ids[0]};
    })}));
  }
  if(["ship","spacing","beam"].includes(key)) state.data.settings[key]=value;
  state.undo=null;
  await saveSession(s);
}

async function saveSession(session) {
  const phase=app.querySelector(".visit-steps")?.dataset.phase;
  const complete=session.contracts.some(c=>c.status==="delivered") && session.contracts.every(isCompletedContract);
  session={...session,completedAt:complete?session.completedAt||Date.now():null};
  if(session.ship) {
    session=assignSections(session,ZONE_PALETTE);
    session.pins=aboard(session)?planHold(session,routeFor(session)).boxes.filter(b=>b.phase==="loaded"):[];
    if(!aboard(session))session.estimated=false;
  }
  await persist({ ...state.data, sessions: state.data.sessions.map((item) => item.id === session.id ? normalizeSession(session) : item) });
  render();
  if(phase && phase!==app.querySelector(".visit-steps")?.dataset.phase)window.scrollTo(0,0);
}

async function deleteSession(sessionId) {
  if (!confirm("Delete this hauling session? This cannot be undone.")) return;
  await persist({ ...state.data, sessions: state.data.sessions.filter((session) => session.id !== sessionId) });
  state.screen = { name: "home" };
  render();
}

async function toggleArchive(sessionId) {
  const session = state.data.sessions.find((item) => item.id === sessionId);
  if (!session) return;
  const now = new Date().toISOString();
  await saveSession({
    ...session,
    status: session.status === "active" ? "archived" : "active",
    archivedAt: session.status === "active" ? now : undefined,
    updatedAt: now,
  });
}

async function renameSession(sessionId, name) {
  const session = state.data.sessions.find((item) => item.id === sessionId);
  if (!session || !name.trim()) return;
  await saveSession({ ...session, name: name.trim(), updatedAt: new Date().toISOString() });
}

async function updateShipCapacity(sessionId, value) {
  const session = state.data.sessions.find((item) => item.id === sessionId);
  if (!session) return;
  const shipCapacityScu = Math.max(0, Math.floor(Number(value) || 0));
  await saveSession({ ...session, shipCapacityScu, updatedAt: new Date().toISOString() });
}

async function setStartLocation(sessionId, value, shouldRender = true) {
  const session = state.data.sessions.find((item) => item.id === sessionId);
  if (!session) return;
  const startLocation = value.trim();
  if (session.startLocation === startLocation) return;
  await persist({
    ...state.data,
    sessions: state.data.sessions.map((item) => item.id === session.id
      ? normalizeSession({ ...item, startLocation, updatedAt: new Date().toISOString() })
      : item),
  });
  if (shouldRender) render();
}

async function goToActions(location) {
  const session = getCurrentSession();
  const nextLocation = location.trim();
  if (!session || !nextLocation) return;
  const log=[...(session.log||[])];
  if(log.at(-1)?.name!==nextLocation)log.push({name:nextLocation,time:Date.now(),aboard:aboard(session),departure:session.departure});
  state.undo=null;
  state.activeLocation = nextLocation;
  state.screen = { name: "load", sessionId: session.id };
  const arrived=autoAssignZonesForLocation({ ...session, log, departure:null, pinnedStop:session.pinnedStop===nextLocation?"":session.pinnedStop, routeLocation: nextLocation }, nextLocation);
  const first=routeFor(arrived)[0];
  state.screen.hadUnload=getUnloadRows(arrived).length>0;
  state.screen.hadLoad=first?.name===nextLocation&&first.loadScu>0;
  await saveSession(arrived);
  window.scrollTo({ top: 0, behavior: "instant" });
}

function addCargoLine() {
  const draft = collectDraftFromForm();
  const previous = draft.items[draft.items.length - 1] ?? emptyCargoDraft();
  draft.items.push({ ...emptyCargoDraft(), dropoffLocation: previous.dropoffLocation });
  state.screen = { ...state.screen, preset: draft };
  render();
}

function removeCargoLine(index) {
  const draft = collectDraftFromForm();
  if (draft.items.length <= 1) return;
  draft.items.splice(index, 1);
  state.screen = { ...state.screen, preset: draft };
  render();
}

async function saveContract(sessionId, contractId) {
  if(state.screen.rescan)return;
  const errorsElement = app.querySelector("#form-errors");
  const session = state.data.sessions.find((item) => item.id === sessionId);
  if (!session) return;

  const draft = collectDraftFromForm();
  const errors = validateDraft(draft);
  if (errors.length) {
    errorsElement.innerHTML = `<div class="notice danger"><span>Fix</span><p>${escapeHtml(errors.join(" "))}</p></div>`;
    return;
  }

  const {candidate,contract}=trial(session,draft);
  const contracts=candidate.contracts;
  if(classic){
    const comparison=assess(candidate,routeFor(candidate),new Set(contract.items.map(i=>i.id)));
    if(!confirm(comparison.status+" · "+contract.quantityScu+" SCU. Save to HaulDeck?"))return;
  }
  const again=!!state.screen.scanSnapshot&&!contractId&&!classic;
  clearCapture();

  await saveSession(autoAssignZones({ ...session, contracts, updatedAt: new Date().toISOString() }));
  if(again)return startRescan(contract.id,true);
  state.screen = {name:"dashboard",sessionId};
  render();
}

async function duplicateContract(sessionId, contractId) {
  const session = state.data.sessions.find((item) => item.id === sessionId);
  const contract = session?.contracts.find((item) => item.id === contractId);
  if (!session || !contract) return;
  state.screen = {
    name: "contract",
    sessionId,
    preset: { ...contract, items: contract.items.map((item) => ({ ...item, id: "" })) },
  };
  render();
}

async function deleteContract(sessionId, contractId) {
  if (!confirm("Delete this contract?")) return;
  const session = state.data.sessions.find((item) => item.id === sessionId);
  if (!session) return;
  await saveSession({
    ...session,
    contracts: session.contracts.filter((contract) => contract.id !== contractId),
    updatedAt: new Date().toISOString(),
  });
}

async function setProgress(contractId, itemId, mode, value) {
  const session = getCurrentSession();
  if (!session) return;
  const current=session.contracts.find(c=>c.id===contractId)?.items.find(i=>i.id===itemId);
  if(!current)return;
  if(mode==="load" && value-current.loadedScu>plannedAmount(session,itemId))
    return alert("Check the pickup amount and finish unloading here first.");
  if(mode==="unload" && current.dropoffLocation!==getActionLocation())return;
  const contracts = session.contracts.map((contract) => {
    if (contract.id !== contractId) return contract;
    return normalizeContract({
      ...contract,
      items: contract.items.map((item) => {
        if (item.id !== itemId) return item;
        const patch = mode === "load" ? { loadedScu: value } : { unloadedScu: value };
        return normalizeCargoItem({ ...item, ...patch });
      }),
      updatedAt: new Date().toISOString(),
    });
  });
  const nextSession = { ...session, contracts, updatedAt: new Date().toISOString() };
  if(session.ship && mode==="load") {
    const delta=aboard(nextSession)-aboard(session);
    if(delta>0){
      const plan=planHold(session,routeFor(session));
      const available=plan.boxes.filter(b=>b.id===itemId && b.phase==="next");
      if(delta>available.reduce((n,b)=>n+b.size,0)) {
        alert("This exceeds the planned pickup. Unload first or check the current stop and free space.");
        return;
      }
      let left=delta;
      nextSession.pins=[...plan.boxes.filter(b=>b.phase==="loaded")];
      for(const b of available) if(b.size<=left){nextSession.pins.push({...b,phase:"loaded"});left-=b.size}
    }
  }
  pushUndo(session);
  await saveSession(nextSession);
}

function maxProgress(contractId, itemId, mode) {
  const row = findCargoLine(contractId, itemId);
  if (!row) return;
  const s=getCurrentSession();
  const max=mode==="load"?row.item.loadedScu+plannedAmount(s,itemId):row.item.quantityScu;
  setProgress(contractId, itemId, mode, mode === "load" ? max : row.item.loadedScu);
}

async function maxUnloadZone(zoneId) {
  const session = getCurrentSession();
  const actionLocation = getActionLocation();
  if (!session || !actionLocation) return;
  pushUndo(session);
  const normalizedZoneKey = zoneId || "";
  const contracts = session.contracts.map((contract) => normalizeContract({
    ...contract,
    items: contract.items.map((item) => {
      const itemZoneKey = getItemZoneIds(item).join("|");
      if (item.dropoffLocation !== actionLocation || itemZoneKey !== normalizedZoneKey || item.loadedScu <= item.unloadedScu) return item;
      return { ...item, unloadedScu: item.loadedScu };
    }),
    updatedAt: new Date().toISOString(),
  }));
  const nextSession = { ...session, contracts, updatedAt: new Date().toISOString() };
  await saveSession(nextSession);
}

async function undoProgress() {
  const snapshot = state.undo?.session;
  if (!snapshot) return;
  state.screen.pickupChoice=state.undo.pickupChoice;
  state.undo = null;
  state.activeLocation = snapshot.routeLocation || state.activeLocation;
  await saveSession(snapshot);
}

function pushUndo(session) {
  state.undo = {
    pickupChoice:state.screen.pickupChoice,
    session: structuredClone(session),
    createdAt: new Date().toISOString(),
  };
}

async function renameZone(zoneId, name) {
  const session = getCurrentSession();
  if (!session || !name.trim()) return;
  await saveSession({
    ...session,
    zones: session.zones.map((zone) => zone.id === zoneId ? { ...zone, name: name.trim() } : zone),
    updatedAt: new Date().toISOString(),
  });
}

async function assignZone(contractId, itemId, zoneId) {
  const session = getCurrentSession();
  if (!session) return;
  const assignedZoneIds = zoneId ? [zoneId] : [];
  await saveSession({
    ...session,
    contracts: session.contracts.map((contract) => contract.id === contractId ? normalizeContract({
      ...contract,
      items: contract.items.map((item) => {
        if (item.id !== itemId || item.loadedScu > 0) return item;
        return { ...item, assignedZoneId: assignedZoneIds[0], assignedZoneIds };
      }),
    }) : contract),
    updatedAt: new Date().toISOString(),
  });
}

function autoAssignZones(session, options = {}) {
  if (session.ship) return assignSections(session,ZONE_PALETTE);
  const { touch = true } = options;
  const destinationZoneLoads = new Map();
  const zoneAssignments = new Map();
  const onboardZoneIdsByDestination = new Map();
  const usedZones = new Set();
  const targetScu = getZoneTargetScu(session);
  const contracts = session.contracts;
  const plannedZoneIdsByItem = new Map();
  const availableZones = session.zones.filter((zone) => !usedZones.has(zone.id));

  contracts.forEach((contract) => {
    contract.items.forEach((item) => {
      const isActiveCargo = contract.status !== "cancelled" && item.unloadedScu < item.quantityScu;
      if (!isActiveCargo) return;
      if (item.loadedScu > 0) {
        addItemZoneLoads(destinationZoneLoads, zoneAssignments, onboardZoneIdsByDestination, item, item.loadedScu - item.unloadedScu, targetScu);
      }
    });
  });

  groupAssignableItems(contracts, (contract, item) =>
    contract.status !== "cancelled" &&
    item.unloadedScu < item.quantityScu &&
    item.loadedScu <= 0
  ).forEach((group) => {
    const zoneIds = chooseZonesForDestination(destinationZoneLoads, zoneAssignments, availableZones, group.destination, group.scu, targetScu, group.preferredZoneIds, onboardZoneIdsByDestination);
    group.items.forEach((item) => plannedZoneIdsByItem.set(item.id, zoneIds));
  });

  const assignedContracts = contracts.map((contract) => normalizeContract({
    ...contract,
    items: contract.items.map((item) => {
      const zoneIds = plannedZoneIdsByItem.get(item.id);
      return zoneIds?.length ? { ...item, assignedZoneId: zoneIds[0], assignedZoneIds: zoneIds } : item;
    }),
  }));
  return { ...session, contracts: assignedContracts, updatedAt: touch ? new Date().toISOString() : session.updatedAt };
}

function autoAssignZonesForLocation(session, location) {
  if (session.ship) return assignSections(session,ZONE_PALETTE);
  const destinationZoneLoads = new Map();
  const zoneAssignments = new Map();
  const onboardZoneIdsByDestination = new Map();
  const usedZones = new Set();
  const targetScu = getZoneTargetScu(session);
  const activeContracts = session.contracts.filter((contract) => contract.status !== "cancelled");

  activeContracts.forEach((contract) => {
    contract.items.forEach((item) => {
      const unloadsHereFirst = item.dropoffLocation === location && item.loadedScu > item.unloadedScu;
      const isOnboard = item.loadedScu > item.unloadedScu && !unloadsHereFirst;
      if (!isOnboard) return;
      getItemZoneIds(item).forEach((zoneId) => usedZones.add(zoneId));
      addItemZoneLoads(destinationZoneLoads, zoneAssignments, onboardZoneIdsByDestination, item, item.loadedScu - item.unloadedScu, targetScu);
    });
  });

  const availableZones = session.zones.filter((zone) => !usedZones.has(zone.id));
  const plannedZoneIdsByItem = new Map();
  groupAssignableItems(activeContracts, (contract, item) =>
    (item.pickupLocation || contract.pickupLocation) === location &&
    item.loadedScu < item.quantityScu &&
    item.loadedScu <= 0
  ).forEach((group) => {
    const zoneIds = chooseZonesForDestination(destinationZoneLoads, zoneAssignments, availableZones, group.destination, group.scu, targetScu, group.preferredZoneIds, onboardZoneIdsByDestination);
    group.items.forEach((item) => plannedZoneIdsByItem.set(item.id, zoneIds));
  });

  const contracts = session.contracts.map((contract) => {
    if (contract.status === "cancelled") return contract;
    return normalizeContract({
      ...contract,
      items: contract.items.map((item) => {
        if (item.loadedScu >= item.quantityScu) return item;
        if (item.loadedScu > 0) return item;
        const zoneIds = plannedZoneIdsByItem.get(item.id) ?? [];
        return zoneIds.length ? { ...item, assignedZoneId: zoneIds[0], assignedZoneIds: zoneIds } : item;
      }),
    });
  });

  return { ...session, contracts, updatedAt: new Date().toISOString() };
}

function groupAssignableItems(contracts, predicate) {
  const groups = new Map();
  contracts.forEach((contract) => {
    contract.items.forEach((item) => {
      if (!predicate(contract, item)) return;
      const group = groups.get(item.dropoffLocation) ?? {
        destination: item.dropoffLocation,
        items: [],
        scu: 0,
        preferredZoneIds: [],
      };
      group.items.push(item);
      group.scu += getRemainingItemScu(item);
      group.preferredZoneIds = unique([...group.preferredZoneIds, ...getItemZoneIds(item)]);
      groups.set(item.dropoffLocation, group);
    });
  });
  return [...groups.values()];
}

function chooseZonesForDestination(destinationZoneLoads, zoneAssignments, availableZones, destination, scu, targetScu, preferredZoneIds = [], onboardZoneIdsByDestination = new Map()) {
  const zoneLoads = destinationZoneLoads.get(destination) ?? new Map();
  const selected = [];
  let remainingScu = scu;
  const onboardZoneIds = onboardZoneIdsByDestination.get(destination) ?? [];
  const onboardZones = unique([...preferredZoneIds.filter((zoneId) => onboardZoneIds.includes(zoneId)), ...onboardZoneIds]);

  if (onboardZones.length) {
    selected.push(...onboardZones);
    remainingScu = placeScuInZones(destinationZoneLoads, zoneAssignments, destination, onboardZones, remainingScu, targetScu);
  }

  const existingDestinationZones = [...zoneLoads.keys()].filter((zoneId) => zoneAssignments.get(zoneId) === destination);
  if (existingDestinationZones.length) {
    selected.push(...existingDestinationZones);
    remainingScu = placeScuInZones(destinationZoneLoads, zoneAssignments, destination, existingDestinationZones, remainingScu, targetScu);
  }

  const reusableZones = preferredZoneIds.filter((zoneId) => !zoneAssignments.has(zoneId));

  reusableZones.forEach((zoneId) => {
    if (remainingScu <= 0) return;
    const placedScu = targetScu > 0 ? Math.min(remainingScu, targetScu) : remainingScu;
    addZoneLoad(destinationZoneLoads, zoneAssignments, destination, zoneId, placedScu);
    selected.push(zoneId);
    remainingScu -= placedScu;
  });

  while (remainingScu > 0) {
    const nextZone = takeAvailableZone(availableZones, zoneAssignments, destination, preferredZoneIds);
    if (!nextZone) break;
    const placedScu = targetScu > 0 ? Math.min(remainingScu, targetScu) : remainingScu;
    addZoneLoad(destinationZoneLoads, zoneAssignments, destination, nextZone, placedScu);
    selected.push(nextZone);
    remainingScu -= placedScu;
  }

  if (remainingScu > 0 && existingDestinationZones.length) {
    addZoneLoad(destinationZoneLoads, zoneAssignments, destination, existingDestinationZones[0], remainingScu);
    selected.push(existingDestinationZones[0]);
  }

  return unique(selected);
}

function placeScuInZones(destinationZoneLoads, zoneAssignments, destination, zoneIds, scu, targetScu) {
  let remainingScu = scu;
  zoneIds.forEach((zoneId) => {
    if (remainingScu <= 0) return;
    const zoneLoads = destinationZoneLoads.get(destination) ?? new Map();
    const usedScu = zoneLoads.get(zoneId) ?? 0;
    const roomScu = targetScu > 0 ? Math.max(0, targetScu - usedScu) : remainingScu;
    if (roomScu <= 0) return;
    const placedScu = Math.min(remainingScu, roomScu);
    addZoneLoad(destinationZoneLoads, zoneAssignments, destination, zoneId, placedScu);
    remainingScu -= placedScu;
  });
  return remainingScu;
}

function addDestinationZone(map, destination, zoneId) {
  const zoneIds = map.get(destination) ?? [];
  if (!zoneIds.includes(zoneId)) zoneIds.push(zoneId);
  map.set(destination, zoneIds);
}

function addItemZoneLoads(destinationZoneLoads, zoneAssignments, onboardZoneIdsByDestination, item, scu, targetScu) {
  let remainingScu = Math.max(0, scu);
  const zoneIds = getItemZoneIds(item);
  if (zoneIds.length > 1) {
    zoneIds.forEach((zoneId) => addDestinationZone(onboardZoneIdsByDestination, item.dropoffLocation, zoneId));
  }
  zoneIds.forEach((zoneId) => {
    if (remainingScu <= 0) {
      addZoneLoad(destinationZoneLoads, zoneAssignments, item.dropoffLocation, zoneId, 0);
      return;
    }
    const placedScu = targetScu > 0 ? Math.min(remainingScu, targetScu) : remainingScu;
    addZoneLoad(destinationZoneLoads, zoneAssignments, item.dropoffLocation, zoneId, placedScu);
    remainingScu -= placedScu;
  });
}

function takeAvailableZone(availableZones, zoneAssignments, destination, preferredZoneIds = []) {
  const preferredIndex = availableZones.findIndex((zone) => preferredZoneIds.includes(zone.id) && !zoneAssignments.has(zone.id));
  if (preferredIndex >= 0) return availableZones.splice(preferredIndex, 1)[0].id;
  const index = availableZones.findIndex((zone) => !zoneAssignments.has(zone.id));
  return index >= 0 ? availableZones.splice(index, 1)[0].id : "";
}

function addZoneLoad(destinationZoneLoads, zoneAssignments, destination, zoneId, scu) {
  if (!zoneId) return;
  const zoneLoads = destinationZoneLoads.get(destination) ?? new Map();
  zoneLoads.set(zoneId, (zoneLoads.get(zoneId) ?? 0) + scu);
  destinationZoneLoads.set(destination, zoneLoads);
  zoneAssignments.set(zoneId, destination);
}

function getRemainingItemScu(item) {
  return Math.max(0, item.quantityScu - item.unloadedScu);
}

function getZoneTargetScu(session) {
  const capacity = Math.max(0, Math.floor(Number(session.shipCapacityScu) || 0));
  const zones = Math.max(0, session.zones?.length ?? 0);
  if (!capacity || !zones) return 0;
  return capacity / zones;
}

function getWarnings(session,stops=routeFor(session)) {
  const warnings = [];
  const cargo = allCargo(session).filter(({ contract }) => contract.status !== "cancelled");
  if(stops.reduce((n,stop)=>n+stop.unloadScu,0)<cargo.reduce((n,r)=>n+r.item.quantityScu-r.item.unloadedScu,0))
    warnings.push({level:"warning",message:"Incomplete route. Check the ship, zones and remaining cargo."});
  const unassigned = cargo.filter((row) => !getItemZoneIds(row.item).length);
  if (unassigned.length) warnings.push({ level: "warning", message: `${unassigned.length} cargo line${unassigned.length === 1 ? "" : "s"} have unassigned cargo.` });
  const zoneLimitedStops = stops.filter((stop) => stop.zoneLimited);
  if (zoneLimitedStops.length) warnings.push({ level: "info", message: `Route adjusted for ${session.zones.length} cargo zones. Add one more cargo zone for further optimized routing for this trip.` });
  return warnings;
}

function renderWarnings(warnings) {
  if (!warnings.length) return "";
  return `<section class="stack">${warnings.map((warning) => `<article class="notice ${warning.level}"><span>${warning.level}</span><p>${escapeHtml(warning.message)}</p></article>`).join("")}</section>`;
}

async function loadCatalogs() {
  try {
    const [locations, commodities] = await Promise.all([
      fetch("./public/data/locations.json?v=67").then((response) => response.json()),
      fetch("./public/data/commodities.json?v=70").then((response) => response.json()),
    ]);
    const normalizedLocations = normalizeLocationCatalog(locations);
    return {
      locations: normalizedLocations,
      locationOptions: getLocationOptions(normalizedLocations),
      locationSystems: getLocationSystems(normalizedLocations),
      commodities: commodities.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
    };
  } catch {
    return { locations: [], locationOptions: [], locationSystems: new Map(), commodities: [] };
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function loadData() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(DATA_KEY);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {db.close();resolve(normalizeData(request.result))};
  });
}

async function persist(data) {
  const normalized=normalizeData(data);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(normalized, DATA_KEY);
    transaction.oncomplete = () => {state.data=normalized;db.close();resolve()};
    transaction.onerror = () => reject(transaction.error);
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && ["https:","http:"].includes(location.protocol)) {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  }
}

function collectDraftFromForm() {
  const form = app.querySelector("#contract-form");
  if (!form) return { pickupLocation: "", items: [emptyCargoDraft()] };
  const rows = [...form.querySelectorAll(".cargo-line-editor")];
  return {
    pickupLocation: form.elements.pickupLocation?.value ?? "",
    rewardAuec: form.elements.rewardAuec?.value ?? "",
    issuer: form.elements.issuer.value,
    rank: form.elements.rank.value,
    contractName: form.elements.contractName?.value ?? "",
    notes: form.elements.notes?.value ?? "",
    items: rows.map((row) => ({
      id: row.querySelector('[name="itemId"]')?.value ?? "",
      pickupLocation: row.querySelector('[name="itemPickup"]').value,
      dropoffLocation: row.querySelector('[name="itemDropoffLocation"]')?.value ?? "",
      commodity: row.querySelector('[name="itemCommodity"]')?.value ?? "",
      boxLimit: Number(row.querySelector('[name="boxLimit"]')?.value)||32,
      quantityScu: row.querySelector('[name="itemQuantityScu"]')?.value ?? "1",
      assignedZoneId: row.querySelector('[name="itemAssignedZoneId"]')?.value ?? "",
    })),
  };
}

function normalizeLocationCatalog(locations) {
  return locations
    .map((location) => typeof location === "string"
      ? { name: location, system: "Stanton", aliases: [] }
      : { name: location.name, system: location.system || "", aliases: location.aliases ?? [] })
    .filter((location) => location.name)
    .sort((a, b) => a.system.localeCompare(b.system) || a.name.localeCompare(b.name));
}

function getLocationOptions(locations) {
  return locations
    .map((location) => location.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function getLocationSystems(locations) {
  const systems = new Map();
  locations.forEach((location) => {
    systems.set(location.name.toLowerCase(), location.system);
    location.aliases?.forEach((alias) => systems.set(alias.toLowerCase(), location.system));
  });
  return systems;
}

function getLocationSystem(location) {
  return state.catalogs.locationSystems.get(String(location ?? "").toLowerCase()) ?? "";
}

function formatRouteLocation(location, showSystem = false) {
  const system = getLocationSystem(location);
  return showSystem && system ? `${location} (${system})` : location;
}

function field(label, name, value, list = "", type = "text", min = "", placeholder = "", className = "", inputmode = "") {
  if (list === "locations") return selectField(label, name, value, state.catalogs.locationOptions, "Select location", "", {}, className);
  if (list === "commodities") return selectField(label, name, value, state.catalogs.commodities, "Select commodity", "", {}, className);
  return `<label class="${className}">${label}<input name="${name}" type="${type}" ${inputmode ? `inputmode="${inputmode}"` : ""} ${min ? `min="${min}"` : ""} ${list ? `list="${list}"` : ""} placeholder="${placeholder}" value="${escapeAttribute(value ?? "")}" autocomplete="off"></label>`;
}

function selectField(label, name, value, options, placeholder = "Select", action = "", dataset = {}, className = "") {
  const valueString = String(value ?? "");
  const normalizedOptions = [...new Set([...options, valueString].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  const dataAttributes = [
    action ? `data-action="${escapeAttribute(action)}"` : "",
    dataset.sessionId ? `data-session-id="${escapeAttribute(dataset.sessionId)}"` : "",
  ].filter(Boolean).join(" ");
  return `
    <div class="catalog-field ${className}"><label>${label}
      <select data-catalog="${name === 'itemCommodity' ? 'commodity' : 'location'}" ${name ? `name="${escapeAttribute(name)}"` : ""} ${dataAttributes}>
        <option value="">${escapeHtml(placeholder)}</option>
        ${normalizedOptions.map((option) => `<option value="${escapeAttribute(option)}" ${option === valueString ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}
      </select>
    </label>
    <button class="catalog-add" type="button">+ Add missing ${name === 'itemCommodity' ? 'commodity' : 'location'}</button></div>
  `;
}

function summary(label, value) {
  return `<article><span>${label}</span><strong>${value}</strong></article>`;
}

function getCurrentSession() {
  return state.screen.sessionId ? state.data.sessions.find((session) => session.id === state.screen.sessionId) : null;
}

function setActiveLocation(value, shouldRender = true) {
  const nextLocation = value.trim();
  if (state.activeLocation === nextLocation) return;
  state.activeLocation = nextLocation;
  if (shouldRender) render();
}

function getSessionLocations(session) {
  const locations = new Set();
  session.contracts.forEach((contract) => {
    if (contract.pickupLocation) locations.add(contract.pickupLocation);
    contract.items.forEach((item) => {
      if (item.pickupLocation) locations.add(item.pickupLocation);
      if (item.dropoffLocation) locations.add(item.dropoffLocation);
    });
  });
  state.catalogs.locationOptions.forEach((location) => locations.add(location));
  return [...locations].sort();
}

function getLoadRows(session) {
  const actionLocation = getActionLocation();
  return allCargo(session).filter(({ contract, item }) =>
    contract.status !== "cancelled" &&
    item.loadedScu < item.quantityScu &&
    (!actionLocation || (item.pickupLocation || contract.pickupLocation) === actionLocation),
  );
}

function formatCommodityTotalsForUnload(rows) {
  const totals = rows.reduce((map, row) => {
    const remaining = row.item.loadedScu - row.item.unloadedScu;
    map.set(row.item.commodity, (map.get(row.item.commodity) ?? 0) + remaining);
    return map;
  }, new Map());
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .map(([commodity, total]) => `${commodity}: ${total} SCU`)
    .join(" · ");
}

function getUnloadRows(session) {
  const actionLocation = getActionLocation();
  return allCargo(session).filter(({ contract, item }) =>
    contract.status !== "cancelled" &&
    item.loadedScu > item.unloadedScu &&
    item.dropoffLocation === actionLocation,
  );
}

function getVisibleContractsForCurrentLocation(session) {
  return session.contracts;
}

function isCompletedContract(contract) {
  return contract.status === "delivered" || contract.status === "cancelled";
}

function getActionLocation() {
  return state.activeLocation || getCurrentSession()?.routeLocation || "";
}

function getRouteOrigin(session) {
  const fallback=state.activeLocation||session.routeLocation||session.startLocation;
  return routeOrigin(fallback,telemetry?.location,state.screen.name==="load"||state.screen.rescan?.back.name==="load");
}

function getNextRouteLocation(session) {
  const stops = getRouteChecklist(session, {
    startLocation: getRouteOrigin(session),
    zoneName,
    getLocationSystem,
    forceStartStop: true,
  });
  return stops[0]?.name ?? "";
}

function normalizeSession(session) {
  return {
    ...session,
    shipCapacityScu: Math.max(0, Math.floor(Number(session.shipCapacityScu) || 0)),
    routeLocation: String(session.routeLocation ?? "").trim(),
    zones: normalizeZones(session.zones),
    contracts: (session.contracts ?? []).map(normalizeContract),
  };
}

function allCargo(session) {
  return session.contracts.flatMap((contract) => contract.items.map((item) => ({ contract, item })));
}

function getDestinationSummaries(session) {
  const summaries = new Map();
  allCargo(session)
    .filter(({ contract }) => contract.status !== "cancelled")
    .forEach(({ contract, item }) => {
      const summary = summaries.get(item.dropoffLocation) ?? {
        name: item.dropoffLocation,
        totalScu: 0,
        loadedScu: 0,
        unloadedScu: 0,
        lines: 0,
        commodities: new Set(),
        zones: new Set(),
        pickupsNeeded: new Set(),
      };
      summary.totalScu += item.quantityScu;
      summary.loadedScu += item.loadedScu;
      summary.unloadedScu += item.unloadedScu;
      summary.lines += 1;
      summary.commodities.add(item.commodity);
      getItemZoneIds(item).forEach((zoneId) => summary.zones.add(zoneName(session, zoneId)));
      if (item.loadedScu < item.quantityScu) summary.pickupsNeeded.add(item.pickupLocation || contract.pickupLocation);
      summaries.set(item.dropoffLocation, summary);
    });

  return [...summaries.values()].map((summary) => ({
    ...summary,
    commodities: [...summary.commodities],
    zones: [...summary.zones],
    pickupsNeeded: [...summary.pickupsNeeded],
    statusLabel: getDestinationStatus(summary),
    blocker: getDestinationBlocker(summary),
  }));
}

function getDestinationStatus(summary) {
  if (summary.unloadedScu >= summary.totalScu) return "Delivered";
  if (summary.loadedScu >= summary.totalScu) return "Ready to unload";
  if (summary.loadedScu > 0) return "Partially loaded";
  return "Needs pickup first";
}

function getDestinationBlocker(summary) {
  if (summary.loadedScu >= summary.totalScu) return "";
  return `Before this stop: load remaining cargo at ${[...summary.pickupsNeeded].join(", ")}.`;
}

function findCargoLine(contractId, itemId) {
  const session = getCurrentSession();
  const contract = session?.contracts.find((item) => item.id === contractId);
  const item = contract?.items.find((line) => line.id === itemId);
  return contract && item ? { contract, item } : null;
}

function emptyCargoDraft() {
  return { id: "", dropoffLocation: "", commodity: "", quantityScu: 1, assignedZoneId: "" };
}

function zoneName(session, zoneId) {
  return session.zones.find((zone) => zone.id === zoneId)?.name ?? "Unassigned";
}

function zoneAccent(session, zoneId) {
  return session.zones.find((zone) => zone.id === zoneId)?.color ?? "#8d9ca5";
}

function renderZonePill(session, zoneId, className = "") {
  const color = zoneAccent(session, zoneId);
  return `<span class="zone-pill ${className}" style="--zone-color: ${escapeAttribute(color)};"><span class="zone-swatch" style="--zone-color: ${escapeAttribute(color)};"></span>${escapeHtml(zoneName(session, zoneId))}</span>`;
}

function renderZonePills(session, item, className = "") {
  const zoneIds = getItemZoneIds(item);
  if (!zoneIds.length) return renderZonePill(session, "", className);
  return `<span class="zone-pill-list">${zoneIds.map((zoneId) => renderZonePill(session, zoneId, className)).join("")}</span>`;
}

function getItemZoneIds(item) {
  return normalizeZoneIds(item.assignedZoneIds ?? item.assignedZoneId);
}

function normalizeZoneIds(value) {
  const values = Array.isArray(value) ? value : [value];
  return unique(values.map(clean).filter(Boolean));
}

function createDefaultZones() {
  return DEFAULT_ZONES.map((name, index) => ({
    id: createId("zone"),
    name,
    sortOrder: index,
    color: ZONE_PALETTE[index % ZONE_PALETTE.length],
  }));
}

function normalizeZones(zones) {
  const source = zones?.length ? zones : createDefaultZones();
  return source.map((zone, index) => ({
    destination: zone.destination,
    id: zone.id || createId("zone"),
    name: String(zone.name ?? DEFAULT_ZONES[index] ?? `Zone ${index + 1}`).trim() || `Zone ${index + 1}`,
    sortOrder: Number.isFinite(Number(zone.sortOrder)) ? Number(zone.sortOrder) : index,
    color: zone.color || ZONE_PALETTE[index % ZONE_PALETTE.length],
  }));
}

function createId(prefix) {
  return `${prefix}_${crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`}`;
}

function clamp(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function numberOrUndefined(value) {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function clean(value) {
  const next = String(value ?? "").trim();
  return next || undefined;
}

function readDismissedCargoHint() {
  try {
    return localStorage.getItem(CARGO_HINT_KEY) === "true";
  } catch {
    return false;
  }
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}

function renderFreight(session, location) {
  const rows = freightRows(session, location);
  const count = new Set(rows.map(row => row.contract.id)).size;
  if (count < 2) return "";
  return `
    <form id="freight" class="card">
      <p class="eyebrow">Freight elevator · ${count} contracts</p>
      <h3>${escapeHtml(formatCommodityTotalsForUnload(rows))}</h3>
      <p class="muted">Confirm only what the elevator accepted. Enter 0 for rejected cargo.</p>
      <details>
        <summary>Adjust accepted quantities</summary>
        ${rows.map(({contract, item, remaining}) => `
          <label>
            <span>${escapeHtml(item.commodity)} · ${remaining} SCU
              <small>${escapeHtml(contract.contractName || "Contract " + (session.contracts.indexOf(contract)+1))} · ${escapeHtml(item.pickupLocation || contract.pickupLocation)}</small>
            </span>
            <input required type="number" inputmode="numeric" min="0" max="${remaining}" value="${remaining}">
          </label>`).join("")}
      </details>
      <button class="primary full-width">Mark <output>${rows.reduce((n,r)=>n+r.remaining,0)}</output> SCU delivered</button>
    </form>`;
}

function extendCatalog(locations, commodities) {
  const catalog = state.catalogs;
  catalog.locations.push(...locations);
  catalog.locationOptions = getLocationOptions(catalog.locations);
  catalog.locationSystems = getLocationSystems(catalog.locations);
  catalog.commodities = unique([...catalog.commodities, ...commodities]).sort();
}

function bindCatalog() {
  const dialog = app.querySelector("#catalog-dialog");
  const form = dialog.querySelector("form");
  const entry = form.elements.entry;
  const system = form.elements.system;
  let target;
  for (const button of app.querySelectorAll(".catalog-add")) {
    button.onclick = () => {
      target = button.previousElementSibling.querySelector("select");
      system.parentElement.style.display = target.dataset.catalog === "location" ? "" : "none";
      entry.value = "";
      dialog.showModal();
      entry.focus();
    };
  }
  form.querySelector("button").onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    const name = entry.value.trim().replace(/\s+/g," ");
    if (!name) return;
    const matches = text => text.toLowerCase() === name.toLowerCase();
    const kind = target.dataset.catalog;
    const location = kind === "location";
    const existing = location
      ? state.catalogs.locations.find(row => matches(row.name) || (row.system === system.value && row.aliases.some(matches)))?.name
      : state.catalogs.commodities.find(matches);
    if (!existing) {
      const locations = location ? [{ name, system:system.value, aliases:[] }] : [];
      const commodities = location ? [] : [name];
      await persist({ ...state.data,
        extraLocations: [...(state.data.extraLocations || []), ...locations],
        extraCommodities: [...(state.data.extraCommodities || []), ...commodities],
      });
      extendCatalog(locations, commodities);
    }
    const value = existing || name;
    for (const select of app.querySelectorAll(`select[data-catalog="${kind}"]`)) {
      if (![...select.options].some(o => o.value === value)) select.add(new Option(value,value));
    }
    target.value = value;
    dialog.close();
    target.dispatchEvent(new Event("change"));
  };
}

function earnings(sessions) {
  let total=0,scu=0,count=0,elapsed=0,timed=0;
  for(const s of sessions){
    if(s.demo)continue;
    let income=0;
    for(const c of s.contracts) if(c.status==="delivered"){
      income+=Number(c.rewardAuec)||0;scu+=c.quantityScu;count++;
    }
    total+=income;
    const duration=(s.completedAt || Date.now())-(s.log?.[0]?.time || Date.now());
    if(duration>0 && s.log?.length && (s.status==="active" || s.completedAt)){
      elapsed+=duration;timed+=income;
    }
  }
  if(!count)return "";
  return `<section class="accounting"><div><span>Delivered</span><strong>${count} contracts</strong></div>
    <div><span>Earned</span><strong>${total.toLocaleString()} aUEC</strong></div>
    <div><span>Per SCU</span><strong>${Math.round(total/scu).toLocaleString()}</strong></div>
    <div title="From first arrival through completion, including breaks"><span>Per hour · timed runs</span><strong>${elapsed>=60000?Math.round(timed*3600000/elapsed).toLocaleString():"—"}</strong></div></section>`;
}

function trial(s,draft){
  const id=state.screen.contractId;
  const contract=id?updateContract(s.contracts.find(c=>c.id===id),draft):createContract(draft);
  const contracts=id?s.contracts.map(c=>c.id===id?contract:c):[contract,...s.contracts];
  const candidate=autoAssignZones({...s,contracts},{touch:false});
  if(candidate.ship)candidate.zones=numberedZones(candidate,routeFor(candidate));
  return {contract,candidate};
}
function quantum(t,first){
  if(!t?.destination)return "";
  const n=String(t.destination),target=state.catalogs.locations.find(l=>[l.name,...l.aliases].includes(n));
  const prefix=first&&first.name!==(target?.name||n)?"Check waypoint · ":"";
  return prefix+n+(Number.isFinite(t.eta)?" · "+t.eta+"s":"")+(Number.isFinite(t.km)?" · "+t.km.toLocaleString()+" km":"")
}
function signals(){
  const t=telemetry;
  const label=t?.ship?"Live · "+t.ship:lastShip?"Last seen · "+lastShip.name+" · "+Math.floor((Date.now()-lastShip.time)/60000)+" min ago":"Ship · At vehicle controls only";
  const deadline=Number(t?.deadline);
  const session=getCurrentSession();
  return [captureState.connected?(captureState.local?"Local helper":"LAN helper"):"Link disconnected",label,
    t?.location?"Live · "+t.location:"Location · SC has not reported a location yet",
    t?.title?[t.title,t.objective,t.done+"/"+t.total,deadline?"Expires in "+Math.max(0,Math.ceil((deadline-Date.now())/60000))+" min":""].filter(Boolean).join(" · "):"Tracked contract · No data",
    quantum(t,session?routeFor(session)[0]:null)||"Quantum · Available when targeting or in transit"];
}
function updateTelemetry(){
  updateDeck();
  queueMicrotask(refreshSignals);
  const bar=app.querySelector("#telemetry");
  if(!bar)return;
  bar.replaceChildren();
  const add=(text,action)=>{
    const el=document.createElement(action?"button":"span");el.textContent=text;
    if(action){el.className="compact-button";el.onclick=action}
    bar.append(el);
  };
  const captureButton=app.querySelector("[data-capture-now]");
  if(captureButton){
    const status=app.querySelector("[data-capture-status]");
    captureButton.disabled=captureState.pending;
    captureButton.textContent=captureState.pending?"Capturing…":"Capture now";
    captureButton.title=captureState.connected?"Capture the active Star Citizen window":"Connect HaulDeck Link on the game PC";
    captureButton.onclick=captureNow;
    status.hidden=!captureState.message;
    status.textContent=captureState.message;
  }
  if(pendingImage)add("Screenshot waiting · open a run",state.screen.name==="dashboard"||state.screen.name==="contract"?()=>receiveImage(pendingImage):null);
  if(!telemetry)return;
  const {ship,location,title,issuer,objective,done,total}=telemetry;
  const s=getCurrentSession();
  add(["Live",ship,location,title,objective,total?`${done}/${total}`:""].filter(Boolean).join(" · "));
  if(state.screen.name==="dashboard" && s){
    const norm=name=>String(name).toLowerCase().replace(/[^a-z0-9]/g,"");
    const model=Object.keys(ships).sort((a,b)=>b.length-a.length).find(name=>norm(ship).endsWith(norm(name.split(" ").slice(1).join(" "))));
    if(model && s.ship!==model && !aboard(s))add("Use "+model,()=>changeSetting("ship",model));
    const match=state.catalogs.locations.find(place=>place.name===location);
    if(match && match.name!==s.routeLocation)add("Arrive at "+match.name,()=>goToActions(match.name));
    if(title)add("Draft tracked contract",()=>{
      state.screen={name:"contract",sessionId:s.id,preset:{contractName:title,issuer,notes:objective,pickupLocation:match?.name||s.startLocation}};
      render();
    });
  }
}

function refreshSignals(){
  const target=document.querySelector("#link-panel [data-signals]");
  if(!target)return;
  target.hidden=!telemetry;
  if(!telemetry||!target.closest("dialog").open)return;
  const rows=signals().map(text=>{const el=document.createElement("div");el.textContent=text;return el});
  for(const source of app.querySelectorAll("#telemetry button")){
    const el=document.createElement("button");
    el.textContent=source.textContent;
    el.onclick=()=>{target.closest("dialog").close();source.click()};
    rows.push(el);
  }
  target.replaceChildren(...rows);
}

function bindTools(){
  const s=getCurrentSession();
  const menu=app.querySelector("#hd-menu");
  const click=(selector,fn)=>app.querySelector(selector)?.addEventListener("click",fn);
  click("[data-link]",openLink);
  click("[data-optimize]",event=>refineRoute(s,event.target));
  click("[data-depart]",()=>saveSession({...s,departure:s.departure?null:{time:Date.now(),name:s.routeLocation}}));
  click("[data-crew]",()=>openCrew({session:s,onProgress:setProgress}));
  click("[data-menu]",()=>menu.showModal());
  click("#hd-menu [data-close]",()=>menu.close());
  click("[data-demo]",async()=>{
    const s = {
      ...createSession(), name:"Ironclad · Nyx to Stanton", demo:true,
      ship:"Drake Ironclad", shipCapacityScu:capacity("Drake Ironclad"), openAccess:false,
      beam:"Ship tractor", spacing:"Balanced", startLocation:"Levski",
      contracts:exampleContracts.map(createContract),
    };
    await persist({...state.data,sessions:[s,...state.data.sessions]});
    state.activeLocation="";
    state.screen={name:"dashboard",sessionId:s.id};
    render();
    window.scrollTo({top:0,behavior:"instant"});
  });
  click("[data-export]",()=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(state.data)],{type:"application/json"}));
    a.download="HaulDeck-"+new Date().toISOString().slice(0,10)+".json";
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  });
  const input=menu.querySelector("input");
  click("[data-import]",()=>input.click());
  input.onchange=async()=>{
    if(!input.files.length)return;
    try {
      const data=readBackup(await input.files[0].text());
      if(!confirm(`Import ${data.sessions.length} runs as copies?${state.screen.name==="contract"?" The open draft will close.":""}`))return;
      const sessions=data.sessions.map(run=>({...run,id:createId("session")}));
      const locations=(data.extraLocations||[]).filter(v=>!state.catalogs.locationOptions.includes(v.name));
      const commodities=(data.extraCommodities||[]).filter(v=>!state.catalogs.commodities.includes(v));
      await persist({...state.data,sessions:[...sessions,...state.data.sessions],
        extraLocations:[...(state.data.extraLocations||[]),...locations],
        extraCommodities:[...(state.data.extraCommodities||[]),...commodities]});
      extendCatalog(locations,commodities);state.screen={name:"home"};state.showArchived=true;state.activeLocation="";render();
    }catch{alert("Could not import. Choose a valid HaulDeck backup and check available storage.")}
    finally{input.value=""}
  };
  click("[data-advice]",()=>{
    const draft=collectDraftFromForm();
    const out=app.querySelector("#advice");
    const errors=validateDraft(draft);
    if(errors.length){out.textContent=errors.join(" ");return}
    const {candidate}=trial(s,draft);
    const stops=routeFor(candidate);
    const diff=stops.length-routeFor(s).length;
    const peak=Math.max(0,...stops.map(v=>v.onboardAfterScu));
    const advice=[`${diff>0?"+":""}${diff} stops · ${peak} SCU peak · ${stops.length} stops total.`];
    if(stops.reduce((n,v)=>n+v.unloadScu,0)<cargo(candidate).reduce((n,i)=>n+i.quantityScu-i.unloadedScu,0))advice.push("Route incomplete.");
    if(s.ship){
      const p=assess(candidate,stops);
      advice.push(p.status,p.failedAt);
      if(p.close)advice.push("Requires closer stacks.");
    }
    out.textContent=advice.join(" ");
  });
}


function travelHistory() {
  const legs=new Map();
  for(const s of state.data.sessions) for(const entry of s.log||[]) {
    if(!entry.departure || s.demo)continue;
    const secs=Math.round((entry.time-entry.departure.time)/1000);
    if(secs<10 || secs>7200)continue;
    const key=JSON.stringify([entry.departure.name,entry.name]);
    if(!legs.has(key))legs.set(key,[]);
    legs.get(key).push(secs);
  }
  return Object.fromEntries([...legs].map(([key,v])=>[key,v.sort((a,b)=>a-b)[Math.floor(v.length/2)]]));
}

function refineRoute(session,button) {
  const startLocation=getRouteOrigin(session);
  const worker=new Worker(new URL("./worker.js?v=51",import.meta.url),{type:"module"});
  button.textContent="Planning…";button.disabled=true;
  const finish=()=>{worker.terminate();button.disabled=false;button.textContent="Retry";clearTimeout(timeout)};
  const timeout=setTimeout(finish,30000);
  worker.onerror=finish;
  worker.onmessage=({data:stops})=>{
    finish();
    if(!button.isConnected||getCurrentSession()!==session||getRouteOrigin(session)!==startLocation)return;
    const required=cargo(session).reduce((n,i)=>n+i.quantityScu-i.unloadedScu,0);
    if(stops.reduce((n,v)=>n+v.unloadScu,0)!==required){button.textContent="No complete route";return}
    routeCache.set(session,{startLocation,stops,forceStartStop:!session.pinnedStop});
    render();
    const done=app.querySelector("[data-optimize]");
    if(done)done.textContent="Optimized";
  };
  worker.postMessage({session,startLocation,systems:state.catalogs.locationSystems,travel:travelHistory()});
}

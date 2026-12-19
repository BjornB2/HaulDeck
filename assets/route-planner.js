const ROUTE_BEAM_WIDTH = 2400;
const MAX_LOAD_VARIANTS = 96;

export function getRouteChecklist(session, options = {}) {
  const {
    startLocation = "",
    zoneName = () => "Unassigned",
    getLocationSystem = () => "",
    forceStartStop = false,
    travel = {},
    deep = false,
  } = options;
  const rows = allCargo(session)
    .filter(({ contract, item }) => contract.status !== "cancelled" && item.unloadedScu < item.quantityScu)
    .map(({ contract, item }, index) => ({
      index,
      contract,
      pickupLocation: item.pickupLocation || contract.pickupLocation,
      item: { ...item },
    }));
  const stops = findOptimizedRouteStops(session, rows, {
    startLocation,
    zoneName,
    getLocationSystem,
    forceStartStop,travel,deep,
  });

  return stops.map((stop, index) => ({
    ...stop,
    sequence: index + 1,
  }));
}

function findOptimizedRouteStops(session, rows, options) {
  const {
    startLocation,
    zoneName,
    getLocationSystem,
    forceStartStop,
  } = options;
  const start = rows.length ? startLocation || findFirstWorkLocation(rows) : "";
  if (!start) return [];

  const config = {
    blockers: blockersFor(session),
    travel: options.travel,
    capacityScu: getShipCapacityScu(session),
    zoneLimit: getZoneLimit(session),
    zoneName,
    getLocationSystem,
  };
  config.zoneCapacityScu = getZoneCapacityScu(config.capacityScu, config.zoneLimit);
  const initialState = {
    rows: cloneRows(rows),
    current: start,
    stops: [],
    priority: session.priority,
    handling: 0, seconds:0, pinWait:0, pin:session.pinnedStop,
    jumpCount: 0,
    partialLoadCount: 0,
    partialUnloadCount: 0,
    tiebreaker: 0,
  };
  const completed = [];
  let beam = [initialState];
  const maxDepth = Math.min(800,rows.length*5+32+2*Math.ceil(getRemainingWorkScu(rows)/(config.capacityScu||Infinity)));
  const beamWidth = rows.length<5 ? ROUTE_BEAM_WIDTH : options.deep ? Math.max(100,Math.floor(1600/rows.length)) : Math.max(4,Math.floor(180/rows.length));

  for (let depth = 0; depth < maxDepth && beam.length; depth += 1) {
    const nextStates = new Map();
    const finishedDepth = completed.length > 0;

    beam.forEach((state) => {
      if (isRouteComplete(state.rows)) {
        completed.push(state);
        return;
      }

      if (finishedDepth && !["Fewest jumps","Fastest estimate"].includes(state.priority) && !config.blockers.size) return;
      const canLoad=getCapacityLeft(state.rows,config.capacityScu)>0;
      const candidates = getCandidateLocations(state, forceStartStop && canLoad);
      candidates.forEach((location) => {
        getStopOutcomes(session, state, location, config).forEach((outcome) => {
          const nextState = buildNextState(state, outcome, config);
          const key = getRouteStateKey(nextState);
          const existing = nextStates.get(key);
          if (!existing || compareStates(nextState, existing) < 0) {
            nextStates.set(key, nextState);
          }
        });
      });
    });

    if (!nextStates.size) break;
    beam = [...nextStates.values()]
      .sort(compareStates)
      .slice(0,beamWidth);
  }

  const candidates = completed.length ? completed : beam;
  return candidates.sort(compareStates)[0]?.stops ?? [];
}

function getCandidateLocations(state, forceStartStop) {
  const currentHasWork = hasWorkAtLocation(state.rows, state.current);
  if (forceStartStop && !state.stops.length && currentHasWork) return [state.current];

  const locations = new Set();
  if (currentHasWork) locations.add(state.current);
  state.rows.forEach((row) => {
    if (row.item.loadedScu > row.item.unloadedScu) locations.add(row.item.dropoffLocation);
    if (row.item.loadedScu < row.item.quantityScu) locations.add(row.pickupLocation);
  });
  locations.delete("");
  return [...locations].sort((a, b) => getFirstLocationIndex(state.rows, a) - getFirstLocationIndex(state.rows, b));
}

function getStopOutcomes(session, state, location, config) {
  const afterUnloadRows = cloneRows(state.rows);
  const unloadRows = afterUnloadRows.filter((row) =>
    row.item.dropoffLocation === location &&
    row.item.loadedScu > row.item.unloadedScu
  );
  const unloadScu = unloadRows.reduce((total, row) => total + row.item.loadedScu - row.item.unloadedScu, 0);
  unloadRows.forEach((row) => {
    row.item.unloadedScu = row.item.loadedScu;
  });

  const loadRows = afterUnloadRows.filter((row) =>
    row.pickupLocation === location &&
    row.item.loadedScu < row.item.quantityScu
  );
  const loadVariants = getLoadVariants(loadRows, afterUnloadRows, config);

  return loadVariants
    .map((variant) => {
      const rows = cloneRows(afterUnloadRows);
      variant.loads.forEach((load) => {
        rows[load.rowIndex].item.loadedScu += load.amount;
      });
      const loadScu = variant.loads.reduce((total, load) => total + load.amount, 0);
      if (!unloadScu && !loadScu) return null;

      const plannedLoadRows = variant.loads.map((load) => rows[load.rowIndex]);
      const stop = buildRouteStopFromRows(session, location, state.rows, rows, unloadRows, plannedLoadRows, unloadScu, loadScu, config);
      stop.loads = variant.loads.map(({rowIndex, amount}) => ({
        id: rows[rowIndex].item.id, destination: rows[rowIndex].item.dropoffLocation, amount,
      }));
      return {
        location,
        rows,
        stop,
        loadedAllAvailable: variant.loadedAllAvailable,
        loadRowsCount: loadRows.length,
      };
    })
    .filter(Boolean);
}

function getLoadVariants(loadRows, rowsAfterUnload, config) {
  if (!loadRows.length) return [{ loads: [], loadedAllAvailable: true }];

  const capacityLeft = getCapacityLeft(rowsAfterUnload, config.capacityScu);
  if (capacityLeft <= 0) return [{ loads: [], loadedAllAvailable: false }];

  const destinationGroups = groupLoadRowsByDestination(loadRows);
  const candidates = destinationGroups
    .filter((group) => canAddDestination(rowsAfterUnload, group.destination, group.zoneIds, config.zoneLimit))
    .sort((a, b) => b.remainingScu - a.remainingScu || a.firstIndex - b.firstIndex);

  const variants = new Map();
  addLoadVariant(variants, [], loadRows.length === 0);

  // If the entire pickup fits a dynamic hold, splitting never improves stop count.
  const full = candidates.reduce((n,g)=>n+g.remainingScu,0)<=capacityLeft && !config.zoneLimit;
  for (let size = full ? Math.max(1,candidates.length) : 1; size <= candidates.length; size += 1) {
    if (candidates.length>6 && size>1 && size<candidates.length-1) continue;
    getCombinations(candidates, size, MAX_LOAD_VARIANTS).forEach((groups) => {
      if (!canLoadGroups(rowsAfterUnload, groups, config.zoneLimit)) return;
      const loads = [];
      let availableScu = capacityLeft;
      groups.forEach((group) => {
        group.rows.forEach((row) => {
          if (availableScu <= 0) return;
          const amount = Math.min(row.item.quantityScu - row.item.loadedScu, availableScu);
          if (amount <= 0) return;
          loads.push({ rowIndex: row.index, amount });
          availableScu -= amount;
        });
      });
      if (!canApplyLoads(rowsAfterUnload, loads, config)) return;
      const intendedScu = groups.reduce((total, group) => total + group.remainingScu, 0);
      addLoadVariant(variants, loads, intendedScu <= capacityLeft);
    });
  }

  return [...variants.values()]
    .sort((a, b) => b.loads.reduce((total, load) => total + load.amount, 0) - a.loads.reduce((total, load) => total + load.amount, 0))
    .slice(0, MAX_LOAD_VARIANTS);
}

function groupLoadRowsByDestination(loadRows) {
  const groups = new Map();
  loadRows.forEach((row) => {
    const group = groups.get(row.item.dropoffLocation) ?? {
      destination: row.item.dropoffLocation,
      zoneIds: [],
      rows: [],
      remainingScu: 0,
      firstIndex: row.index,
    };
    group.rows.push(row);
    group.remainingScu += row.item.quantityScu - row.item.loadedScu;
    group.firstIndex = Math.min(group.firstIndex, row.index);
    group.zoneIds = unique([...group.zoneIds, ...getItemZoneIds(row.item)]);
    groups.set(row.item.dropoffLocation, group);
  });
  return [...groups.values()];
}

function addLoadVariant(map, loads, loadedAllAvailable) {
  const normalized = loads.filter((load) => load.amount > 0);
  const key = normalized.map((load) => `${load.rowIndex}:${load.amount}`).join(",");
  if (!map.has(key)) map.set(key, { loads: normalized, loadedAllAvailable });
}

function getCombinations(items, size, limit, start = 0, prefix = [], output = []) {
  if (output.length >= limit) return output;
  if (prefix.length === size) {
    output.push(prefix);
    return output;
  }
  for (let index = start; index < items.length && output.length < limit; index += 1) {
    getCombinations(items, size, limit, index + 1, [...prefix, items[index]], output);
  }
  return output;
}

function canAddDestination(rows, destination, zoneIds, zoneLimit) {
  const onboard = getOnboardDestinationDetails(rows);
  if (onboard.destinations.has(destination)) return true;
  if (zoneLimit > 0 && onboard.zoneSlots >= zoneLimit) return false;
  if (!zoneIds.length) return true;
  return zoneIds.every((zoneId) => {
    const occupiedBy = onboard.zones.get(zoneId);
    return !occupiedBy || occupiedBy === destination;
  });
}

function canLoadGroups(rows, groups, zoneLimit) {
  const onboard = getOnboardDestinationDetails(rows);
  const destinations = new Set(onboard.destinations);
  const zones = new Map(onboard.zones);
  let zoneSlots = onboard.zoneSlots;

  return groups.every((group) => {
    if (!destinations.has(group.destination)) {
      if (zoneLimit > 0 && zoneSlots >= zoneLimit) return false;
      destinations.add(group.destination);
      zoneSlots += 1;
    }
    if (!group.zoneIds.length) return true;
    const hasConflict = group.zoneIds.some((zoneId) => {
      const occupiedBy = zones.get(zoneId);
      return occupiedBy && occupiedBy !== group.destination;
    });
    if (hasConflict) return false;
    group.zoneIds.forEach((zoneId) => zones.set(zoneId, group.destination));
    return true;
  });
}

function canApplyLoads(rows, loads, config) {
  const afterRows = cloneRows(rows);
  loads.forEach((load) => {
    afterRows[load.rowIndex].item.loadedScu += load.amount;
  });
  const onboard = getOnboardDestinationDetails(afterRows, config.zoneCapacityScu);
  return config.zoneLimit <= 0 || onboard.zoneSlots <= config.zoneLimit;
}

function buildRouteStopFromRows(session, location, beforeRows, afterRows, unloadRows, loadRows, unloadScu, loadScu, config) {
  const onboardBeforeScu = getSimulatedOnboardScu(beforeRows);
  const allRows = [...unloadRows, ...loadRows];
  const onboardAfter = getOnboardDestinationDetails(afterRows, config.zoneCapacityScu);
  const statusLabel = unloadScu && loadScu ? "Unload, then load" : unloadScu ? "Unload" : "Load";

  return {
    name: location,
    statusLabel,
    lines: allRows.length,
    commodities: unique(allRows.map((row) => row.item.commodity)),
    zones: unique(allRows.flatMap((row) => getItemZoneIds(row.item).map((zoneId) => config.zoneName(session, zoneId))).filter((zone) => zone !== "Unassigned")),
    unloadScu,
    loadScu,
    workScu: unloadScu + loadScu,
    onboardBeforeScu,
    onboardAfterScu: getSimulatedOnboardScu(afterRows),
    onboardDestinationsAfter: onboardAfter.zoneSlots,
    zoneLimit: config.zoneLimit,
    zoneLimited: hasZoneLimitedLoads(beforeRows, afterRows, location, config.zoneLimit),
    capacityScu: config.capacityScu,
    overCapacity: config.capacityScu > 0 && getSimulatedOnboardScu(afterRows) > config.capacityScu,
    note: getRouteStopNote(loadRows),
  };
}

function buildNextState(state, outcome, config) {
  const jumps = didJump(state.current, outcome.location, config.getLocationSystem) ? 1 : 0;
  const known=config.travel[JSON.stringify([state.current,outcome.location])];
  const travel=state.current===outcome.location ? 0 : known || (jumps?900:300);
  const seconds=Math.round(travel+120+outcome.stop.workScu*2);
  outcome.stop.estimate=seconds;
  outcome.stop.measured=!!known;
  const partialLoad = outcome.loadRowsCount && !outcome.loadedAllAvailable ? 1 : 0;
  const partialUnload = hasFutureCargoToDestination(outcome.rows, outcome.location) && outcome.stop.unloadScu > 0 ? 1 : 0;
  return {
    rows: outcome.rows,
    current: outcome.location,
    stops: [...state.stops, outcome.stop],
    priority: state.priority,
    seconds: state.seconds+seconds,
    pin: state.pin===outcome.location ? "" : state.pin,
    pinWait:state.pinWait+Number(!!state.pin && state.pin!==outcome.location),
    handling: state.handling + (outcome.stop.unloadScu ? (config.blockers.get(outcome.location) || []).filter(name=>state.rows.some(r=>r.item.dropoffLocation===name && r.item.loadedScu>r.item.unloadedScu)).length : 0),
    jumpCount: state.jumpCount + jumps,
    partialLoadCount: state.partialLoadCount + partialLoad,
    partialUnloadCount: state.partialUnloadCount + partialUnload,
    tiebreaker: state.tiebreaker + getTiebreakerCost(outcome),
  };
}

function compareStates(a, b) {
  return compareScore(getStateScore(a), getStateScore(b));
}

function getStateScore(state) {
  const complete = isRouteComplete(state.rows) ? 0 : 1;
  // Prefer complete routes, user priorities and unobstructed deliveries before routine tie-breakers.
  return [
    complete,
    state.pinWait,
    state.handling,
    state.priority==="Fastest estimate" ? state.seconds : 0,
    state.priority === "Fewest jumps" ? state.jumpCount : state.stops.length,
    state.stops.length,
    state.jumpCount,
    state.partialLoadCount + state.partialUnloadCount,
    getRemainingWorkScu(state.rows),
    state.tiebreaker,
  ];
}

function compareScore(a, b) {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

function getTiebreakerCost(outcome) {
  const combinedBonus = outcome.stop.loadScu && outcome.stop.unloadScu ? -25 : 0;
  return outcome.stop.onboardDestinationsAfter * 8 - outcome.stop.workScu + combinedBonus;
}

function getRouteStateKey(state) {
  return `${state.current}|${state.rows.map((row) => `${row.item.loadedScu}/${row.item.unloadedScu}`).join(",")}`;
}

function cloneRows(rows) {
  return rows.map((row) => ({
    ...row,
    item: { ...row.item },
  }));
}

function isRouteComplete(rows) {
  return rows.every((row) => row.item.unloadedScu >= row.item.quantityScu);
}

function allCargo(session) {
  return session.contracts.flatMap((contract) => contract.items.map((item) => ({ contract, item })));
}

function hasWorkAtLocation(rows, location) {
  return rows.some((row) =>
    (row.item.loadedScu > row.item.unloadedScu && row.item.dropoffLocation === location) ||
    (row.item.loadedScu < row.item.quantityScu && row.pickupLocation === location)
  );
}

function getCapacityLeft(rows, capacityScu) {
  if (capacityScu <= 0) return Infinity;
  return Math.max(0, capacityScu - getSimulatedOnboardScu(rows));
}

function getOnboardDestinationDetails(rows, zoneCapacityScu = 0) {
  const destinations = new Set();
  const zones = new Map();
  const scuByDestination = new Map();
  const zonesByDestination = new Map();
  rows.forEach((row) => {
    if (row.item.loadedScu <= row.item.unloadedScu) return;
    const onboardScu = row.item.loadedScu - row.item.unloadedScu;
    destinations.add(row.item.dropoffLocation);
    scuByDestination.set(row.item.dropoffLocation, (scuByDestination.get(row.item.dropoffLocation) ?? 0) + onboardScu);
    getItemZoneIds(row.item).forEach((zoneId) => {
      zones.set(zoneId, row.item.dropoffLocation);
      const destinationZones = zonesByDestination.get(row.item.dropoffLocation) ?? new Set();
      destinationZones.add(zoneId);
      zonesByDestination.set(row.item.dropoffLocation, destinationZones);
    });
  });
  const zoneSlots = zoneCapacityScu > 0
    ? [...scuByDestination.entries()].reduce((total, [destination, scu]) => {
      const assignedSlots = zonesByDestination.get(destination)?.size ?? 0;
      return total + Math.max(assignedSlots, Math.ceil(scu / zoneCapacityScu), 1);
    }, 0)
    : destinations.size;
  return { destinations, zones, scuByDestination, zonesByDestination, zoneSlots };
}

function hasZoneLimitedLoads(beforeRows, afterRows, location, zoneLimit) {
  if (zoneLimit <= 0) return false;
  const loadRows = beforeRows.filter((row) => row.pickupLocation === location && row.item.loadedScu < row.item.quantityScu);
  if (!loadRows.length) return false;
  const loadedScu = afterRows.reduce((total, row, index) => {
    const before = beforeRows[index];
    return total + Math.max(0, row.item.loadedScu - before.item.loadedScu);
  }, 0);
  return loadedScu < getRemainingLoadScu(loadRows) && getOnboardDestinationDetails(afterRows).zoneSlots >= zoneLimit;
}

function hasFutureCargoToDestination(rows, destination) {
  return rows.some((row) =>
    row.item.dropoffLocation === destination &&
    row.item.loadedScu < row.item.quantityScu &&
    row.pickupLocation !== destination
  );
}

function didJump(from, to, getLocationSystem) {
  const fromSystem = getLocationSystem(from);
  const toSystem = getLocationSystem(to);
  return Boolean(fromSystem && toSystem && fromSystem !== toSystem);
}

function getRouteStopNote(loadRows) {
  if (!loadRows.length) return "";
  return `After loading here: ${unique(loadRows.map((row) => row.item.dropoffLocation)).join(", ")}.`;
}

function getRemainingLoadScu(loadRows) {
  return loadRows.reduce((total, row) => total + row.item.quantityScu - row.item.loadedScu, 0);
}

function getRemainingWorkScu(rows) {
  return rows.reduce((total, row) => total + (row.item.quantityScu - row.item.unloadedScu), 0);
}

function getSimulatedOnboardScu(rows) {
  return rows.reduce((total, row) => total + row.item.loadedScu - row.item.unloadedScu, 0);
}

function getShipCapacityScu(session) {
  return Math.max(0, Math.floor(Number(session.shipCapacityScu) || 0));
}

function getZoneLimit(session) {
  if (session.ship) return 0;
  return Math.max(0, session.zones?.length ?? 0);
}

function getZoneCapacityScu(capacityScu, zoneLimit) {
  if (capacityScu <= 0 || zoneLimit <= 0) return 0;
  return capacityScu / zoneLimit;
}

function getItemZoneIds(item) {
  const values = Array.isArray(item.assignedZoneIds) ? item.assignedZoneIds : [item.assignedZoneId];
  return unique(values.filter(Boolean));
}

function getFirstLocationIndex(rows, location) {
  const indexes = rows.flatMap((row) => {
    const values = [];
    if (row.pickupLocation === location) values.push(row.index);
    if (row.item.dropoffLocation === location) values.push(row.index);
    return values;
  });
  return indexes.length ? Math.min(...indexes) : Number.MAX_SAFE_INTEGER;
}

function findFirstWorkLocation(rows) {
  const firstPickup = rows.find((row) => row.item.loadedScu < row.item.quantityScu);
  if (firstPickup) return firstPickup.pickupLocation;
  const firstDropoff = rows.find((row) => row.item.loadedScu > row.item.unloadedScu);
  return firstDropoff?.item.dropoffLocation ?? "";
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

// A front stack blocks a deeper destination until the front stack is removed.
function blockersFor(session) {
  const result=new Map();
  if (!session.ship || !session.pins?.length || session.openAccess) return result;
  for (const a of session.pins) for (const b of session.pins) {
    if (a.bay!==b.bay || a.name===b.name || a.x>=b.x+b.w || b.x>=a.x+a.w) continue;
    if (session.reverse ? a.y>=b.y : a.y<=b.y) continue;
    const names=result.get(a.name) || [];
    if (!names.includes(b.name)) names.push(b.name);
    result.set(a.name,names);
  }
  return result;
}

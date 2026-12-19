export function freightRows(session, location) {
  return session.contracts.flatMap(contract => contract.status === "cancelled" ? [] :
    contract.items.filter(item => item.dropoffLocation === location && item.loadedScu > item.unloadedScu)
      .map(item => ({ contract, item, remaining: item.loadedScu - item.unloadedScu })));
}

// Entries are newly accepted SCU, never cumulative counters.
export function handIn(session, location, amounts) {
  const rows = freightRows(session, location);
  if (!location || amounts.length !== rows.length || !amounts.some(n => n > 0) ||
      rows.some(({ remaining }, i) => !Number.isInteger(amounts[i]) || amounts[i] < 0 || amounts[i] > remaining)) {
    throw new RangeError("Check accepted quantities against cargo on board.");
  }
  const accepted = new Map(rows.map(({ item }, i) => [item, amounts[i]]));
  return session.contracts.map(contract => ({
    ...contract,
    items: contract.items.map(item => accepted.get(item)
      ? { ...item, unloadedScu: item.unloadedScu + accepted.get(item) }
      : item),
  }));
}

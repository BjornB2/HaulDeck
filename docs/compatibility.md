# HaulDeck 2.0 compatibility inventory

Baseline ee61f43, cache v49. Keep database hauldeck, store app, key data and schema 2. New fields are optional. Older versions ignore line pickups and may discard them on write. Avoid concurrent edits from old tabs.

| Area | Retained behavior | V2 change |
| --- | --- | --- |
| Runs | Create, name, open, archive, restore, delete, capacity, start and current location | Same storage and URL |
| Contracts | Create, edit, duplicate, delete, multiple lines, reward, notes, completed section | Optional issuer, guild rank and pickup overrides |
| Routing | Bounded search, completion before stop count, then jumps and split work, capacity, forced current stop, repeated trips | Per-line pickup fallback |
| Zones | Four defaults, color, rename, assign, lock loaded lines, merge or reuse destination zones | Pickup-aware assignment |
| Handling | Unload before loading, zone and line controls, grouped contract pickups, elevator hint, one-step undo | Additional multi-contract confirmation with rejected quantities |
| Maintenance | IndexedDB, local JSON, service worker, refresh, debug export | Locally extended catalogs and offline OCR |

Automated coverage lives in tests/hauling.test.mjs. Browser checks used an isolated Chrome profile, a run saved by the baseline, a synthetic English screenshot pasted twice, mobile delivery adjustment, undo and reload. Other rows describe source review. No in-game testing or verified ship geometry.

## 2.1 update

The existing Custom workflow remains available. Ship presets replace manual zone naming with automatically numbered destination stacks. For existing runs with cargo already aboard, positions inferred on first ship selection are estimates. Selecting a different profile requires unloading first. Only the current trip segment is mapped.

The display uses estimated crate geometry and the ship's configured entry direction. Static positions are preserved for confirmed boxes when possible. A partial correction, a changed cargo line or a missing supporting box may require recalculation.

Browser regression sequence on 390 and 1400 pixel layouts covered baseline IndexedDB migration, clipboard and text matching, custom location entry, two-contract confirmation, partial acceptance, undo, reload, Ironclad selection, impact check, worker optimization, top and 3D view, loading 480 SCU and unloading the first 160 SCU. WebRTC checks used local browser peers and generated payloads. Runtime Windows testing is still needed for the foreground capture hotkey and real game telemetry.

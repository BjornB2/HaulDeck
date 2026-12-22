# Ship profile provenance

The dimensions in `assets/hold.js` are planning estimates inferred from the container counts and diagrams in the [5.0.0 Cargo Grid Reference Guide](https://github.com/frosty024/Cargo_Grid_Reference_Guide/releases/tag/5.0.0) by Fros, based on Erec’s guide. The diagrams are community research. No artwork is redistributed. Profiles have not been verified in game.

Each rectangular block is width × depth from the loading opening × height in SCU cells. Blocks are packed separately. The view separates blocks for readability. It does not represent exact walking distances, door sizes, elevator clearances or tractor line of sight. A nominal SCU total can exceed the useful capacity of a particular container mix.

The exported `approximate` set flags profiles where the inferred subdivision needs particular caution.

- Ironclad uses two 720 SCU forward blocks, two 360 SCU rear blocks and five 8 SCU secure sections. Secure storage defaults to a conservative 1 SCU box limit. The left-side beam penalty comes from pilot experience. Assault has only the forward pair.
- Caterpillar approximates a stepped 64 SCU bow plus four 128 SCU modules. Each module has a main and a shallow section.
- Carrack uses three 152 SCU pods, each split into a 64, 24 and 64 SCU block. Reclaimer uses 180 SCU of lower cargo blocks and 240 SCU of upper salvage blocks.
- Hull C represents eight external pairs of 384 and 192 SCU. RAFT uses a contiguous 192 SCU planning surface. Verify external attachment points before relying on mixed-size loads.

Check the selected ship variant before confirming a run. Custom mode keeps manual capacity and zone controls available for other ships.

## Galaxy and 5.0 fleet coverage

The [5.0 reference sheets](https://github.com/frosty024/Cargo_Grid_Reference_Guide/releases/tag/5.0.0) are the scope for flyable ship types and module variants in the picker. Ground vehicles and station elevators are excluded. Existing saved profile names and capacities are preserved, including the MPUV-1C (HaulDeck 8 SCU, sheet 4 SCU). The Idris, Starfarer, Retaliator, Fortune and large Origin layouts use simplified blocks. Validate actual crate sizes and access before loading.

- RSI Galaxy models two rear hangar grids of 2 × 4 × 4, totalling 64 SCU. Medical adds 4 SCU.
- Cargo adds two side grids of 4 × 16 × 4 and a central lift of 6 × 12 × 3. Total capacity is 792 SCU including the hangar. This uses the three-layer lift in the 5.0 diagram, superseding the two-layer estimate in some online catalogs.
- A direct shipment stays on the lift when its actual crate mix fits. Otherwise load all other grids before the lift, including the hangar (16 SCU maximum per box). The planner favours the earliest delivery on the lift, keeps confirmed placements and flags lift access conflicts across pickups. Clear lift cargo first at delivery. The planner does not simulate temporary lift trips or automatically relocate already loaded boxes.

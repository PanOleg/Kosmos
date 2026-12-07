# HORIZON — round 4: the painted station floor

This continues `README.md` and `PROMPTS.md` (same folder). Answer in Ukrainian. Generate the images without asking questions.

## Why

The game's top-down arena looks empty next to the concept `map.jpg`: the concept floor is full of worn plates, grime, cables, hatches and markings, while the game floor is plain dark tiles. We will lay ONE painted picture over the whole round floor of the station. The real 3D objects (containers, reactor, tables, trees, barriers) stay in the game and stand on top of it, so the picture must show **only the floor surface**, exactly aligned to the game's layout.

## Files

- `round4/station-layout.jpg` — **the layout to follow.** An exact orthographic view of the game arena from directly above, evenly lit. North is up. The round floor touches all four edges of the square: image width = floor diameter = 60 metres, so 1 metre ≈ 34 pixels at 2048 px.
- `round4/station-ingame-now.jpg` — the same view with the game's real red emergency lighting, for mood.
- `map.jpg` — the concept: the style and density of detail we want.
- `hud.jpg` — the concept game frame: how the metal floor plates should look up close.

## Task: 1 image — `station-floor.png`

```text
Generate ONE image: the painted floor of a round space-station arena, seen strictly from directly above (orthographic, no perspective), used as a game texture.

LAYOUT — follow the attached station-layout.jpg exactly:
- Same square framing: the round floor fills the square and touches all four edges; outside the circle is plain black.
- North is up. Every zone stays exactly where it is in the layout:
  - North quarter — cargo bay: heavy dark steel deck plates, yellow-and-black lane markings exactly along the dashed yellow lines, worn forklift tracks, tie-down rails, oil stains.
  - East quarter — laboratory: cleaner light blue-grey tiles, floor cable channels running to where the lab tables stand, small service hatches.
  - South quarter — greenhouse: metal grating over dark soil, irrigation pipes, moss and spilled earth, stepping-plate walkways exactly along the dotted paths; darker round soil patches where the trees stand.
  - West quarter — observation deck: dark polished panels, a slightly raised dark carpet area exactly where the purple rectangle is, light strips along its long edges.
  - Centre circle (one third of the image width across) — reactor hall: heavy circular plates, orange-and-black hazard rings around the reactor in the middle, four radial conduits towards the gaps in the orange barrier ring.
  - The four airlocks (top, right, bottom, left edges): hazard-striped thresholds.
- The thin straight boundaries between the quarters stay where they are (diagonals from the centre circle to the edge).

REMOVE every object that stands up from the floor: containers, crates, pallets, tables, trees, plant beds, barriers, the reactor cage, lamps. Paint the floor that would be under and around them, with only a faint scuffed footprint where heavy objects stand. No object may be painted into the floor.

LOOK — like the concept map.jpg and the floor plates in hud.jpg:
- Dense, believable detail everywhere: plate seams, rivets, scratches, worn paint at edges, grime in corners, oil and coolant stains, drains, cable trays, small hatches, faded floor arrows.
- Dark overall: average brightness about 25–35 %, like a dim industrial deck. Colours stay muted; the zone colours above are hints, not saturated fills.
- Evenly lit, as a flat colour texture: NO light pools, NO glowing lamps, NO red emergency light, NO cast shadows of objects, NO bloom, NO fog, NO reflections. The game adds lighting itself.

FORBIDDEN: any text, letters, numbers, labels, zone names, logos, compass, legend, frame, watermark.

Square 1:1 image, the highest resolution available (2048 × 2048 or more).
```

If the result moves zones, adds objects or adds text, regenerate with: «перегенеруй: розкладка точно як у station-layout.jpg, лише підлога, без предметів і без написів».

## Where to put it

`docs/art-in/station-floor.png`. If you make several attempts, number them: `station-floor-2.png`, `station-floor-3.png`.

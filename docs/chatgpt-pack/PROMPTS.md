# HORIZON — prompts

Each command below is one image. Build the full prompt as: **shared block of the section + the entry**. Generate immediately, without questions.

---

## Section A. Turnaround sheets (characters and enemies)

### Shared block A (applies to every entry in this section)

```text
Generate ONE image: a character turnaround reference sheet for a 3D modeller.

LAYOUT
The same character is drawn four times, standing side by side in one horizontal row, left to right:
1. front view
2. left side view (profile)
3. back view
4. three-quarter front view

STYLE
Stylised hard-surface sci-fi game art matching the concept sheets in this folder: chunky readable shapes, clean bevelled edges, slight paint wear on plate edges, semi-realistic materials, dark charcoal base with one strong accent colour. Not cartoon, not anime, not photorealistic.

STRICT RULES
- Orthographic drawing, no perspective distortion, camera at mid-body height.
- All four figures the same height, on one shared baseline, evenly spaced, not overlapping.
- Identical proportions, details and colours in every view.
- The whole body visible with empty margin around it.
- Plain flat light-grey background (#D0D0D0). No floor, no scenery, no gradient.
- Flat neutral studio lighting. No cast shadows on the background, no rim light, no bloom, no smoke, no particles, no laser beams, no motion effects. Glowing parts (eyes, visor, lights) are drawn as flat bright colour without halo.
- No text, no labels, no arrows, no logos, no watermark, no frame.
- Wide 16:9 image, highest resolution available.
```

For humanoids add: `POSE: neutral A-pose in every view — standing straight, feet shoulder-width apart, arms about 30 degrees away from the body, hands empty and open. The weapon is drawn separately, once, in side view below or beside the figures.`

For robots, drones and creatures add: `POSE: neutral rest pose in every view — legs straight and evenly spread, arms/blades/wings fully extended and not overlapping the body, nothing folded or hidden.`

### Player classes (reference: `classes.jpg`, `crops/<name>.jpg`)

**`assault`** — humanoid.
`"ASSAULT": stocky, broad-shouldered soldier in bulky powered armour, about 6.5 heads tall. Dark charcoal undersuit and plates; bright red plates on shoulders, upper arms, knees, shins and toe caps; small light-grey accents. Fully enclosed angular helmet, dark grey with red top plates and a narrow horizontal glowing red visor slit. Layered chest plate with harness straps, ammo pouches on belt and thighs, compact backpack. Large angular pauldrons; the left one carries a small white chevron emblem (three stacked V shapes). WEAPON: bulky pulse rifle — dark grey body, short stock, thick barrel shroud, a row of small red lights along the side.`

**`engineer`** — humanoid.
`"ENGINEER": the stockiest of the crew, heavy armour. Dark charcoal base; orange plates on shoulders, forearms, knees and boots; a white-and-orange plate on the left shoulder with a gear emblem. Rounded dark helmet with an orange stripe on top and a narrow dark visor. A very large boxy backpack that rises above the shoulders, with a short antenna and side canisters. WEAPON: short heavy shotgun, dark grey with orange light strips. Draw separately, next to the weapon, the Engineer's shield: a translucent amber dome segment made of hexagonal cells.`

**`medic`** — humanoid.
`"MEDIC": the slimmest of the crew, light armour, athletic build. Dark grey undersuit; white chest and shoulder plates; bright green plates on forearms, hips, knees and shins; a green cross emblem on the chest. Rounded white-and-green helmet with a dark green visor. Belt with small pouches. WEAPON: compact pistol with a green light strip. Draw separately a small hovering healing drone: a flat disc with a ring around it and a green cross on top.`

**`tech`** — humanoid.
`"TECHNICIAN": medium build, armour between Medic and Assault in bulk. Dark grey base; bright blue plates on shoulders, forearms, thighs and shins; white triangle emblem on the left pauldron. Blue helmet with a dark visor and a thin antenna on the left side. Small backpack with cables running to the weapon arm. WEAPON: long electric arc gun — dark body with three bright blue coils along the barrel and two prongs at the muzzle.`

**`kid`** — humanoid, reference `crops/kid.png` (current in-game look; redesign it in the style of `classes.jpg`).
`"KID": a small, rounded, friendly-looking armoured figure, clearly shorter than the adult crew (about 4 heads tall), with a big round helmet and short limbs. Dark grey base with bright purple plates and a wide purple visor. Thick, soft, impact-proof looking armour with no sharp edges. WEAPON: a small toy-like blaster with purple lights. Draw separately a translucent purple spherical bubble shield made of large facets.`

### Enemies (reference: `enemies.jpg`, `crops/<name>.jpg`)

All enemies are robots in pale grey-white armour with dark joints, dark red secondary plates and glowing red eyes.

**`scout`** — robot. `"SCOUT": lean, fast biped with digitigrade (backward-knee) legs, about human height. Small wedge-shaped head with a tall forward spike and one red eye. Two long thin arms, each ending in a long curved sickle blade that hangs down past the knees. Narrow chest, exposed dark joints.`

**`gunner`** (labelled SHOOTER on the concept) — humanoid. `"SHOOTER": medium humanoid robot soldier in pale grey plates over a dark frame, round helmet-like head with a single red eye band. Holds nothing in the sheet. WEAPON: a long two-handed blaster with a red-lit barrel.`

**`wasp`** — drone. `"WASP": small hovering attack drone the size of a large bird. Sharp arrow-shaped pale hull, two pairs of thin blade-like wings swept back, one red eye at the front, a short gun barrel slung under the body. No legs.`

**`shell`** — robot. `"SHELL": huge slow mech, twice the height of a human and very wide. Massive blocky legs and arms in pale and dark-red plates. A boxy four-tube rocket pod on each shoulder. A large round glowing red core in the chest behind radial ribs; an identical exposed core on the back (its weak spot) — show it clearly in the back view.`

**`kamikaze`** — drone. `"KAMIKAZE": small hovering explosive drone shaped like an armoured teardrop pointing forward. Thick pale faceted armour over the nose and top, red glow in the seams and a bright red light under the nose, two short stubby side fins. The rear is less armoured and darker. No legs.`

**`spider`** — robot. `"SPIDER": wall-climbing robot with a compact pale segmented body and a small head with a cluster of red eyes. Six to eight thin two-segment legs with dark joints and pointed tips. Body roughly the size of a human torso; leg span about two metres.`

**`repairer`** — robot. `"REPAIRER": hunched, bulky support robot with a domed back and a low head with two red eyes. Thick arms ending in welding tools instead of hands. It carries a tall flat translucent blue energy shield plate — draw the shield separately beside the figures. It is the only enemy with blue on it.`

**`sniper`** — drone. `"SNIPER DRONE": thin hovering drone with a slim dart-like hull, small swept wings and one red eye. Under the hull hangs a very long rifle barrel, two to three times the length of the body. No legs.`

**`turret`** — robot. `"TURRET": stationary gun on a three-legged stand. Three thick straight legs with flat feet, a rotating boxy armoured head with a thick short cannon barrel, and a red sensor eye beside the barrel.`

**`swarm`** — drone. `"SWARM DRONE": one tiny spiky drone, palm-sized: a dark faceted body with four to six short red-tipped spikes and one red eye. Draw the single drone large in the four views; in a corner show a cluster of ten of them at small scale.`

**`foreman`** — robot, mini-boss. `"FOREMAN": large heavy construction robot, about one and a half human heights, squat and broad, pale and dark-red plates, small head with red eyes set low between the shoulders. From behind each shoulder rises a big yellow construction crane arm with black-and-yellow hazard stripes, each ending in a three-finger grabber claw. It is the only enemy with yellow on it.`

**`core`** — final boss. `"STATION CORE": a massive round machine eye assembled from station parts. Concentric rings of dark armour panels, hull plates and cables around a large bright red glowing sphere in the centre. Roughly six metres across. Views: front, side, back, three-quarter.`

---

## Section B. Seamless textures

### Shared block B (applies to every entry in this section)

```text
Generate ONE image: a seamless tileable game texture.

STRICT RULES
- Square image, highest resolution available.
- Viewed exactly from directly above (orthographic, zero perspective).
- Flat even lighting: no cast shadows, no light pools, no lamp glow, no highlights, no vignette. Only the surface's own colours and fine surface shading.
- The pattern fills the whole image edge to edge and tiles perfectly on all four sides: nothing may be cut in a visible way at an edge, and no unique eye-catching feature that would reveal the repetition.
- No text, no numbers, no logos, no signs, no objects lying on the surface.
- Style: hand-painted stylised sci-fi matching the concept art in this folder (`map.jpg`, `hud.jpg`) — dark, desaturated, crisp panel lines, slight wear.
```

### Station

**`floor-metal`** — `Subject: dark gunmetal floor of a space station cargo bay made of large rectangular plates, thin panel seams, rows of small bolts, light scratches and scuffs.`

**`floor-wet`** — `Subject: the same dark gunmetal plate floor, with irregular shallow puddles of water shown only as darker, smoother, slightly bluish patches (no reflections of lights).`

**`floor-lab`** — `Subject: clean laboratory floor of pale blue-grey tiles with thin darker joints and faint light-blue guide lines.`

**`floor-greenhouse`** — `Subject: dark metal grating floor with soil, moss and small leaves filling some of the gaps.`

**`floor-deck`** — `Subject: dark charcoal rubberised deck flooring with a fine anti-slip dot pattern and thin brass inlay lines.`

**`floor-reactor`** — `Subject: heavy dark steel floor plates with a fine diamond-tread pattern and thin dark-red warning lines along the plate edges.`

**`wall-panel`** — `Subject: station wall cladding of dark grey vertical panels with recessed seams, small vent slots and thin orange accent strips. Seen straight on.`

**`container-side`** — `Subject: corrugated shipping-container wall, dark red paint with chipped edges and light rust streaks. Seen straight on.`

**`container-top`** — `Subject: roof of a shipping container seen from above, dark red corrugated metal with reinforced edges, dust and scuff marks.`

**`crate`** — `Subject: lid of a sturdy sci-fi supply crate seen from above, dark olive-grey composite with a reinforced metal frame pattern.`

### Other maps

**`sand`** — `Subject: pale warm desert sand with soft wind ripples and a few tiny pebbles.`

**`rock`** — `Subject: layered reddish-brown canyon rock surface with cracks.`

**`snow`** — `Subject: packed bluish-white snow with subtle wind-carved ridges and a few ice patches.`

**`ice`** — `Subject: dark blue-green glacier ice with white cracks and frozen bubbles.`

**`forest-floor`** — `Subject: night-time magical forest ground: dark teal moss, fallen leaves, small roots and tiny pale glowing flowers.`

---

## Command list

Classes: `assault`, `engineer`, `medic`, `tech`, `kid`
Enemies: `scout`, `gunner`, `wasp`, `shell`, `kamikaze`, `spider`, `repairer`, `sniper`, `turret`, `swarm`, `foreman`, `core`
Textures: `floor-metal`, `floor-wet`, `floor-lab`, `floor-greenhouse`, `floor-deck`, `floor-reactor`, `wall-panel`, `container-side`, `container-top`, `crate`, `sand`, `rock`, `snow`, `ice`, `forest-floor`
Groups: `all classes`, `all enemies`, `all textures`, `list`

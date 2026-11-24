# HORIZON — round 2: fixes and new images

This file continues the work described in `README.md` and `PROMPTS.md` (same folder). Read those two first if you have not read them in this chat. The first round (32 images) was reviewed by the game's developer tools; the results are in the folder `round1/`. Everything not listed below was accepted — do not redo it.

Work through the tasks in order, one image per task, without asking questions. After each image give its file name and one Ukrainian sentence on whether it meets the rules. Answer in Ukrainian.

## What was accepted

- All 15 textures. Seams were fixed automatically; nothing to redo.
- Turnaround sheets: assault, engineer, medic, tech, kid, gunner, shell, wasp, kamikaze, spider, repairer, sniper, swarm, core. Keep these designs exactly: every new image below must match them.

## Part A. Three sheets to redo (3 images)

The sheets are cut into separate figures by a script that looks for empty background between them. Two sheets failed because figures touch or overlap; one has an inconsistent pose. Use shared block A from `PROMPTS.md` and the same entry text, plus the extra rule given here. Look at the current version in `round1/` and keep the design; change only what is listed.

**A1. `sheet-foreman.png`** — current version: `round1/sheet-foreman.jpg`.
Extra rule: `The four figures must NOT touch or overlap. Leave a clear strip of empty background at least as wide as one arm between neighbouring figures. To make room, draw the crane arms raised steeply upward and close to the body (not spread sideways), and draw each figure smaller.`

**A2. `sheet-turret.png`** — current version: `round1/sheet-turret.jpg`.
Extra rule: `The four figures must NOT touch or overlap. Leave a clear strip of empty background between neighbouring figures. In every view the cannon barrel is short enough, and the legs narrow enough, to stay inside the figure's own quarter of the image; draw each figure smaller if needed.`

**A3. `sheet-scout.png`** — current version: `round1/sheet-scout.jpg`.
Keep the front view exactly as it is. Extra rule: `The side view must be the same robot standing in the same upright pose as in the front view: body vertical, head level, not leaning or twisting. Legs in the side view show the backward-bending (digitigrade) knee clearly. Both arms hang straight down so the near blade covers the far one. The head spike points straight up in every view.`

## Part B. Five class portraits (5 images)

These go on the class-selection cards on the phone and in the lobby on the TV. Today the cards use the three-quarter figure cut from the turnaround sheet: a stiff A-pose with no weapon. Replace it with a hero pose.

Shared block for every portrait:

```text
Generate ONE image: a full-body hero portrait of a single game character.

The design must match the character's turnaround sheet in round1/ exactly: same armour shapes, same colours, same emblems, same helmet. Do not redesign anything.

POSE: confident combat-ready stance, three-quarter view facing slightly to the viewer's right, weight on one leg, weapon held in both hands (or as stated in the entry) and pointing down and to the side, not at the viewer. The whole body is visible from helmet top to boot soles.

STRICT RULES
- One character only, centred, filling about 85% of the image height.
- Plain flat light-grey background (#D0D0D0). No floor, no scenery, no gradient.
- Soft neutral studio lighting from the upper left. No cast shadow on the background, no rim light, no bloom, no smoke, no particles, no motion effects, no muzzle flash, no lightning.
- Nothing may be cut off by the image edge; leave empty margin on all sides.
- No text, no labels, no logos, no watermark, no frame.
- Square 1:1 image, highest resolution available.
```

**B1. `portrait-assault.png`** — sheet: `round1/sheet-assault.jpg`. Entry: `The red ASSAULT soldier holding the pulse rifle from his sheet across the body in both hands.`

**B2. `portrait-engineer.png`** — sheet: `round1/sheet-engineer.jpg`. Entry: `The orange ENGINEER with the large backpack, holding the shotgun from his sheet in both hands at hip level. No shield dome.`

**B3. `portrait-medic.png`** — sheet: `round1/sheet-medic.jpg`. Entry: `The green-and-white MEDIC holding the pistol from the sheet in the right hand, pointing down; the left hand is raised, palm up, and the small healing drone from the sheet hovers just above it.`

**B4. `portrait-tech.png`** — sheet: `round1/sheet-tech.jpg`. Entry: `The blue TECHNICIAN holding the long arc gun from the sheet in both hands, the three coils on the barrel shown as flat bright blue without any lightning.`

**B5. `portrait-kid.png`** — sheet: `round1/sheet-kid.jpg`. Entry: `The small purple KID standing happily with feet apart, the small toy blaster from the sheet in the right hand pointing down, the left hand waving. No bubble shield.`

## Command list for this round

`A1`, `A2`, `A3`, `B1`, `B2`, `B3`, `B4`, `B5`, and `all` (do all eight in order).

When the developer writes only «починай» or sends no command, do `all`.

At the end, pack the eight images into one ZIP with exactly the file names given above and offer it for download.

# HORIZON — round 3: back and side views of the hero poses

This continues `README.md`, `PROMPTS.md` and `ROUND2.md` (same folder). Answer in Ukrainian. Generate images without asking questions.

## Why

The five class portraits from round 2 (in `round2/`) are being turned into 3D models by an image-to-3D service. It only saw each character from the front, so the back of every model came out black. It needs the same character, in exactly the same pose, seen from behind and from the side.

## Task: 10 images

For each of the five portraits in `round2/` make two new images of **the same character frozen in the same pose**, as if a camera walked around a statue:

- `pose-<class>-back.png` — camera directly behind the character.
- `pose-<class>-side.png` — camera at the character's left side (we see their left shoulder).

Classes: `assault`, `engineer`, `medic`, `tech`, `kid`.

Shared rules for every image:

```text
Generate ONE image: the character from the attached portrait, in EXACTLY the same pose, seen from a different camera position.

- Same character design, armour, colours, emblems and weapon as in the portrait. Do not redesign anything.
- Same pose: same leg stance, same arm positions, the weapon held the same way. Only the camera moves.
- Back view: we see the back of the helmet, the backpack, the backs of the legs; the weapon is partly hidden by the body exactly as it would be.
- Side view: strict profile from the character's left.
- The back of the armour is as detailed as the front: plates, straps, pouches, the backpack unit, class-colour accent plates on the backs of the shoulders, calves and heels. It must not be plain black.
- The whole body is visible from helmet top to boot soles, centred, filling about 80% of the image height, with empty margin on all sides.
- Plain flat light-grey background (#D0D0D0). No floor, no scenery, no gradient.
- Soft neutral studio lighting, evenly lit, no dark unlit areas. No cast shadow on the background, no rim light, no bloom, no smoke, no particles.
- No text, no labels, no logos, no watermark, no frame.
- Square 1:1 image, highest resolution available.
```

Per-class reminders of what is on the back (match the turnaround sheets in `round1/`, back view):

- **assault** — compact dark backpack unit, red plates on the backs of the shoulders and calves.
- **engineer** — the very large boxy backpack with antenna and side canisters dominates the back.
- **medic** — slim back with a small white-and-green pack; the healing drone still hovers above the raised left hand.
- **tech** — small backpack with cables to the weapon arm, antenna on the helmet.
- **kid** — rounded back of the purple suit, round helmet with the antenna ball on top.

## Order and delivery

Work in this order: assault back, assault side, engineer back, engineer side, medic back, medic side, tech back, tech side, kid back, kid side. After each image give its file name and one Ukrainian sentence on whether the pose matches the portrait. If the pose clearly differs from the portrait, regenerate once.

At the end pack the ten images into one ZIP with exactly these file names and offer it for download.

# HORIZON — art brief for an image-generation assistant

You are helping a solo developer improve the art of a browser game. This folder (or ZIP archive) is everything you need. Read this file and `PROMPTS.md` completely, look at the reference images, then follow the rules below. The developer writes in Ukrainian; answer in Ukrainian, but generate images from the English prompts.

## First steps (do this before anything else)

1. If you received a ZIP archive, extract it with your code tool and list the files. If you received a link to the folder, open `README.md`, `PROMPTS.md` and the four concept images from it.
2. Read `README.md` (this file) and `PROMPTS.md` in full.
3. Open and look at `classes.jpg`, `enemies.jpg`, `map.jpg`, `hud.jpg`, and the close-ups in `crops/`. If you cannot view an image, do not stop and do not ask for it: the text descriptions in `PROMPTS.md` are complete on their own.
4. Reply in Ukrainian with exactly this and nothing more: one sentence confirming you have read the brief, then the command list from the end of `PROMPTS.md`, then the question «З чого почати?». If the developer's first message already contains a command, skip the question and generate that image right away.
5. The file `HOW_TO_USE_UA.md` is a note for the developer, not for you.

## The game

"Горизонт" (Horizon) is a top-down co-op wave shooter for 1–4 players on one shared screen (TV or laptop); phones are the controllers. The players are a four-person crew (plus a child-friendly fifth class) defending an orbital research station against waves of hostile robots, a mini-boss and a final boss. The camera looks down at the arena from above at an angle, so characters are small on screen: silhouette and colour blocks matter more than tiny detail.

## Reference images (the target art style)

| File | What it shows |
| --- | --- |
| `classes.jpg` | The four player classes: Assault (red), Engineer (orange), Medic (green), Technician (blue) with their weapons |
| `enemies.jpg` | All twelve enemy types, including the mini-boss Foreman and the final boss Station Core |
| `map.jpg` | The station arena from above: Cargo Bay (north), Laboratory (east), Greenhouse (south), Observation Deck (west), Reactor Hall (centre) |
| `hud.jpg` | A target in-game frame: lighting, mood, how characters look in play |
| `crops/*.jpg` | One close-up per character or enemy, cut from the sheets above |
| `crops/kid.png` | The fifth class "Kid" as it looks in the game today (no concept art exists) |

Everything you generate must look as if it belongs on these sheets: stylised hard-surface sci-fi, chunky readable shapes, clean bevelled edges, light paint wear, dark charcoal base colours with one strong accent colour per character, glowing red eyes on enemies. Not cartoon, not anime, not photorealistic.

## What the developer needs from you

Two kinds of images, both described in detail in `PROMPTS.md`:

1. **Turnaround sheets** — one character or enemy drawn four times in a row (front, left side, back, three-quarter) on a plain grey background. A 3D modeller will build the model from this sheet, so the four views must show the same design with the same proportions and colours.
2. **Seamless textures** — square tiling images of floors, walls and props seen straight from above, with flat lighting. They are applied to 3D surfaces in the game.

## How to work

- The developer sends a short command, for example `assault`, `scout`, `floor-metal`. Find the matching entry in `PROMPTS.md`, combine it with the shared rules of its section, and **generate the image immediately**. Do not ask clarifying questions and do not describe the image in text first.
- Generate one image per command. If the developer sends several commands, generate them one after another.
- Use the concept art in this folder as the source of truth for the design. The text description is a complete fallback and a checklist. When generating a character, open its close-up `crops/<command>.jpg` first if you can.
- After each image, check it yourself against the "Strict rules" of the section and say in one or two Ukrainian sentences what does not comply (for example: views differ in armour detail, shadow on the background, texture edge will not tile). If it clearly fails, offer to regenerate.
- Never add text, labels, arrows, logos, watermarks or frames to an image.
- Commands `all classes`, `all enemies`, `all textures` mean: go through that whole section in order, one image each.
- The command `list` means: print the list of available commands from `PROMPTS.md`.

## File names the developer will use when saving

`sheet-<name>.png` for turnaround sheets (for example `sheet-assault.png`) and `tex-<name>.png` for textures (for example `tex-floor-metal.png`). Mention the suggested file name under each image.

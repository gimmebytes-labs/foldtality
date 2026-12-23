# 🪶 FOLDTALITY (iFold Edition)

A satirical physics browser game in a toon / low-poly style. You fold a sheet of paper exponentially thicker ($d = 0.1\,\text{mm} \cdot 2^n$), then throw it at origami birds, drones, an airliner and finally a folding iPhone that really does not want to be folded.

## 🌐 Live URL

👉 **[https://faltality.gimmebytes.com](https://faltality.gimmebytes.com)**

## 🎯 How it plays

Every throw has three beats:

1. **Fold (table view).** Press <kbd>F</kbd> to start a crease and <kbd>F</kbd> again to commit it while the needle is in the sweet spot.
   - **Crease Chain:** perfect creases stack a chain (+25 % points per step, +1 damage from ×3). A sloppy crease breaks it. The sweet spot gets narrower with every fold and every chain step.
   - **Tear stress:** every fold adds stress, more for sloppy creases. At 100 % the sheet tears and you lose it.
   - The fold count decides the archetype: sheet, glider, dart, comet. Higher archetypes deal more damage but drift less with the wind.
2. **Aim (sky view).** Press <kbd>Space</kbd> to look up. iAim locks onto a target, <kbd>T</kbd> cycles targets, the arrow keys nudge the aim.
3. **Focus & fire.** Hold <kbd>Space</kbd>: the focus ring pulses. Release it when the ring meets the inner circle for a **Perfect Focus** (×1.5 points, +1 damage, strong homing). Wind is shown at the top right and pushes light sheets off course.

Hits trigger hit-stop, screen shake, sparks, shockwaves and damage numbers. The follow cam chases the sheet and the impact cam frames the hit.

## 🗺️ Campaign

| # | Level | Setting | Goal |
| --- | --- | --- | --- |
| 1 | **Backyard Blitz** | Sunny English garden | Hit 3 origami birds with 6 sheets. Bonus targets: cat, car, sheep, grill. |
| 2 | **Skyline Express** | Rooftop at golden hour, strong crosswind | Down the FL-404 airliner and 2 drones. Bonus targets: billboard, blimp, flamingo. |
| 3 | **One More Thing** | Apple Park keynote at night | Defeat the iPhone Duo boss with 14 sheets. |

**Boss: iPhone Duo (12 HP, three phases)**

- **Phase 1 · Ceramic Shield:** sheets with fewer than 4 folds bounce off unless the shot is a Perfect Focus.
- **Phase 2 · The Unfolding:** the phone opens and exposes its hinge core. A Perfect Focus hits it for double damage.
- **Phase 3 · Overclocked:** faster movement and faster rays.
- **Unfold Ray:** the boss charges a ray at your table that unfolds your sheet. Hit the boss while it charges to interrupt it (+1 damage, bonus points).

Each level awards up to 3 stars. The star criteria are shown in the mission panel.

## ⌨️ Controls

| Key | Action |
| --- | --- |
| <kbd>F</kbd> | Start / commit a crease; back to the table while aiming |
| <kbd>Space</kbd> | Aim; hold to focus, release to throw |
| <kbd>T</kbd> | Next target |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> | Nudge pitch / yaw |
| <kbd>U</kbd> | Switch material (paper / tin foil, unlocked at 1,500 points) |
| <kbd>C</kbd> | Re-center the camera on the table |
| <kbd>A</kbd> | iAim gag: shows "iAim: OFF" for a moment and turns itself back on |
| <kbd>R</kbd> | Take a fresh sheet |
| <kbd>M</kbd> | Menu |
| <kbd>K</kbd> | Controls overlay |
| <kbd>Esc</kbd> | Close overlays / back to the table |

On touch devices, hold anywhere to focus and release to throw.

## 🛠️ Technology

- **Three.js** with a custom toon material, ink outlines (depth-edge pass), bloom and a color-grade pass (`src/postfx.ts`). Add `?fx=0` to the URL to turn post-processing off.
- Gradient sky dome, procedural clouds and canvas textures (`src/sky.ts`, `src/textures.ts`), one preset per level.
- **Vite & TypeScript.**
- **Web Audio API**: all sounds are synthesized at runtime (`src/sound.ts`). There are no audio files.

## 🚀 Local development

Use the make targets (see [AGENTS.md](AGENTS.md)):

```bash
make install   # install dependencies
make dev       # start the dev server
make build     # type-check and build
make test      # Playwright end-to-end tests
```

`scripts/shoot.sh <outdir>` captures QA screenshots of all three levels, the boss phases and the finale.

## 🐳 Docker

```bash
make docker-build
make docker-run   # serves on http://localhost:8080
```

## 🎨 Credits & licenses

- **Hero assets** (iPhone Duo, Apple Park ring, keynote stage, skyline kit, folding table) are built from code with Blender/`bpy` (`scripts/assets/`, `make assets`).
- **Organic props** (table props, cottage, trees, sheep, cat, grill, car, rooftop kit, FL-404 airliner, blimp, billboard) were generated with fal.ai Image→3D and finished by the same pipeline (`public/assets/props/`).
- **Origami birds, drones, paper and the level terrain** are procedural Three.js geometry (`src/models/`).
- **Audio:** procedurally synthesized with the Web Audio API.

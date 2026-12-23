# 🎨 FOLDTALITY: Art Style Plan

This document describes the visual direction of **Foldtality** and how it is built in Three.js. The target is the storybook cel-shading look of *Untitled Goose Game* and modern low-poly indie games, pushed to "keynote trailer" polish with post-processing.

## 1. Unity WebGL vs. Three.js

Unity 6 with URP (Shader Graph for cel shading and outlines, Cinemachine for camera moves) could export the same look to WebGL and would open Steam, Switch and mobile later. The WebGL build would still be served from the existing Docker/Nginx container.

For the browser game we stay on **Three.js**: no engine download, instant load, and the look below is reachable with little overhead.

## 2. The four pillars

```mermaid
graph LR
    A[Art style pillars] --> B[1. Toon shading<br/>stepped light]
    A --> C[2. Ink outlines]
    A --> D[3. Palette<br/>per-level presets]
    A --> E[4. Light, sky & grade]
```

### Pillar 1: Toon shading with discrete tone steps

- `createToonMaterial()` (`src/materials.ts`) wraps `THREE.MeshToonMaterial` with a 3–4 step `gradientMap` (full light, half shadow, core shadow). It also supports `map`, `emissive` and `emissiveMap`.
- GLB models get the same gradient through `modelLoader.load()` (`src/assetLoader.ts`).

### Pillar 2: Ink outlines

- `InkOutlinePass` in `src/postfx.ts` detects depth edges on a depth-texture render target and draws dark silhouettes. The strength is set per level preset.

### Pillar 3: Palette

- **Garden:** moss green lawn, honey wood table (`#d29858`), clear blue sky, brick red and cream for fences and houses, natural paper white (`#fdfbf7`).
- **Skyline:** golden hour orange and violet, warm window grids, neon accents.
- **Apple Park:** magenta and indigo night sky, white glass ring, keynote stage light.

### Pillar 4: Light, sky & grade

- `SKY_PRESETS` in `src/sky.ts` define per level: sky gradient, sun disc, fog, sun and hemisphere light, exposure and the color grade.
- `SkyDome` renders the gradient, sun and stars; `CloudField` builds procedural toon clouds.
- `PostFX` adds bloom and a grade pass (vignette, saturation, contrast, split tone, flash, chromatic aberration, grain). `?fx=0` turns it off for debugging or weak GPUs.

## 3. Status

| Step | Task | Modules | Status |
| :--- | :--- | :--- | :--- |
| 1 | Toon gradient map & material factory | `src/materials.ts` | ✅ |
| 2 | Garden palette & lighting | `src/models/environment.ts` | ✅ |
| 3 | Paper & bird toon conversion | `src/models/paper.ts`, `src/models/birds.ts` | ✅ |
| 4 | Ink outlines | `src/postfx.ts` | ✅ |
| 5 | Sky domes, clouds, canvas textures, per-level presets | `src/sky.ts`, `src/textures.ts` | ✅ |
| 6 | Bloom & color grade, hit flashes | `src/postfx.ts`, `src/game.ts` | ✅ |
| 7 | Manga ink frames on Perfect Focus, chain ×3+, boss phase change and finale (`postfx.inkFrame`) | `src/postfx.ts` | ✅ |
| 8 | Diorama tilt-shift in the table view, sharp band follows the sheet (`SkyPreset.tiltShift`) | `src/postfx.ts`, `src/sky.ts` | ✅ |
| 9 | Image-based lighting baked from each sky (`SkyEnvironment`, `SkyPreset.envIntensity`); MeshStandardMaterial only, skipped on software renderers or with `?ibl=0` | `src/sky.ts` | ✅ |
| 10 | Mist banks at flight altitude in three parallax layers; flying through one gives a soft white-out puff (`CloudField.mistDensityAt`) | `src/sky.ts`, `src/game.ts` | ✅ |
| 11 | Macro shot with real depth of field at fold 9+ (needs a GPU measurement first) | `src/game/cameraRig.ts` | open |
| 12 | Performance pass (stable 60 FPS on mid-range laptops) | all | open |

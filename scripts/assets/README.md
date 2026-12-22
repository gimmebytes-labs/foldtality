# Asset-Pipeline (Blender/`bpy` → `gltf-transform`)

Alle Hero-Assets entstehen reproduzierbar aus Skripten und landen als kompakte, Draco-komprimierte GLBs in `public/assets/`. Zwei Builds hintereinander liefern byte-identische Dateien.

```
make assets           # alle Modelle aus manifest.json bauen → public/assets/*.glb
make assets-preview   # EEVEE-Preview-Renders → scripts/assets/.build/preview/*.png
make gpu-verify       # Production-Build auf echter Mac-mini-GPU: Screenshots + FPS
```

Voraussetzungen: Blender 5.x (`brew install --cask blender --appdir=~/Applications`, oder `BLENDER=/pfad/zu/blender`), Node 20+. `gltf-transform` läuft gepinnt per `npx @gltf-transform/cli@4.5.1`, eine globale Installation ist nicht nötig.

## Ablauf

1. **Modell** (`models/*.py`): baut Geometrie mit den Helfern aus `lib/ftasset.py`. Materialien kommen aus `palette.json`.
2. **Finish** (`ftasset.finish`, gleicher Schritt für eigene Modelle und Importe):
   - Modifier anwenden, Rotation/Skalierung einbacken (überall Skalierung 1)
   - optional einheitlich auf Zielhöhe skalieren (`--height`, Meter)
   - Pivot unten-mittig (x/y zentriert, min z = 0)
   - Normalen: geschlossene, invertierte Meshes werden gedreht (Import) bzw. brechen den Build ab (eigene Modelle)
   - Bevel-Check: Kanten über 65° werden gezählt, Ziel sind 0. Alle eigenen Modelle haben 0.
   - Polycount-Budget: Import → Decimate aufs Budget, eigenes Modell → Build schlägt fehl
   - Import: Roughness/Metallic auf Palette-Default (0.8 / 0)
3. **Export** als GLB (Blender ist Z-up, der Exporter dreht auf Y-up). Custom Properties werden zu `userData` in three.js.
4. **Optimize**: `gltf-transform optimize --compress draco --texture-compress webp`. Für eigene Modelle sind `flatten/join/instance/palette/simplify` aus, damit benannte Teile animierbar bleiben (Flags in `manifest.json`).
5. **Validate**: Khronos-Validator auf das rohe und das optimierte GLB. Jeder Fehler (Severity 0) bricht ab.

Zwischenstände (rohe GLBs, JSON-Reports, Previews) liegen in `scripts/assets/.build/` und sind gitignored.

## Image→3D-GLBs einspielen

```
node scripts/assets/pipeline.mjs import ~/Downloads/rodin_sheep.glb --name sheep --height 0.9 --budget 6000
```

Das schreibt `public/assets/sheep.glb` und den Report `scripts/assets/.build/report/sheep.json`. Mit `--keep-nodes` bleibt die Node-Struktur erhalten, das braucht z. B. ein Grill mit separatem Deckel. Ohne den Flag dürfen Meshes zusammengeführt werden (weniger Draw Calls). Getestet mit `public/models/sedan.glb` (2032 → 484 Dreiecke bei `--budget 500`).

Einschränkung: Viele Image→3D-Meshes haben getrennte Vertices pro Fläche. Dort findet der Bevel-Check keine Kanten, für Importe ist er also nur ein Hinweis.

## Assets

| Datei | Inhalt | Dreiecke / Budget | Größe |
|---|---|---|---|
| `iphone_duo.glb` | Boss, Rest-Pose aufgeklappt, 19 benannte Meshes | 8 692 / 15 000 | 44 KB |
| `apple_park_ring.glb` | Ring, Radius 72 m, 15 m hoch (Spielmaßstab) | 33 504 / 45 000 | 67 KB |
| `keynote_stage.glb` | Bühne 26 × 9 m, Screen 22 × 11 m | 5 806 / 15 000 | 26 KB |
| `skyline_kit.glb` | 4 stapelbare Module auf 6 × 6 m Grundfläche | 15 648 / 30 000 | 61 KB |
| `folding_table.glb` | Klapptisch, Tischplatte exakt auf 1,20 m, Holz-Textur (WebP) | 5 036 / 8 000 | 20 KB |

**iPhone Duo, Node-Baum** (`gltf.scene.getObjectByName(...)`):

```
iphone_duo
  hinge_core                  Scharnier + Kappen (Weak-Spot-Ziel)
  phase2_weak_spot_ring       Leuchtring vor dem Scharnier
  half_left                   Pivot auf der Scharnierachse, Falten = rotation.y
    half_left_body, screen_left, back_left, phase3_heat_fins
  half_right                  Pivot auf der Scharnierachse
    half_right_body, screen_right, back_right, dynamic_island, camera_bump, camera_lenses, camera_flash
  phase1_shield               Gruppe für den Orbit drehen
    shield_plate_0 … shield_plate_5
```

Die Screens teilen sich eine Canvas: `screen_left` nutzt u 0–0,5, `screen_right` u 0,5–1. Material `ft_screen` gegen die `CanvasTexture` tauschen. Das Keynote-`stage_screen` hat UV 0–1.

**Skyline-Kit:** `facade_base` (4,2 m), `facade_floor` (3,2 m, stapelbar), `facade_roof` und `facade_crown`. Jedes Modul hat seinen Pivot unten-mittig. In der Datei stehen die Module nebeneinander, im Spiel also klonen und `position` neu setzen. Die Fenster nutzen `ft_window_lit` und `ft_window_dark`.

## Einbindung im Spiel (Hinweis für `src/`)

Die GLBs sind Draco-komprimiert. `src/assetLoader.ts` braucht dafür einen `DRACOLoader`, die Decoder liegen in `three/examples/jsm/libs/draco/gltf/`. `scripts/gpu-verify.mjs --assets` zeigt, wie das geht. Außerdem wandelt der Loader GLB-Materialien heute in Toon um. Für den Soft-PBR-Look sollen die `MeshStandardMaterial` erhalten bleiben (GIMME-82).

## Farben nachziehen

Alle Farben, Roughness- und Emissive-Werte stehen in `palette.json`. Wert ändern und `make assets` neu laufen lassen, dann sind alle Modelle aktualisiert. Die Materialnamen (`ft_<key>`) bleiben dabei stabil.

## GPU-Verify (`scripts/gpu-verify.mjs`)

Startet `vite preview` auf `dist/`, Playwright-Chromium mit ANGLE Metal und ohne rAF-Drosselung (`--disable-gpu-vsync --disable-frame-rate-limit`, Backgrounding aus). Es misst pro Level FPS, p50 und p95 über 5 s und macht Screenshots vom Tisch und vom Zielen. Mit `--assets` rendert es zusätzlich jedes GLB aus `public/assets/` in einem minimalen three.js-Viewer (Draco + IBL). Ergebnis: `screenshots/gpu-verify/report.json` plus PNGs. Bei einem Software-Renderer (SwiftShader) bricht der Lauf ab.

Optionen: `--build` (vorher `npm run build`), `--headed`, `--levels 1,3`, `--seconds 10`, `--out <dir>`. Die FPS laufen ohne Vsync, Werte über 60 sind also normal. Sie taugen für Vorher/Nachher-Vergleiche auf derselben Maschine, nicht als absolute Zahl.

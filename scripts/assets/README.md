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
2. **Finish** (`ftasset.finish` in `lib/ftasset.py`):
   - Modifier anwenden, Rotation/Skalierung einbacken (überall Skalierung 1)
   - Pivot unten-mittig (x/y zentriert, min z = 0)
   - Normalen: geschlossene, invertierte Meshes brechen den Build ab
   - Bevel-Check: Kanten über 65° werden gezählt, Ziel sind 0. Alle eigenen Modelle haben 0.
   - Polycount-Budget: über dem Budget schlägt der Build fehl
3. **Export** als GLB (Blender ist Z-up, der Exporter dreht auf Y-up). Custom Properties werden zu `userData` in three.js.
4. **Optimize**: `gltf-transform optimize --compress draco --texture-compress webp`. Für eigene Modelle sind `flatten/join/instance/palette/simplify` aus, damit benannte Teile animierbar bleiben (Flags in `manifest.json`).
5. **Validate**: Khronos-Validator auf das rohe und das optimierte GLB. Jeder Fehler (Severity 0) bricht ab.

Zwischenstände (rohe GLBs, JSON-Reports, Previews) liegen in `scripts/assets/.build/` und sind gitignored.

## Image→3D-GLBs einspielen

Importe (fal.ai-Props und alles andere von außen) laufen durch genau einen Finish: `finish_import.py`, aufgerufen über `finishImport()` in `pipeline.mjs`. `fal-props.mjs` nutzt dieselbe Funktion, ein eigenes Finish-Skript gibt es nicht mehr.

```
node scripts/assets/pipeline.mjs import ~/Downloads/rodin_sheep.glb --name sheep --height 0.9 --budget 6000
```

Das schreibt `public/assets/sheep.glb` (anderes Ziel mit `--out`) und den Report `scripts/assets/.build/report/sheep.json`. Schritte:

- Meshes zu einem Objekt `<name>` zusammenführen (`--keep-nodes`: getrennt lassen, Namen aus der Quelldatei)
- optional Grundriss ausrichten (`--long-axis x|y`) plus `--yaw <Grad>`
- einheitlich skalieren: `--fit height|max --size <m>`, Kurzform `--height <m>`
- Pivot unten-mittig, Vertices verschweißen, lose Splitter entfernen, Decimate aufs `--budget`, Smooth-by-Angle (50°)
- matte PBR: Metallic 0, Roughness in 0.78–0.85, keine Metallic-Roughness- oder Emissive-Maps
- `--split-lid`: Deckel an der breitesten Naht als `<name>_lid` abtrennen (Grill)
- Optimize mit `manifest.json` → `optimize.import` und `--texture-size` (`--texture`, Default 1024), danach Validator auf rohes und optimiertes GLB

Ursprünglich mit dem Kenney-`sedan.glb` getestet (2032 → 490 Dreiecke bei `--budget 500`; mit `--keep-nodes` bleiben Karosserie und 4 Räder getrennt; die Kenney-Modelle unter `public/models/` sind seit GIMME-88 entfernt). Die 18 Props in `public/assets/props/` kommen mit dem gemeinsamen Finish byte-identisch heraus (`node scripts/assets/fal-props.mjs finish`).

Einschränkung: Viele Image→3D-Meshes haben getrennte Vertices pro Fläche. Das Verschweißen fängt das größtenteils ab, einen Bevel-Check gibt es für Importe nicht.

## Assets

| Datei | Inhalt | Dreiecke / Budget | Größe |
|---|---|---|---|
| `iphone_duo.glb` | Boss, Rest-Pose aufgeklappt, 19 benannte Meshes | 8 692 / 15 000 | 44 KB |
| `apple_park_ring.glb` | Ring, Radius 72 m, 15 m hoch (Spielmaßstab) | 33 504 / 45 000 | 67 KB |
| `keynote_stage.glb` | Bühne 26 × 9 m, Screen 22 × 11 m | 5 806 / 15 000 | 26 KB |
| `skyline_kit.glb` | 4 stapelbare Module auf 6 × 6 m Grundfläche | 15 648 / 30 000 | 61 KB |
| `folding_table.glb` | Klapptisch, Tischplatte exakt auf 1,20 m, Holz-Textur (WebP) | 5 036 / 8 000 | 20 KB |
| `bird_crane.glb` | Origami-Kranich (Level-1-Ziel `goose`), Papier + Crease-AO | 91 / 150 | 8 KB |
| `bird_pigeon.glb` | Origami-Taube (Level-1-Ziel), Papier + Crease-AO | 70 / 150 | 12 KB |
| `bird_seagull.glb` | Origami-Möwe (Level 2), Papier + Crease-AO | 84 / 150 | 11 KB |
| `bird_swarm.glb` | Schwarm-LOD für die instanzierten Tauben (`src/game/flock.ts`) | 24 / 60 | 3 KB |
| `courier_drone.glb` | Spielzeug-Kurierdrohne (Level-2-Ziel) mit Rotoren und Paket | 7 256 / 8 000 | 36 KB |
| `t1_gate_facade.glb` | Terminal 1: Gate-Fassade 24 m mit Glasfront, Gate-Schild (Canvas-UV) und schwenkbarer Fluggastbrücke | 6 482 / 30 000 | 29 KB |
| `t1_control_tower.glb` | Terminal 1: Kontrollturm ~31 m, Radar dreht separat, Warnlicht | 13 436 / 15 000 | 45 KB |
| `t1_deck_railing.glb` | Terminal 1: Aussichtsdeck-Kit (4-m-Geländer, Endpfosten, Münzfernglas) | 3 592 / 8 000 | 21 KB |
| `t1_runway_lights.glb` | Terminal 1: Befeuerungs-Kit (Randfeuer, Taxi-Stud, Anflugbalken, PAPI, Schild) | 3 798 / 6 000 | 25 KB |
| `t1_suitcase_kit.glb` | Terminal 1: 4 Koffer als einzelne Nodes für den Gepäckwagen | 8 164 / 9 000 | 37 KB |
| `t1_pushback_tug.glb` | Terminal 1: Pushback-Schlepper (bpy statt fal.ai, s. u.), Räder als Nodes | 4 096 / 10 000 | 17 KB |
| `hl_office_shell.glb` | Hype Lab: Büro-Raumrahmen 16 × 11 m, Glaswand mit Tür, Lichtleisten | 4 180 / 20 000 | 23 KB |
| `hl_desk_kit.glb` | Hype Lab: Arbeitsplatz (Tisch, 2 Monitore mit Canvas-UV, Drehstuhl) | 3 468 / 15 000 | 25 KB |
| `hl_whiteboard.glb` | Hype Lab: Whiteboard „Move fast and fold things“ (Text als Geometrie) | 4 506 / 20 000 | 23 KB |
| `hl_holo_projector.glb` | Hype Lab: Hologramm-Sockel mit transparentem Lichtkegel (BLEND) und `holo_anchor` | 7 020 / 8 000 | 26 KB |
| `cl_server_rack.glb` | The Cloud: Serverrack mit 3 LED-Gruppen (teal/amber/coral) und Tür | 4 712 / 12 000 | 17 KB |
| `cl_cooling_pod.glb` | The Cloud: Kühl-Pod mit drehbarem Lüfter | 10 156 / 12 000 | 38 KB |
| `cl_cloud_island.glb` | The Cloud: schwebende Wolkeninsel, Pivot = Deck-Oberkante | 9 056 / 20 000 | 30 KB |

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

Die Screens teilen sich eine Canvas: `screen_left` nutzt u 0–0,5, `screen_right` u 0,5–1. Material `ft_screen` gegen die `CanvasTexture` tauschen. Das Keynote-`stage_screen` hat UV 0–1. Damit die UVs den Optimize-Schritt überleben (`ft_screen` hat keine Textur), läuft er für eigene Modelle mit `--prune-attributes false`. Die UVs liegen in glTF-Konvention (v = 0 oben); `prepareScreenUv()` in `src/assetLoader.ts` dreht V für die `CanvasTexture` (flipY) einmal um.

**Origami-Vögel** (`models/bird_*.py`, Helfer in `lib/origami.py`): Formen werden in three.js-Achsen notiert (`P(x, oben, vorne)`), jede Facette ist eine echte, flach schattierte Falte. Papier ist einseitig und doppelseitig gerendert, mit gebackener Faser-Textur pro Palettenfarbe. Die Crease-AO wird per Raycast (BVH, deterministisch) in eine Corner-Color geschrieben und als `COLOR_0` exportiert (`finish(..., vertex_colors=True)`). Der Pivot bleibt in der Körpermitte (`pivot="origin"`).

```
bird_crane | bird_pigeon | bird_seagull
  body                        Körper (+ Schwanz)
  head                        Pivot am Hals, Nicken = rotation.x
  wing_l, wing_r              Pivot an der Flügelwurzel, Flügelschlag = rotation.z
```

`bird_swarm` ist ein einziges Mesh. Das Flügelgewicht für den Flap-Shader berechnet `flock.ts` aus dem Abstand zur Körperachse (|x| > 0,1 m), ein eigenes Attribut muss den Export also nicht überleben.

**Courier-Drohne:** `drone_body`, `drone_frame`, `rotor_0` … `rotor_3` (Pivot auf der Motorachse, Drehen = rotation.y) und `parcel` (Pivot an den Gurten). Bei einem Treffer löst `birds.ts` das Paket ab und lässt es separat fallen.

**Skyline-Kit:** `facade_base` (4,2 m), `facade_floor` (3,2 m, stapelbar), `facade_roof` und `facade_crown`. Jedes Modul hat seinen Pivot unten-mittig. In der Datei stehen die Module nebeneinander, im Spiel also klonen und `position` neu setzen. Die Fenster nutzen `ft_window_lit` und `ft_window_dark`.

## Neue Welten (GIMME-97): Animations-Nodes

Alle Set-Pieces liegen über `ASSETS.worlds.{terminal1,hypeLab,cloud}` in `src/assetLoader.ts`, die fal.ai-Props über `ASSETS.props`. Pivot unten-mittig, wenn nicht anders angegeben. Kits (Geländer, Befeuerung, Koffer) liegen nebeneinander entlang X: Modul-Node klonen und `position` neu setzen.

| Asset | Nodes für Animation / Gameplay |
|---|---|
| `t1_gate_facade` | `jet_bridge` (Pivot Rotunde, Schwenk = rotation.y), `gate_sign` (Canvas-UV) |
| `t1_control_tower` | `tower_radar` (Spin = rotation.y), `tower_beacon` (Blinken über emissiveIntensity) |
| `t1_deck_railing` | `railing_segment`, `railing_end_post`, `deck_viewer` > `deck_viewer_head` (Pan/Tilt) |
| `t1_runway_lights` | `edge_light`, `taxi_light`, `approach_bar`, `papi_unit`, `runway_sign`; Leuchtteile `*_lamp(s)` mit eigenem Material, `runway_sign_face` (Canvas-UV) |
| `t1_suitcase_kit` | `suitcase_0` … `suitcase_3` (Pivot je Koffer unten-mittig, zum Stapeln auf `baggage_cart` und Wegschleudern) |
| `t1_pushback_tug` | `tug_wheel_0` … `tug_wheel_3` (Rollen = rotation.x), `tug_beacon` |
| `hl_office_shell` | `office_glass_door` (Scharnier, rotation.y), `office_ceiling_lights` (Flackern), Bodenoberkante 0,2 m |
| `hl_desk_kit` | `workstation` (klonen), `monitor_screen_0` (u 0–0,5) / `monitor_screen_1` (u 0,5–1), `chair` (Drehen = rotation.y) |
| `hl_whiteboard` | `whiteboard_surface` (Canvas-UV), `whiteboard_headline` |
| `hl_holo_projector` | `holo_emitter`, `holo_beam` (BLEND, alpha 0,32), `holo_anchor` (Empty auf 1,9 m für das „AGI“-Hologramm) |
| `cl_server_rack` | `rack_leds_teal` / `rack_leds_amber` / `rack_leds_coral` (je eigenes Emissive-Material), `rack_door` (Ruhepose offen, rotation.y → 0 schließt) |
| `cl_cooling_pod` | `cooling_fan` (Spin = rotation.y), `cooling_glow` |
| `cl_cloud_island` | Pivot = Mitte der Deck-Oberfläche (y = 0), Wolkenunterseite hängt darunter |

fal.ai-Props (ein Mesh pro Prop, Gruppe `terminal1` / `hype_lab` / `the_cloud` in `props.json`): `baggage_tug`, `baggage_cart`, `follow_me_car`, `catering_truck`, `robot_vacuum`, `espresso_machine`, `foosball_table`, `agi_core`, `maintenance_bot`. Den Pushback-Schlepper gibt es nur als bpy-Modell (`t1_pushback_tug`): zwei fal.ai-Versuche lieferten trotz Prompt Pickup-Trucks statt eines kniehohen Schleppers. Der Import-Finish entfernt Emissive-Maps; das Glühen des `agi_core`-Kristalls und den Dampfstoß der Kaffeemaschine baut die Welt selbst (Punktlicht/Bloom bzw. Partikel an der Bounding-Box).

Kontaktblätter pro Welt auf echter GPU: `node scripts/world-sheets.mjs [--out screenshots/worlds]`.

## Einbindung im Spiel (Hinweis für `src/`)

Die GLBs sind Draco-komprimiert. `src/assetLoader.ts` lädt sie mit einem gebündelten `DRACOLoader` (kein CDN) und behält die `MeshStandardMaterial` der GLBs (Soft PBR + Rim-Licht). Screens: siehe `prepareScreenUv()` oben.

## Farben nachziehen

Alle Farben, Roughness- und Emissive-Werte stehen in `palette.json`. Seit GIMME-86 ist sie auf Stil A („Warmes Tidepost-Spielzeug-Diorama“) und die 18 fal.ai-Props abgestimmt: Creme, Koralle, Salbei, gedecktes Petrol, Terrakotta und weiches Anthrazit statt Schwarz. Die Keys bleiben gleich, auch wo der Name nicht mehr passt (`roof_plum` ist jetzt Terrakotta). Wert ändern und `make assets` neu laufen lassen, dann sind alle Modelle aktualisiert. Die Materialnamen (`ft_<key>`) bleiben dabei stabil.

## GPU-Verify (`scripts/gpu-verify.mjs`)

Startet `vite preview` auf `dist/`, Playwright-Chromium mit ANGLE Metal und ohne rAF-Drosselung (`--disable-gpu-vsync --disable-frame-rate-limit`, Backgrounding aus). Es misst pro Level FPS, p50 und p95 über 5 s und macht Screenshots vom Tisch und vom Zielen. Mit `--assets` rendert es zusätzlich jedes GLB aus `public/assets/` in einem minimalen three.js-Viewer (Draco + IBL). Ergebnis: `screenshots/gpu-verify/report.json` plus PNGs. Bei einem Software-Renderer (SwiftShader) bricht der Lauf ab.

Für Luft-Objekte gibt es `node scripts/air-closeups.mjs [--out screenshots/air]`: friert Drohne, Möwe, Schwarm, FL-404, Tauben, Kranich und Wolken ein und rendert sie aus einer festen Nahkamera (ohne Post-FX, ohne HUD). Gleiche Framing-Werte bei jedem Lauf, also gut für Vorher/Nachher.

Optionen: `--build` (vorher `npm run build`), `--headed`, `--levels 1,3`, `--seconds 10`, `--out <dir>`. Die FPS laufen ohne Vsync, Werte über 60 sind also normal. Sie taugen für Vorher/Nachher-Vergleiche auf derselben Maschine, nicht als absolute Zahl.

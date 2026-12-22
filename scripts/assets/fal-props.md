# Organische Props via fal.ai (GIMME-84)

Pipeline: Konzeptbild (`fal-ai/flux-pro/v1.1`, ein gemeinsamer Stil-Anker) → Image→3D → `bpy`-Finish → `gltf-transform optimize` (Draco + WebP) → `public/assets/props/`.

## Dateien
- `fal-props.json`: Stil-Prompt, Endpoints mit Listenpreisen, Budget, Prop-Liste (Motiv, Zielgröße in m, Tri-Budget, Texturgröße, `longAxis`/`yaw`/`splitLid`)
- `fal-props.mjs`: Orchestrierung (`compare`, `generate`, `finish`, `preview`, `all`, `cost`, dazu `--dry-run`, `--force`, `--endpoint`, `--budget`)
- `fal-props-finish.py`: Join, Ausrichtung, Skalierung, Pivot unten-mittig, Specks entfernen, Decimate, Smooth-by-Angle, matte PBR (metallic 0, roughness 0.78–0.85, keine MR-/Emissive-Maps), Grill-Deckel-Split
- `fal-props-preview.py`: EEVEE-Previews der *optimierten* GLBs plus Kontaktbogen
- `fal-props.lock.json`: Seeds, Request-IDs, Kosten-Ledger (ohne Secrets). Abgeschlossene Requests werden bei Cache-Verlust kostenlos neu geladen.
- `public/assets/props/props.json`: Index mit Datei, Gruppe, Nodes, Maßen und Tris

## Nutzung
```sh
# FAL_KEY aus der Env, sonst `op read "$FAL_OP_REF"` (Default: op://Agents/Fal.AI API Key/Anmeldedaten)
node scripts/assets/fal-props.mjs all --dry-run   # zeigt, was berechnet würde
node scripts/assets/fal-props.mjs all             # bezahlte Schritte nur für Props, die nicht im Cache liegen
node scripts/assets/fal-props.mjs finish sheep    # nur lokales Finish (kostenlos)
```
Die Budget-Sperre lehnt jeden Request ab, der den Ledger über `budgetUSD` heben würde. Die Kosten im Ledger sind Schätzungen nach Listenpreis, weil der Agent-Key keine Billing-Rechte hat.

## Konventionen
1 Einheit = 1 m, Pivot unten-mittig, Front zeigt nach +Z (three.js). Der Kugelgrill hat zwei Nodes: `kettle_grill_body` und `kettle_grill_lid`. Der Ursprung des Deckels liegt in der Mitte der Naht, er lässt sich also direkt anheben oder kippen. Die Schnittkanten sind dunkel geschlossen.

Das gemeinsame `bpy`→`gltf-transform`-Finish aus GIMME-83 (`pipeline.mjs import`) ist noch nicht auf `next`. Bis es dort liegt, hat dieses Skript ein eigenes Finish nach denselben Konventionen. Später lassen sich beide zusammenführen.

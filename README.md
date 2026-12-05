# 枯山水 · Karesansui — a Japanese dry sand garden in three.js

A realistic, interactive zen garden: rake the gravel with your mouse and arrange procedurally
generated stones. Everything — sand grit, rock minerals, lichen, moss, plaster, wood — is
procedural, so there are no image assets to download.

## Run it

It is a static site, but ES modules need to be served over HTTP:

```bash
cd sand-garden
python3 -m http.server 8000      # or: npx serve .
# then open http://localhost:8000
```

three.js (r170) is loaded from the jsDelivr CDN through an import map, so you need an internet connection.
Use a desktop browser with a dedicated GPU for best results.

## Controls

| Action | Input |
| --- | --- |
| Rake the sand | **Left-drag** on the sand (the rake head trails your hand like a real rake) |
| Smooth / level a stroke | Choose **Smooth** (or press `2`), then left-drag |
| Place a stone | Choose a stone type, then click the sand (`3`) |
| Move a stone | Drag it (works in every tool) |
| Rotate a stone | Mouse wheel over it, or select it and press `Q` / `E` |
| Delete a stone | Select it, then press `Delete` / `Backspace` |
| Orbit / pan / zoom | Right-drag / Shift + right-drag / wheel |
| Hide the panel | `H` |

The panel also has rake width (tines) and groove depth, a **Rake classic pattern** button
(straight lines with concentric rings around every stone), **Level sand**, and sun elevation and
azimuth sliders. A low sun shows the most texture.

## How it works

- **Sand heightfield**: the gravel's height lives in a 2048×1280 half-float render target, about 4 mm per texel.
  Raking draws a ribbon of quads swept between successive rake poses directly into that texture.
  It uses alpha blending, so there is no ping-pong copy. Each texel gets a groove profile
  (sharp tine grooves, rounded crests, edge berms, grain streaks) based on its lateral position under the rake.
  Stone footprints are rendered into a mask, so the rake never cuts through a stone.
- **Rake physics**: the head is pulled on a rigid handle (a tractrix), so curves and rings come out
  naturally smooth, the way they do with a real rake.
- **Sand shading**: per-pixel normals from the heightfield; voronoi grit with mineral colours
  (feldspar, quartz, biotite, pink feldspar), domed grains, crevice occlusion and occasional quartz glints.
  It fades to the average colour when the grains get smaller than a pixel.
  Grooves shadow themselves with a short heightfield ray-march toward the sun. Groove cavities and the ground
  near stones get ambient occlusion.
- **Stones**: noisy ellipsoids cut by fracture planes, slightly weathered (smoothed) and pitted, with a
  per-vertex cavity term. The shader is a solid (3D) texture evaluated in object space: mottling, mineral
  crystals, quartz veins, grime in cavities, rain streaks, lichen, moss cushions, and a damp band at the sand line.
- **Lighting**: physical sky, with the sun driving both the directional light (4096² soft shadows) and a
  PMREM environment map. ACES tone mapping.

## Files

```
index.html          UI + import map
src/main.js         scene, lighting, input, UI wiring
src/sand.js         heightfield, rake stamping, pattern generator, sand material
src/rake.js         rake model + tractrix controller
src/stones.js       procedural stone geometry + rock material
src/surroundings.js kerb, pebbles, walls, veranda
src/materials.js    wood, plaster, ground shaders
src/noise*.js       CPU simplex noise / GLSL noise helpers
```

# 枯山水 · Karesansui — a Japanese dry sand garden in three.js

A realistic, interactive zen garden inside a high-walled courtyard. A stream enters through a low
arched culvert in one wall, crosses the garden and leaves through the opposite wall. On one bank is the
raked sand bed, ringed by a stepping-stone walk. On the other is a planted garden of maples, cloud-pruned
pines, azaleas, ferns, moss and rock groupings. A gravel path meanders from the closed entrance gate to
a small arched bridge over the stream. Cedars and broadleaf trees rise beyond the walls, and the camera
is kept inside the walls so nothing outside the garden is ever visible.

Rake the gravel with your mouse, arrange procedurally generated stones, and move the sun through the day.
Everything — sand grit, rock minerals, lichen, moss, plaster, wood, bark, leaves — is procedural, so
there are no image assets to download.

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
(straight lines with concentric rings around every stone), and **Level sand**.

**Time of day** runs the sun from dawn (05:54) to dusk (18:06). **Sun path heading** turns the sun's
arc relative to the garden, **Breeze** sets the ripples on the stream, and **Play day** animates the
whole day in about 100 seconds. A low sun shows the most texture in the raked gravel.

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
- **Time-of-day lighting** (ported from the Motu Lagoon project): the sun follows a tilted arc set by
  clock time. Its colour comes from atmospheric transmittance (Rayleigh, Mie and ozone). The sky is a
  single-scattering atmosphere with trade-wind cumulus, marched progressively into a panorama. That
  panorama is the sky dome, and it is also prefiltered into the environment light. Exposure adapts to
  the sky's irradiance, the same way Motu does it.
- **Stream water** (shading adapted from Motu's water shader): the opaque scene is rendered to an HDR
  target with a depth texture. The water then refracts the streambed through it, with Beer–Lambert
  absorption and green in-scatter, Schlick Fresnel, a GGX sun glint (shadowed by the sun's shadow map)
  and Motu's tileable wind-ripple texture, advected downstream by a flow map. Planar reflections (a mirrored camera
  with an oblique clip plane) reflect the bridge, banks, walls and trees.

## Files

```
index.html          UI + import map
src/main.js         scene, lighting, input, UI wiring
src/sand.js         heightfield, rake stamping, pattern generator, sand material
src/rake.js         rake model + tractrix controller
src/stones.js       procedural stone geometry + rock material
src/garden.js       garden layout: walls, gate, bridge, stepping stones, rocks, planting
src/terrain.js      ground heightfield, stream course, path curve, ground shader
src/structures.js   walls with culvert arches, gate, bridge, lantern, kerbs
src/plants.js       procedural trees, shrubs, ferns, grass (instanced leaf cards)
src/sky.js          time-of-day sun, atmosphere + clouds, IBL (from Motu Lagoon)
src/water.js        stream water, planar reflection, render pipeline
src/materials.js    wood, plaster, ground shaders
src/noise*.js       CPU simplex noise / GLSL noise helpers
```

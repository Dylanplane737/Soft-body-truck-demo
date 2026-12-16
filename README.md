A browser-based, real-world driving simulator. Version **0.9.5** supplements detailed OpenStreetMap/Overpass building footprints with OpenFreeMap vector-tile buildings. Vector tiles are decoded in Web Workers, then passed through Dylan.Earth's existing building renderer for colored facades, roof colors, windows, roofs, and Rapier trimesh collisions. When both sources contain the same mapped building, the more detailed Overpass footprint takes priority.

## Open the game

**Play Dylan.Earth:** https://dylanplane737.github.io/Soft-body-truck-demo/

The GitHub Pages site is served over HTTPS, which allows the browser to load the JavaScript ES modules used by the game. New commits are saved to the `main` branch; the live page may take a deployment cycle to reflect them.

Do not open `index.html` from inside a downloaded ZIP. Browsers block ES-module imports on `file://` URLs. If the local ZIP page displays the launch warning, use the live HTTPS link above instead.

## Run locally

Serve the repository over HTTP; do not open `index.html` directly as a `file://` URL.

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

## Controls

- **W / Up:** accelerate
- **S / Down:** reverse
- **A / Left, D / Right:** steer
- **Space:** brake
- **R:** reset to the mapped spawn road
- **C:** cycle chase, hood and high cameras
- **MAP:** choose a destination, then select **Go here** to load that area into the same world

Search for a city or place in the top bar. Hampton, Virginia loads by default.

## 0.10.0 scope: open-world activity

- Exit the vehicle and walk using a Rapier capsule character with mapped building and ground collisions.
- Enter your current vehicle again or take control of nearby parked and moving traffic vehicles with E.
- Spawn ambient vehicles on mapped road paths and parked vehicles in mapped parking areas.
- Stream road paths and parking lots through world chunks so nearby traffic can grow as the player explores.
- Add roadside streetlights, mapped speed-limit signs, stop/yield signs and traffic-signal props.
- Increase tree density in mapped woodlands/parks and add selected roadside trees outside roads, buildings and parking areas.

Traffic and street furniture are procedural visual/gameplay layers over mapped OSM roads and mapped road-control features. Vehicle steering/turning at intersections is still a simple first-pass simulation.

## 0.9.5 scope: vector-tile building coverage

- Supplement the existing Overpass building query with OpenFreeMap z14 building vector tiles.
- Decode building features in a Web Worker and convert tile coordinates into the same geographic footprint format used by the existing renderer.
- Merge features by OSM identity, preferring full-detail Overpass footprints whenever both sources provide the same building.
- Map vector-tile render heights, minimum heights, building types, facade colours, and roof colours into the existing building data.
- Keep Dylan.Earth's established facade/window/roof generation and combined Rapier trimesh building collisions for both initial areas and streamed chunks.
- Credit OpenStreetMap, OpenFreeMap, and OpenMapTiles in the game interface.

The vector-tile source is a supplement, not a replacement for Overpass: building detail depends on what each source publishes for the selected area.

## 0.9.4 scope: performance only

- Keep the 0.9.3 OpenStreetMap/Overpass map loader, road geometry, regular buildings, parking, parks, water, terrain, Rapier vehicle physics, and progressive streaming design.
- Remove the Kecoughtan-only hard-coded campus-way lookup. Generic mapped school features still render like other mapped buildings; there is no school-specific proxy or reconstruction.
- Start in Hampton, Virginia rather than targeting the school.
- Reduce the renderer pixel-ratio cap to 1.1 on initial load and resize, disable multisample antialiasing, and reduce the directional shadow map from 2048 to 1024.
- Disable shadow casting and receiving on the three instanced vegetation batches to reduce the cost of each streamed area.
- Return the chase camera to the normal 0.9.3 follow distance. No vehicle physics or streaming dimensions are changed.

This is a conservative rendering-performance patch, not a new map engine. Performance can still vary with browser, GPU, and map-data density.

## 0.9.3 scope: Kecoughtan campus recognition

- Do not treat the Kecoughtan outline as a valid school campus based only on its OSM ID and closed geometry. Require education tags before suppressing the known fallback polygon.
- Recognize OpenStreetMap way 37854833 as the Kecoughtan campus outline inside the building renderer, even when its tags are incomplete.
- Allow the campus fallback model to render from that recognized outline, while retaining the 0.9.2 road, school-point, and worship-site fixes.

## 0.9.2 scope: schools, churches, and reliable roads

- Convert school and place-of-worship map points into small building footprints when an outline is missing, so churches render as buildings rather than tiny markers.
- Add a Kecoughtan High School campus fallback when its known map outline is missing or clipped; building parts and small outbuildings no longer suppress the fallback model.
- Keep valid long OpenStreetMap road segments instead of silently discarding segments over 350 metres, and remove near-duplicate centerline points before building road surfaces.
- Add subtle asphalt join pads at sharper bends to close small grass gaps between adjacent road sections.
- Give streamed road requests four provider attempts and require road data before marking a streamed cell as loaded. Keep Kecoughtan's known campus outline in nearby streamed building queries.

The school fallback is a generic proxy rather than a surveyed recreation. Progressive loading still depends on public OpenStreetMap/Overpass availability.

## 0.9.1 scope: roads at water and progressive world loading

- Water surfaces are transparent without writing to the depth buffer. A final road-and-marking pass is drawn after water, with normal depth testing retained so cars and buildings still appear in front.
- Restore progressive map cells around the vehicle: 1.2 km cells, 850 m data requests, one worker at a time, and the current cell plus its eight neighbours kept available.
- Build each new cell in an isolated temporary group and physics-body list, restore the primary world's geometry/collision references afterward, and deduplicate OpenStreetMap element IDs shared by overlapping queries.
- Remove distant cells and their collision bodies after they leave the active neighbourhood; failed cells are held back briefly before retry.
- Add a large moving ground-support surface under the car while it travels beyond the original terrain tile.
- Preserve the 0.9.0 Kecoughtan High School start, school fallback model, mitered road joins, shared road textures, buildings, parking, parks, and water.

Progressive cells still depend on public OpenStreetMap/Overpass availability. The initial mapped area loads first; neighbouring cells are fetched in the background as the vehicle moves. The support surface is a flat safety floor outside the sampled terrain tile, not detailed terrain.

## 0.9.0 scope: school campus and cleaner road joins

- Start Hampton's default world at Kecoughtan High School, using its mapped OpenStreetMap school-area way (OSM way 37854833) so the school is inside the actual loaded map radius.
- Explicitly include that campus outline in the school-area query when the selected origin is near it.
- Render the mapped school grounds and label. When the campus outline exists but no interior building footprints are available, add a clearly identifiable low-rise school proxy with windows and a collision body rather than leaving an empty field.
- Build road and sidewalk edges with bounded miter joins along each mapped way, rather than overlapping independent rectangles at every bend.
- Align asphalt, curb, and sidewalk texture coordinates to world position so crossings and connected road segments share one consistent texture phase.
- Preserve the existing mapped road queries, lane markings, road collision segments, parking lots, parks, water and terrain generation.

The fallback school structure is a generic visual proxy, not a surveyed reconstruction of the actual building. Sidewalks remain visual-only. Crossings between separate mapped roads still share the same surface at a junction; this update specifically removes avoidable per-segment overlap and texture seams.

## 0.8.0 scope: more convincing Hampton streets and surfaces

- Keep the stable 0.6.3 road, building, parking, park, water, and terrain generation; this release does not change map queries, road colliders, building footprints, or vehicle physics.
- Add tiled procedural surface maps for asphalt, concrete, grass, building facades, and roof shingles, with world-scale UVs so textures do not stretch across whole neighborhoods.
- Add decorative raised curbs and concrete sidewalk strips along ordinary mapped streets. OSM sidewalk tags can suppress or limit the generated sides; motorway and track classes are excluded.
- Enable a sun-following directional light with a soft shadow map. Buildings, roofs, trees, and the vehicle cast shadows; streets, sidewalks, parking, terrain, and parks receive them.
- Reduce the render pixel-ratio cap slightly to make the additional shadow pass less demanding on integrated graphics.

The sidewalks are visual-only and do not add vehicle colliders. Their placement is estimated from road edges rather than sourced from surveyed sidewalk polygons. Textures are procedural and do not represent photographed materials.

## 0.7.1 scope: restore reliable roads and neighborhood surfaces

- Restore the exact 0.6.3 city-world renderer that previously displayed the mapped road network, lane markings, parking lots, parks, and water surfaces.
- Remove the experimental 0.7.0 chunk-streaming and moving-support-ground path from the live entry point while it is reworked and tested.
- Keep 0.6.3 school/campus footprints, residential buildings, roof fixes, mapped parking, trees, and water features.
- Map destinations load as a new local area rather than extending one continuous streamed world.

Progressive world streaming is postponed until it can be tested without affecting the existing road and neighborhood rendering.

## 0.6.3 scope: schools, road lanes, and water

- Expand the building search radius and query building parts as well as complete building outlines, with a larger result cap for school and campus areas.
- Prioritize mapped educational buildings and use school-campus boundaries to identify individual building footprints inside a school ground.
- Allow much larger footprints for school/campus buildings and other tagged public structures, while leaving ordinary building size limits in place.
- Read road width, total lane count, directional lane counts, and one-way tags when available. Use road-class estimates when map tags are missing.
- Draw yellow center dividers on suitable two-way roads, white separators between same-direction lanes, and edge lines on wider major roads.
- Request mapped natural-water polygons, reservoirs, riverbanks, and linear rivers, canals, streams, and ditches.
- Render mapped water as blue surfaces. Water features remain optional, so missing water data does not stop the city from loading.

Road and building detail still depends on the tags and footprints available in OpenStreetMap. The game estimates lane layouts for roads without width/lane tags; it does not have a surveyed road-marking database.

- Fix the 0.6.3 load-summary concatenation so a fully loaded world reaches the ready state instead of throwing a TypeError.

## 0.6.2 scope: more reliable house roofs and outbuildings

- Estimate building orientation and dimensions from the footprint itself, so rotated houses can still receive residential styling.
- Detect likely small homes from compact, low-rise footprints only when the map tags do not identify a shop, office, industrial, or other non-residential use.
- Simplify noisy building outlines before roof generation. Regular house footprints receive a fitted gable roof; irregular or explicitly flat outlines receive a safe roof cap that follows the mapped footprint instead of a distorted gable.
- Keep a roof surface on supported house and outbuilding footprints even when a gable split cannot be made cleanly.
- Give mapped two-storey houses a two-floor wall and window layout, with fewer and wider-spaced windows than commercial buildings.
- Render clearly tagged sheds as low outbuildings with short walls, a small roof, and no office-style window rows. Tagged garages, carports, and huts also receive low outbuilding dimensions.
- Leave unknown building types alone rather than deleting structures that might be useful map data.

## 0.6.1 scope: roof fit and accurate building collisions

- Generate each pitched roof from the actual mapped footprint, split along a ridge aligned to the footprint's longest edge. Roof surfaces no longer use the larger world-axis-aligned bounding rectangle.
- Remove the old axis-aligned cuboid collider for each building.
- Build a combined static trimesh collider from the actual extruded building wall geometry. This preserves rotated and irregular outlines instead of blocking a large rectangular area around the building.
- Keep roof geometry separate from wall collision so the vehicle is stopped by the house walls rather than an oversized roof box.

## 0.6.0 scope: more believable neighborhoods

- Recognize mapped detached homes, bungalows, semidetached houses, and terraces separately from commercial and office blocks.
- Give homes shorter walls, fewer and wider windows, varied siding colours, and pitched gable roofs.
- Give churches and other mapped places of worship a distinct roof, tower, spire, and (where appropriate) cross.
- Request mapped parks, woodland, tree rows, individual tree points, parking polygons, and worship-site points as optional neighborhood data.
- Render mapped parking areas as asphalt lots with painted parking-bay lines.
- Place trees from map points and tree rows, plus limited yard and park placement. Tree placement rejects road-clearance zones, building footprints, and parking areas.
- Keep the additional query optional, so a map server that lacks the new features does not prevent roads and buildings from loading.

The level of detail depends on OpenStreetMap coverage. Generic building footprints still use conservative fallbacks, and unmapped features cannot be reproduced exactly.

## 0.5.3 scope: unique modules and actionable crash reports

- Load the entry point and city-world implementation from new, version-specific filenames to avoid reusing cached 0.5.2 modules.
- Capture the city loader's exact stage, error name, message, and JavaScript stack.
- Show those diagnostics in an expandable technical-details section on the error screen.
- Guard the final map-view code path with the same validated city-center helper used elsewhere.

## 0.5.2 scope: coordinate safety and load diagnostics

- Validate geocoder results and cached places before reading their coordinates.
- Check coordinate origins at the shared map-to-world conversion boundary and before constructing roads or buildings.
- Guard the map UI against a missing city origin rather than triggering a secondary null-coordinate error.
- Report the world-generation stage alongside a load error so the next failure identifies where it occurred.
- Version the entry and local modules so browsers request the new 0.5.2 code instead of reusing cached 0.5.1 modules.

## 0.5.1 scope: malformed map-data protection

- Validate every latitude/longitude pair before using it in roads, buildings, or multipolygon relation stitching.
- Discard null, missing, non-numeric, and out-of-range coordinates rather than failing the complete city load.
- Ignore malformed relation members and skip outlines that do not contain enough valid points.

## 0.5 scope: smoother roads and a richer world

- Road collision boxes now match the visible road height and overlap slightly at segment joins to reduce jolts.
- The car model, steering wheels, driven rear wheels, and spawn heading share Rapier's local +X forward direction.
- Building queries now search a wider radius, include multipolygon relations and school/university land-use features, and retry other map providers if a provider returns no building features.
- Mapped school campuses are rendered as labeled grounds; mapped building footprints receive generated facade windows and roof surfaces, using tagged wall and roof colours when available.
- Terrain uses a 9×9 SRTM90m elevation sample grid from Open Topo Data. The terrain collider follows the generated landscape, with a flattened transition around roads. This gives broad real-world elevation rather than detailed curb- or driveway-level terrain. Flat ground remains the fallback if elevation data is unavailable.

**School coverage note:** use the school's actual name or street address in the location search to center the loaded area on it. The game can only draw footprints and campus boundaries that exist in OpenStreetMap; unmapped individual buildings still need to be added to the map data.

## 0.4 scope: vehicle setup and world map

- Set the vehicle spawn height to match the four wheel contact points instead of starting above the usable suspension range.
- Lower the visible body over the wheels and align the chassis collider with the body so the car no longer looks perched high above its suspension.
- Match the steering sign to the vehicle controller's left/right convention.
- Add an interactive OpenStreetMap view: click a destination and load real roads and buildings around those coordinates.
- Load Leaflet as a separate browser script so a map-library loading issue cannot prevent the driving simulator from starting.

## 0.3 scope: make the game load

- Rename the game and UI to Dylan.Earth.
- Load Three.js and Rapier physics through the browser import map.
- Show a clear explanation when someone opens the ZIP over `file://`.
- Use Photon for browser-friendly place lookup, with Nominatim as a fallback.
- Load the required road network first; building footprints are an optional second request, so missing building data no longer blocks the game.
- Prefer regional OpenStreetMap data servers, including MapRVA in Virginia and regional Overpass instances elsewhere, with VK Maps and Private.coffee as global fallbacks.
- Detect HTML/XML error pages and report the failing provider clearly instead of showing a JSON parser error.
- Use short request timeouts, smaller extracts and capped geometry/collider counts to avoid oversized first loads.
- Correct the Rapier vehicle-controller update sequence and exclude dynamic bodies from wheel raycasts.
- Keep the previous loaded city available if a replacement city search fails.

This is a loading/reliability update, not a feature expansion. AI traffic, pedestrians, public transportation, multiplayer, large-area streaming, detailed elevation and soft-body vehicle deformation are not part of 0.3.

## Technology

- [Three.js](https://threejs.org/) for 3D rendering.
- [Rapier](https://rapier.rs/) JavaScript/WebAssembly physics and its raycast-wheel vehicle controller.
- [OpenStreetMap](https://www.openstreetmap.org/) data for real streets and building footprints.
- [Photon](https://photon.komoot.io/) for place search, with [Nominatim](https://nominatim.org/) as a fallback.
- [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) for nearby map geometry, including building relations.
- [Open Topo Data](https://www.opentopodata.org/) for SRTM90m elevation samples used by the terrain mesh.

## Map data and service limitations

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL).

Public geocoding and Overpass servers are shared community services. They can be busy or rate-limited. Search only when the user submits the form; do not add Nominatim autocomplete or automated repeated requests. For a public launch with many players, Dylan.Earth will need its own appropriately configured geocoding/map-data service or a provider with a suitable usage agreement.

## Third-party licenses

Three.js is MIT licensed. Rapier is dual licensed under Apache-2.0 and MIT. The game loads both libraries from public CDNs at runtime; it does not bundle or modify their source.


## v0.10.1 — Vector-tile road fallback

- Keeps Overpass as the preferred source for detailed road geometry.
- If all Overpass road endpoints fail, downloads the OpenMapTiles `transportation` layer from OpenFreeMap and converts line geometry into the game's road format.
- Building and road vector data share cached tile downloads, avoiding duplicate requests when the same tile is needed by both systems.
- Vector-tile fallback maps major road classes and local/minor roads to Dylan.Earth's supported road types.

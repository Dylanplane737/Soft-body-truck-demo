# Dylan.Earth

A browser-based, real-world driving simulator. Version **0.7.0** adds progressive, continuous-world streaming around the player, mapped pedestrian crossings, and Hampton-focused neighborhood improvements. A follow-up hotfix disables experimental coastline fill and bridge deck lifting while road visibility is verified.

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

## 0.7.0 scope: continuous Hampton world and progressive loading

- Keep one stable geographic origin while the player drives. The world is no longer limited to the first downloaded road radius.
- Load surrounding 1.2 km map cells progressively as the car approaches them. Each cell requests nearby roads, building footprints, schools, parks, parking, trees, and mapped water features.
- Keep the current cell and its eight neighbours as the active streaming area; remove distant streamed cells and their physics bodies to control memory use.
- Start background area loading after the first playable Hampton area is ready. Nearby areas do not replace the existing scene or reset the vehicle.
- Make the map's **Go here** action prepare a destination inside the existing world and move the car to a nearby mapped road instead of replacing the world.
- Use mapped bridge tags to distinguish bridge road segments and keep their road mesh, lane markings, and collisions together. Bridge deck height is approximate; OSM bridge tags do not generally supply surveyed deck elevation. Render mapped OSM coastlines with water extending toward the sea side of the shoreline.
- Draw zebra crossings only where OSM contains an explicitly marked pedestrian crossing node snapped close to an actual road segment. Do not invent streetlights, signals, or roadside objects.
- Keep a large support ground centered under the player so the car does not drive off the original terrain tile while new map cells stream in.
- Lower the renderer's maximum pixel ratio slightly to reduce fill cost on high-density displays.

Progressive loading still depends on OpenStreetMap coverage and public map-server availability. The 0.7.0 chunk streamer uses one background worker and may briefly have fewer neighbouring areas ready if the player drives faster than map data can download. Experimental generated coastline strips and guessed bridge deck lifting are disabled in the hotfix because they were not safe to render over the existing road network. Elevation sampling is still limited to the initial area; streamed areas currently use the level support ground rather than independently sampled terrain.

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

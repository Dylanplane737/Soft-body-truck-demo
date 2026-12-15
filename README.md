# Dylan.Earth

A browser-based, real-world driving simulator. Version **0.4** focuses on correcting vehicle stance and steering and adding an interactive map for choosing teleport destinations.

## Open the game

**Play Dylan.Earth:** https://dylanplane737.github.io/Soft-body-truck-demo/

The repository's GitHub Pages branch deployment completed successfully for the latest site update. The site is served over HTTPS, which allows the browser to load the JavaScript ES modules used by the game.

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
- **MAP:** open the world map, click a destination, then choose **Teleport here**

Search for a city or place in the top bar. Hampton, Virginia loads by default.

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
- [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) for nearby map geometry.

## Map data and service limitations

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL).

Public geocoding and Overpass servers are shared community services. They can be busy or rate-limited. Search only when the user submits the form; do not add Nominatim autocomplete or automated repeated requests. For a public launch with many players, Dylan.Earth will need its own appropriately configured geocoding/map-data service or a provider with a suitable usage agreement.

## Third-party licenses

Three.js is MIT licensed. Rapier is dual licensed under Apache-2.0 and MIT. The game loads both libraries from public CDNs at runtime; it does not bundle or modify their source.

# Dylan Drive

A browser-based, real-world driving simulator prototype. The first development target is a recognizable 3D city generated from OpenStreetMap data, with a physically simulated, four-wheel car.

## Run it

This project uses native JavaScript modules and WebAssembly physics. Serve the repository over HTTP; do not open `index.html` directly as a `file://` URL.

For example, from the repository folder:

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000).

It also works as a static GitHub Pages site once Pages is enabled for the repository's `main` branch and root folder.

## Controls

- **W / Up:** accelerate
- **S / Down:** reverse
- **A / Left, D / Right:** steer
- **Space:** brake
- **R:** reset to the spawn road
- **C:** cycle chase, hood and high cameras

Search for a city or place in the top bar. The game uses Nominatim for place lookup and Overpass API for nearby OpenStreetMap roads and building footprints.

## Technology

- [Three.js](https://threejs.org/) for 3D rendering.
- [Rapier](https://rapier.rs/) JavaScript/WASM physics and its raycast-wheel vehicle controller.
- [OpenStreetMap](https://www.openstreetmap.org/) data for real streets and building footprints.
- Native ES modules; no bundler or build step.

## Current scope: 0.1 foundation

Included:
- Search and load a real-world place.
- Generate road surfaces and approximate building volumes from OSM geometry.
- Create static physics collision surfaces for the roads and buildings.
- Drive a 3D car with four raycast suspension wheels.
- Chase, hood and high camera views.
- Speedometer, gear state, reset and keyboard controls.

Not included yet: AI traffic, pedestrians, public transit, terrain elevation, multiplayer, vehicle selection or full soft-body deformation. Those are later milestones.

## Data and service notes

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). OpenStreetMap data is made available under the Open Database License (ODbL).

Place lookup uses the public [Nominatim](https://nominatim.org/) service and map extracts use public [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) instances. Public endpoints have usage limits and can be busy; this prototype is not a production tile or geocoding service. Do not send rapid repeated searches.

## Third-party licenses

Three.js is MIT licensed. Rapier is dual licensed under Apache-2.0 and MIT. This project loads those libraries from public CDNs at runtime; it does not bundle or modify their source.

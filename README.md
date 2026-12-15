# Dylan.Earth

A browser-based, real-world driving simulator. Version **0.3** focuses on one goal: reliably starting the 3D engine and loading a real mapped city.

## Open the live game

The easiest way to play is the hosted HTTPS site:

`https://dylanplane737.github.io/Soft-body-truck-demo/`

The first time, enable GitHub Pages once:

1. Open the repository **Settings**.
2. Open **Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Open the **Actions** tab and wait for **Deploy Dylan.Earth to GitHub Pages** to finish successfully.
5. Visit the live game link above. Future pushes to `main` redeploy it automatically.

Do not open `index.html` from inside a downloaded ZIP. The browser blocks ES-module imports on `file://` URLs. If you see the ZIP-launch message, use the live HTTPS site instead.

## Run it

Serve the repository over HTTP; do not open `index.html` directly as a `file://` URL.

```bash
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000). The repository can also be deployed as a static GitHub Pages site from the root of the `main` branch.

## Controls

- **W / Up:** accelerate
- **S / Down:** reverse
- **A / Left, D / Right:** steer
- **Space:** brake
- **R:** reset to the mapped spawn road
- **C:** cycle chase, hood and high cameras

Search for a city or place in the top bar. Hampton, Virginia loads by default.

## 0.3 scope: make the game load

- Rename the game and UI to Dylan.Earth.
- Load Three.js and Rapier physics through the browser import map.
- Show a useful error when a module fails instead of leaving an endless loading screen.
- Keep the render loop visible while physics and map data initialize.
- Use Photon for browser-friendly place lookup, with Nominatim as a fallback.
- Try multiple public Overpass servers when downloading real road and building data.
- Use a smaller map extract and cap geometry/collider counts to avoid oversized first loads.
- Correct the Rapier vehicle-controller update sequence and exclude dynamic bodies from wheel raycasts.
- Keep the previous loaded city available if a replacement city search fails.

This is a loading/reliability update, not a feature expansion. AI traffic, pedestrians, public transportation, multiplayer, streaming beyond the initial area, detailed elevation and soft-body vehicle deformation are not part of 0.3.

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

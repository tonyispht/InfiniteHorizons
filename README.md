# Infinite Horizons

An open-world 3D exploration game that runs in the browser. No quests, no combat: just walk.

**Play:** https://tonyispht.github.io/InfiniteHorizons/

A seeded 12 km world with forests, mountains, rivers, waterfalls, lakes, beaches, jungle, desert,
snow, caves, villages, ruins and a modern city, flying, day and night, changing weather, first and third person, a map
and saving. Babylon.js on WebGL2. Everything is generated in code.

## Controls

WASD move, Shift sprint, Space jump, C crouch, X walk, F fly, V camera, M map, H hide interface,
F3 performance, P or Esc menu. Touch and gamepad are also supported.

## Build

```bash
npm install
npm run build      # one self-contained file: dist/index.html
```

The public page is served from the `gh-pages` branch. To update it, build and commit the new `dist/index.html` there.

## Buildings

Every building comes from [Building Generator](https://github.com/tonyispht/building-generator).
Its source is in `src/buildgen/` under its own license (`src/buildgen/LICENSE.txt`).

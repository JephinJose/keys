# Keys

A stage controller for the Roland FP-30 (the original, not the FP-30X), for iPhone and iPad.

Status: **M0, foundations**. The core runs against a simulated piano. Nothing here has touched a real FP-30 yet.

## Commands

| | |
|---|---|
| `npm install` | once |
| `npm run dev` | development server |
| `npm test` | unit tests |
| `npm run check` | types, unit tests, build and browser tests (uses installed Chrome) |

## Layout

| Folder | What it does |
|---|---|
| `src/protocol/` | Pure message encoding and decoding. `params.ts` is the only file that knows piano addresses. |
| `src/transport/` | Web MIDI, Web Bluetooth and demo links behind one interface. |
| `src/piano/` | Send queue, live state, and the session (handshake, watchdog, reconnect). |
| `src/sim/` | The simulated FP-30. Its assumptions are listed at the top of the file. |
| `src/ui/` | Placeholder page until M1. |

## Licence and credits

GPL-3.0, see `LICENSE`. Keys builds on:

- [fp30remote](https://github.com/bluebrother/fp30remote) by bluebrother (GPL-3.0): the panel protocol
- [FP30playground](https://github.com/JJulio/FP30playground) by JJulio (GPL-3.0), and the FP-30 Sound Explorer research by picman ("Yummy Mudcake")
- [RolandPiano](https://github.com/evanraalte/RolandPiano) by evanraalte (MIT): names of the unverified addresses

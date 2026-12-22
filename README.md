# Keys

A stage controller for the Roland FP-30 (the original, not the FP-30X), for iPhone and iPad, held sideways.

The presets are the app: piano and organ pads, one tap each, with the sound that plays shown above them as on a keyboard. Transpose, volume, brightness and effects are always at hand, and the drawn keyboard lights the keys you play. Transpose belongs to the keyboard, unless a preset has its own. Stage view shows the same presets big, with the usual places beside it. The Presets page is where they are edited, starred and put in order.

The Songs page, under Utilities, plays the WAV files on a USB stick in the piano, under your own titles. It also turns songs on your device into WAV files the piano can play.

Multi-split, also under Utilities, is an experiment: up to four sections on the keyboard, each with its own layers and octave, and six sounds in all. Its setups are saved on this device only. Save as preset puts a copy in a bank, which plays from its pad, is changed in Tone and syncs like any other preset.

Touch tone, next to it, is an experiment as well: the sound follows how hard you strike a key. A section has up to three levels, soft to hard, each with its own sound, brightness and volume. You set where one gives way to the next, how wide they blend, and whether harder playing swaps the sound or adds to it. It can be split into sections and saved as a preset like a multi-split. It goes by the strike only: pressing a key further once it is down changes nothing.

Sounds marked with a USB sign are in the FP-30 but not on its panel. Only an app can play them, so they need a cable. They also allow what the panel does not: an equalizer, effects, temperaments, and two sounds on the right with another on the left.

Status: **complete and waiting for hardware tests**. Connection and Lab are confirmed on a real FP-30 over USB from a Mac. Presets, Stage view, hidden sounds and effects have only run on the simulated piano, and nothing has been tested on iPhone or iPad yet: see [HARDWARE_TESTS.md](HARDWARE_TESTS.md).

Live: https://jephinjose.github.io/keys/

## Commands

| | |
|---|---|
| `npm install` | once |
| `npm run dev` | development server |
| `npm test` | unit tests |
| `npm run deploy` | runs every check, then publishes `dist/` to the `gh-pages` branch |
| `npm run check` | types, unit tests, build and browser tests (uses installed Chrome) |

## Layout

| Folder | What it does |
|---|---|
| `src/protocol/` | Pure message encoding and decoding. `params.ts` is the only file that knows piano addresses. |
| `src/transport/` | Web MIDI, Web Bluetooth and demo links behind one interface. |
| `src/piano/` | Send queue, live state, and the session (handshake, watchdog, reconnect). |
| `src/sim/` | The simulated FP-30. Its assumptions are listed at the top of the file. |
| `src/presets/` | What a preset is, capture and recall. `family.ts` decides what counts as piano or organ, `convert.ts` finds the hidden version of a built-in sound and brighter pianos. |
| `src/stage/` | Which preset is up, changes made while playing, the shared transpose, pedals, keeping the screen on. |
| `src/multisplit/` | The experimental Multi-split and Touch tone pages: their setups and their player. In a preset, the preset player plays it. |
| `src/store/` | Saving, history, backup files. |
| `src/lab/` | Timing tests and the MIDI log. |
| `src/data/` | The GS sound list. |
| `src/ui/` | All screens. |

## Licence and credits

GPL-3.0, see `LICENSE`. Keys builds on:

- [fp30remote](https://github.com/bluebrother/fp30remote) by bluebrother (GPL-3.0): the panel protocol
- [FP30playground](https://github.com/JJulio/FP30playground) by JJulio (GPL-3.0), and the FP-30 Sound Explorer research by picman ("Yummy Mudcake")
- [RolandPiano](https://github.com/evanraalte/RolandPiano) by evanraalte (MIT): names of the unverified addresses

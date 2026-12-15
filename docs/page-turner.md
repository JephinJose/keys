# Page-turner settings (hidden)

`src/ui/HandsFree.tsx` holds the settings for stepping through presets hands-free. It is
no longer shown in Settings; the code is kept so it can come back.

What it offers:

- **Page-turner pedal**: a Bluetooth pedal that types keys (arrows, Page Up/Down). Keys can
  learn which buttons step forward and back (`settings.pedalKeys`, defaults in
  `DEFAULT_PEDAL_KEYS` in `src/settings.ts`).
- **Next from the piano**: a piano key or the soft pedal steps to the next preset
  (`settings.trigger`, off by default).

The stage (`src/stage/stage.ts`, `handleKey`) still follows these settings, so the default
pedal keys keep working and anything set earlier stays in force.

To offer it again, render `<HandsFree settings={app.settings} />` in `src/ui/Settings.tsx`.

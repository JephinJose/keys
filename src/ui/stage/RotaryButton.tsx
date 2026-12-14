import type { KeysApp } from '../../app';

/** The organist's switch. Only there when the sound that plays has a rotary speaker. */
export function RotaryButton({ app }: { app: KeysApp }) {
  const { player } = app.rig;
  if (!player.rotary) return null;
  return (
    <button type="button" class="rotary" aria-pressed={player.rotary === 'fast'} onClick={() => player.toggleRotary()}>
      Rotary: {player.rotary}
    </button>
  );
}

import type { KeysApp } from '../../app';
import { EFFECTS } from '../../presets/expanded';

/** The organist's switch: one tap for the next speed. Only there when the sound that plays has an effect. */
export function RotaryButton({ app: { stage } }: { app: KeysApp }) {
  const effect = stage.selected ? stage.current?.expanded?.effect : null;
  if (!effect) return null;
  const name = effect.type === 'rotary' ? 'Rotary' : EFFECTS[effect.type].name;
  return (
    <button type="button" class="rotary" aria-pressed={effect.speed === 'fast'} onClick={() => stage.nextSpeed()}>
      {name}: {effect.speed}
    </button>
  );
}

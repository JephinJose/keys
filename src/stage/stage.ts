import type { KeysApp, Rig } from '../app';
import { byFamily } from '../presets/family';
import { PRESET_FIELDS, valuesToSend, type Preset, type PresetField } from '../presets/preset';
import { sameValue } from '../piano/recall';
import type { SettingsStore, StepAction } from '../settings';
import type { KeyValueStore } from '../util/storage';
import { Listeners } from '../util/listeners';
import { Debounce, TriggerDetector, actionFor, isTrigger, keyId } from './input';

const KEY = 'keys.stage';

/** Where the player is. Survives a reload or crash. */
export interface StagePosition {
  /** Null plays through all presets. */
  setlistId: string | null;
  itemId: string | null;
  index: number;
}

export interface StageEntry {
  id: string;
  preset: Preset;
}

export type SoundStatus =
  | { kind: 'sending' }
  | { kind: 'applied' }
  | { kind: 'differs'; fields: PresetField[] }
  | { kind: 'partial'; fields: PresetField[] }
  | { kind: 'failed' }
  /** A hidden-sound preset, but the piano has its keys back. */
  | { kind: 'released' }
  /** Not connected. `willSend`: goes out by itself as soon as the piano is back. */
  | { kind: 'offline'; willSend: boolean };

/** Fields and menus keep their arrow keys and space bar. */
const isTyping = (target: EventTarget | null): boolean =>
  typeof Element !== 'undefined' && target instanceof Element && target.closest('input, select, textarea, dialog, [role="dialog"]') !== null;

/** Which preset is up, and what moves it on. Used by the main screen and by Stage view. */
export class Stage {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  /** Stage view: full screen and locked. */
  active = false;
  /** The main screen or the preset editor is open, where presets are played as well. */
  private playable = false;
  /** Pedals step through presets on the main screen, but not while one is being edited. */
  private stepping = false;
  /** A preset has been chosen. Until then, the piano simply has its own sound. */
  selected = false;
  position: StagePosition = { setlistId: null, itemId: null, index: 0 };
  /** A favourite tapped in the grid. The place in the setlist stays where it was. */
  private guest: string | null = null;
  /** Chosen while the piano was away. */
  private pending = false;
  /** The current preset plays hidden sounds, so it needs the keys back after an interruption. */
  private wantsKeys = false;
  private readonly bounce = new Debounce();
  private readonly detector = new TriggerDetector();

  constructor(
    private readonly app: KeysApp,
    private readonly settings: SettingsStore,
    private readonly store: KeyValueStore,
  ) {
    this.follow(app.rig);
    app.onRigChange((rig) => this.follow(rig));
    app.library.onChange(() => this.changes.emit());
    this.restore();
  }

  get title(): string {
    return this.app.library.findSetlist(this.position.setlistId)?.name ?? 'All presets';
  }

  get entries(): StageEntry[] {
    const { library } = this.app;
    const setlist = library.findSetlist(this.position.setlistId);
    if (!setlist) return byFamily(library.presets).map((preset) => ({ id: preset.id, preset }));
    return library.entries(setlist).map(({ item, preset }) => ({ id: item.id, preset }));
  }

  /** The current place, also after the setlist was edited. */
  get index(): number {
    const { entries } = this;
    const found = entries.findIndex((e) => e.id === this.position.itemId);
    return found >= 0 ? found : Math.max(0, Math.min(this.position.index, entries.length - 1));
  }

  get current(): Preset | null {
    const guest = this.guest && this.app.library.find(this.guest);
    return guest || (this.entries[this.index]?.preset ?? null);
  }

  get isGuest(): boolean {
    return this.guest !== null && this.app.library.find(this.guest) !== undefined;
  }

  get upcoming(): Preset | null {
    return this.entries[this.selected ? this.index + 1 : this.index]?.preset ?? null;
  }

  /** Start on purpose: opens Stage view and sends the preset. */
  open(setlistId: string | null, index = 0): void {
    this.position = { setlistId, itemId: null, index };
    this.active = true;
    this.save();
    this.changes.emit();
    this.goTo(index);
  }

  /** Lock what is on screen now. Nothing is sent. */
  lock(): void {
    this.active = true;
    this.save();
    this.changes.emit();
  }

  /** Back to the main screen. The sound stays. */
  unlock(): void {
    this.active = false;
    this.save();
    this.changes.emit();
  }

  /** Whether presets can be played from the screen that is open. Elsewhere the piano has its own keys back. */
  setPlayable(on: boolean, steps = on): void {
    this.stepping = steps;
    if (on === this.playable) return;
    this.playable = on;
    const { last } = this.app.rig.recaller;
    const underway = last?.status === 'sending' && last.presetId === this.current?.id;
    if (on && !underway) this.resume();
    else if (on) return;
    else if (!this.active) this.app.rig.recaller.letGo();
  }

  /** Presets can be played right now. */
  get on(): boolean {
    return this.active || this.playable;
  }

  private get steps(): boolean {
    return this.active || this.stepping;
  }

  /** Show another list. The sound does not change until a preset is tapped. */
  show(setlistId: string | null): void {
    const { current, selected } = this;
    this.position = { setlistId, itemId: null, index: 0 };
    this.guest = null;
    // Stay on the preset that is sounding, if the new list has it.
    const index = current && selected ? this.entries.findIndex((e) => e.preset.id === current.id) : -1;
    if (index >= 0) this.position = { setlistId, itemId: this.entries[index].id, index };
    this.selected = index >= 0;
    this.save();
    this.changes.emit();
  }

  /** Play a preset, wherever it is. */
  play(presetId: string): void {
    const index = this.entries.findIndex((e) => e.preset.id === presetId);
    if (index >= 0) this.goTo(index);
    else this.playFavorite(presetId);
  }

  step(action: StepAction): void {
    if (this.guest && action === 'previous') return this.goTo(this.index); // back to the setlist
    if (!this.selected) {
      if (action === 'next') this.goTo(this.index); // nothing chosen yet: start here
      return;
    }
    this.goTo(this.index + (action === 'next' ? 1 : -1));
  }

  goTo(index: number): void {
    const entry = this.entries[index];
    if (!entry) return; // at either end: never wrap around by surprise
    this.guest = null;
    this.selected = true;
    this.position = { ...this.position, itemId: entry.id, index };
    this.save();
    this.apply();
  }

  playFavorite(presetId: string): void {
    this.guest = presetId;
    this.selected = true;
    this.apply();
  }

  /** The player took the keys back on purpose: do not grab them again. */
  letGo(): void {
    this.wantsKeys = false;
  }

  /** After a lost link or a trip to another app, hidden sounds need to be started again. */
  resume(): void {
    const { session, player } = this.app.rig;
    if (this.on && this.wantsKeys && !player.playing && session.snapshot.status === 'ready') this.apply();
  }

  /** Send the current preset, now or when the piano is back. */
  apply(): void {
    const preset = this.current;
    if (!preset) return;
    this.wantsKeys = preset.expanded !== null;
    if (this.wantsKeys && this.app.hidden) return; // resume() sends it
    this.pending = this.app.rig.session.snapshot.status !== 'ready';
    this.changes.emit();
    if (this.pending) return;
    const { session, recaller } = this.app.rig;
    let dropped = false;
    const stop = session.onChange((s) => (dropped ||= s.status !== 'ready'));
    void this.app.recall(preset).finally(stop).then(() => {
      // The link broke while sending, so some settings may be missing even if it is back by now.
      const { last } = recaller;
      if (!dropped || !this.on || this.current?.id !== preset.id) return;
      if (last?.presetId === preset.id && last.status !== 'verified' && last.status !== 'sending') this.apply();
    });
  }

  /** What we know about the piano compared with the current preset. Only the piano's own reports count. */
  soundStatus(): SoundStatus {
    const preset = this.current;
    const { session, recaller, player } = this.app.rig;
    if (!preset || session.snapshot.status !== 'ready') return { kind: 'offline', willSend: this.pending };
    const last = recaller.last?.presetId === preset.id ? recaller.last : null;
    if (last?.status === 'sending') return { kind: 'sending' };
    const wanted = valuesToSend(preset);
    const live = session.state.values;
    const fields = PRESET_FIELDS.filter((f) => wanted[f] !== undefined && !sameValue(live[f], wanted[f]));
    if (last?.status === 'failed') return { kind: 'failed' };
    if (preset.expanded && recaller.playingId !== preset.id) return { kind: 'released' };
    if (!preset.expanded && player.playing) return { kind: 'failed' };
    if (last?.status === 'partial' && fields.length > 0) return { kind: 'partial', fields };
    return fields.length === 0 ? { kind: 'applied' } : { kind: 'differs', fields };
  }

  /** Page-turner pedals arrive as key presses. */
  handleKey(event: KeyboardEvent): void {
    if (!this.steps || isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    const action = actionFor(this.settings.values.pedalKeys, keyId(event));
    if (!action) return;
    event.preventDefault(); // no scrolling, and no pressing of a focused button
    event.stopPropagation();
    if (!event.repeat && this.bounce.pass()) this.step(action);
  }

  private follow(rig: Rig): void {
    // The key or pedal that means "next" should not be heard while we play the notes.
    rig.player.swallow = (msg) => this.steps && isTrigger(this.settings.values.trigger, msg);
    rig.session.onMessage((msg) => {
      // Keep the detector up to date even when it is not used.
      const fires = this.detector.fires(this.settings.values.trigger, msg);
      if (fires && this.steps && this.app.rig === rig && this.bounce.pass()) this.step('next');
    });
    rig.session.onChange((s) => {
      if (this.app.rig !== rig) return;
      if (s.status === 'ready' && this.pending && this.on) this.apply();
      else if (s.status === 'ready') this.resume();
      this.changes.emit();
    });
    rig.player.onChange(() => this.changes.emit());
    rig.session.state.onChange(() => this.changes.emit());
    rig.recaller.onChange(() => this.changes.emit());
  }

  private save(): void {
    this.store.set(KEY, JSON.stringify({ ...this.position, active: this.active, selected: this.selected }));
  }

  private restore(): void {
    try {
      const raw = JSON.parse(this.store.get(KEY) ?? 'null');
      if (!raw) return;
      this.position = {
        setlistId: typeof raw.setlistId === 'string' ? raw.setlistId : null,
        itemId: typeof raw.itemId === 'string' ? raw.itemId : null,
        index: Number.isInteger(raw.index) && raw.index >= 0 ? raw.index : 0,
      };
      // Only the place is restored. The sound is left alone: the piano may be in use.
      this.active = raw.active === true;
      this.selected = this.active && raw.selected !== false;
    } catch {
      // Start from the top.
    }
  }
}

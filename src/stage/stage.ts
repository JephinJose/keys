import type { KeysApp, Rig } from '../app';
import { EFFECTS, type ExpandedSetup } from '../presets/expanded';
import { byFamily } from '../presets/family';
import { toHidden } from '../presets/convert';
import { hiddenReady } from '../link';
import { sameValue } from '../piano/recall';
import { paramDef } from '../protocol/params';
import { PRESET_FIELDS, captureValues, createPreset, valuesToSend, type Outgoing, type Preset, type PresetField, type PresetValues, GRAND_ID } from '../presets/preset';
import type { SettingsStore, StepAction } from '../settings';
import type { KeyValueStore } from '../util/storage';
import { Listeners } from '../util/listeners';
import { Debounce, TriggerDetector, actionFor, isTrigger, keyId } from './input';

const KEY = 'keys.stage';
/** Stands for the piano's own sound, when no preset has been chosen. */
const PIANO = 'the piano itself';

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

/** Changes made while playing. They last until another preset is tapped, or become part of this one with keep(). */
export interface Tweak {
  values?: PresetValues;
  expanded?: ExpandedSetup | null;
}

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
  private live: (Tweak & { id: string; whole?: boolean }) | null = null;
  /** Chosen while the piano was away. */
  private pending = false;
  /** The current preset plays hidden sounds, so it needs the keys back after an interruption. */
  private wantsKeys = false;
  /** What the panel was set to before the app took the keys. */
  private panel: PresetValues = {};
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

  /** The preset that is up, with what was changed while playing. */
  get current(): Preset | null {
    const { saved, live } = this;
    if (!saved || live?.id !== saved.id) return saved;
    return {
      ...saved,
      values: live.whole ? live.values ?? {} : { ...saved.values, ...live.values },
      expanded: live.expanded === undefined ? saved.expanded : live.expanded,
    };
  }

  /** The same preset as it is in the library. */
  private get saved(): Preset | null {
    const guest = this.guest && this.app.library.find(this.guest);
    return guest || (this.entries[this.index]?.preset ?? null);
  }

  /** Something was changed that keep() would save. The speed of an effect is played, not set. */
  get tweaked(): boolean {
    const { saved, current } = this;
    const plain = (p: Preset) => JSON.stringify([
      PRESET_FIELDS.map((f) => p.values[f] ?? null),
      p.expanded && { ...p.expanded, effect: p.expanded.effect?.type ?? null },
    ]);
    return this.selected && saved !== null && current !== null && saved !== current && plain(saved) !== plain(current);
  }

  /** Change what plays now. The saved preset stays as it is. */
  tweak({ values, expanded }: Tweak): void {
    const { saved, live } = this;
    if (!saved || !this.selected) return;
    const before = live?.id === saved.id ? live : null;
    this.live = {
      id: saved.id,
      whole: before?.whole,
      values: { ...before?.values, ...values },
      expanded: expanded === undefined ? before?.expanded : expanded,
    };
    this.changes.emit();
    this.refresh();
  }

  /** The Tone page: what plays now, all of it. The saved preset stays as it is until Save. */
  replace({ values, expanded }: { values: PresetValues; expanded: ExpandedSetup | null }): void {
    const { saved } = this;
    if (!saved || !this.selected) return;
    this.live = { id: saved.id, whole: true, values, expanded };
    this.changes.emit();
    this.refresh();
  }

  /** Make the changes part of the preset. Returns a function that takes them out again. */
  keep(): () => void {
    const { saved, current } = this;
    if (!saved || !current || saved === current) return () => {};
    const { values, expanded } = saved;
    this.live = null;
    this.app.library.update(saved.id, { values: current.values, expanded: current.expanded });
    return () => {
      this.app.library.update(saved.id, { values, expanded });
      if (this.current?.id === saved.id) this.refresh();
    };
  }

  /** Back to the preset as it was saved. */
  dropTweaks(): void {
    if (!this.live) return;
    this.live = null;
    this.changes.emit();
    this.refresh();
  }

  /** The next speed of the effect that plays: the switch of a rotary speaker. */
  nextSpeed(): void {
    const setup = this.current?.expanded;
    if (!setup?.effect) return;
    const { type, speed } = setup.effect;
    const speeds: readonly (typeof speed)[] = EFFECTS[type].speeds;
    this.tweak({ expanded: { ...setup, effect: { type, speed: speeds[(speeds.indexOf(speed) + 1) % speeds.length] } } });
  }

  /**
   * The preset as the piano should get it: with the transpose of the keyboard, unless it has its own.
   * The FP-30 does not transpose its own sounds when an app asks for it (found on a real one), so
   * with a cable their hidden twins play instead, and the app moves the notes.
   */
  outgoing(preset: Preset): Outgoing {
    const out = this.asPanel(preset);
    if (out.expanded || out.values.transpose === 0 || !hiddenReady(this.app)) return out;
    return { ...out, expanded: toHidden({ ...this.panel, ...out.values }), twin: true };
  }

  /** Transpose, volume, tuning, touch and the metronome belong to the keyboard, never to a preset, also one saved before that was so. */
  private asPanel(preset: Preset): Preset {
    const { masterVolume: _v, masterTuning: _t, metronomeTempo: _m, metronomeBeat: _b, keyTouch: _k, ...values } = preset.values;
    return { ...preset, values: { ...values, transpose: this.app.globals.sharedTranspose } };
  }

  /** What should sound: the preset, or the piano's own sound while it is transposed. */
  private get up(): Preset | null {
    if (this.selected) return this.current;
    const { globals, rig } = this.app;
    if (!rig.player.playing && globals.sharedTranspose === 0) return null;
    const values = { ...this.panel, ambience: globals.value('ambience'), brilliance: globals.value('brilliance') };
    return { ...createPreset("The piano's own sound", values), id: PIANO };
  }

  /** The keys play through the app, or should. */
  get throughApp(): boolean {
    const { up } = this;
    return up !== null && this.outgoing(up).expanded !== null;
  }

  /** Bring the piano up to date after an edit. False when this preset is not the one on the piano. */
  refresh(): boolean {
    const { up } = this;
    const { recaller, session, player } = this.app.rig;
    const { last } = recaller;
    if (!up || session.snapshot.status !== 'ready') return false;
    if (last?.presetId !== up.id) {
      if (this.selected || !this.throughApp || !this.on) return false;
      this.apply();
      return true;
    }
    const hidden = this.throughApp;
    if (last.expanded !== hidden) {
      this.apply(); // from the piano's own sounds to hidden ones, or back
      return true;
    }
    // The player took the keys back. An edit must not grab them again.
    if (hidden && !player.playing && last.status !== 'sending') {
      if (up.expanded) return false;
      this.apply(); // but transposing one of the piano's own sounds asks for exactly that
      return true;
    }
    recaller.refresh(this.outgoing(up));
    return true;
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
    const { current, selected, live } = this;
    this.live = null;
    this.position = { setlistId, itemId: null, index: 0 };
    this.guest = null;
    // Stay on the preset that is sounding, if the new list has it.
    const index = current && selected ? this.entries.findIndex((e) => e.preset.id === current.id) : -1;
    if (index >= 0) { this.position = { setlistId, itemId: this.entries[index].id, index }; this.live = live; }
    this.selected = index >= 0;
    // The Grand Piano is in every bank: it stays up, with what was changed in it.
    if (selected && current?.id === GRAND_ID) { this.guest = GRAND_ID; this.selected = true; this.live = live; }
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
    this.live = null;
    this.selected = true;
    this.position = { ...this.position, itemId: entry.id, index };
    this.save();
    this.apply();
  }

  playFavorite(presetId: string): void {
    this.guest = presetId;
    this.live = null;
    this.selected = true;
    this.apply();
  }

  /** The player took the keys back on purpose: do not grab them again. */
  letGo(): void {
    this.wantsKeys = false;
    if (!this.selected) this.app.globals.forget();
  }

  /** After a lost link or a trip to another app, hidden sounds need to be started again. */
  resume(): void {
    const { session, player, recaller: { last } } = this.app.rig;
    // Saved over on the Multi-split page: the piano still has the preset as it was.
    const replaced = this.selected && this.current?.expanded != null && last?.presetId === this.current.id && !last.expanded;
    if (this.on && (this.wantsKeys || replaced) && !player.playing && session.snapshot.status === 'ready') this.apply();
  }

  /** Send the current preset, now or when the piano is back. */
  apply(): void {
    const { player: { playing }, session: { state } } = this.app.rig;
    if (!playing) this.panel = captureValues(state.values);
    const preset = this.up;
    if (!preset) return;
    this.wantsKeys = this.throughApp;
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
      if (!dropped || !this.on || this.up?.id !== preset.id) return;
      if (last?.presetId === preset.id && last.status !== 'verified' && last.status !== 'sending') this.apply();
    }).catch((error: unknown) => this.app.logError(error));
  }

  /** What we know about the piano compared with the current preset. Only the piano's own reports count. */
  soundStatus(): SoundStatus {
    const preset = this.current;
    const { session, recaller, player } = this.app.rig;
    if (!preset || session.snapshot.status !== 'ready') return { kind: 'offline', willSend: this.pending };
    const last = recaller.last?.presetId === preset.id ? recaller.last : null;
    if (last?.status === 'sending') return { kind: 'sending' };
    // How it went out, which for one of the piano's own sounds depends on the transpose.
    const out = this.outgoing(preset);
    const hidden = last ? last.expanded : out.expanded !== null && preset.expanded !== null;
    const wanted = valuesToSend(hidden ? { ...out, twin: false } : this.asPanel(preset));
    const live = session.state.values;
    const fields = PRESET_FIELDS.filter((f) => wanted[f] !== undefined && !sameValue(live[f], wanted[f]));
    if (last?.status === 'failed') return { kind: 'failed' };
    if (hidden && recaller.playingId !== preset.id) return { kind: 'released' };
    if (!hidden && player.playing) return { kind: 'failed' };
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
    rig.session.onReport(({ address }) => {
      if (this.app.rig === rig && address === paramDef('tone').address) this.toneButton();
    });
    rig.recaller.onChange(() => this.changes.emit());
  }

  /**
   * A tone button on the piano was pressed while the app plays the sound. The piano has
   * already picked the tone (the last one used in that group), so it gets its keys and
   * its own sound back. Transposed, the app plays that tone's hidden twin instead.
   */
  private toneButton(): void {
    const { player, recaller, session } = this.app.rig;
    if (!player.playing || recaller.last?.status === 'sending') return;
    this.selected = false;
    this.guest = null;
    this.live = null;
    // Hidden sounds play on one plain keyboard, so that is how the piano is set now.
    this.panel = captureValues(session.state.values);
    this.save();
    this.apply();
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

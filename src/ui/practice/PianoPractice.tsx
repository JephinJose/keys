import { useMemo, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { coach, Practice, summarize, WINDOW_MS, type Hands, type Mode, type Options } from '../../practice/engine';
import { Progress } from '../../practice/progress';
import { parseMidiFile, type Difficulty, type Song } from '../../practice/song';
import { SONGS } from '../../practice/songs';
import { localStore } from '../../util/storage';
import { Player } from './Player';

const IMPORTED = 'keys.practice.imported';
const LAST = 'keys.practice.options';
const LEVELS: Difficulty[] = ['Easy', 'Medium', 'Hard'];

const load = <T,>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStore.get(key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
};

type View =
  | { name: 'library' }
  | { name: 'setup'; song: Song }
  | { name: 'free' }
  | { name: 'play'; practice: Practice; metronome: boolean }
  | { name: 'summary'; practice: Practice };

/** Falling-notes practice on the piano that is connected, or on the keys on screen. */
export function PianoPractice({ app }: { app: KeysApp }) {
  const progress = useMemo(() => new Progress(), []);
  const [view, setView] = useState<View>({ name: 'library' });
  const go = (v: View) => { setView(v); scrollTo(0, 0); };

  if (view.name === 'setup') return <Setup app={app} song={view.song} back={() => go({ name: 'library' })} free={() => go({ name: 'free' })}
    start={(o, metronome) => go({ name: 'play', practice: new Practice(view.song, o), metronome })} />;
  if (view.name === 'free') return (
    <main class="practice wide">
      <h1 class="sr-only">Free play</h1>
      <Player app={app} practice={null} metronome={false} />
      <button type="button" class="plain" onClick={() => go({ name: 'library' })}>Back to songs</button>
    </main>
  );
  if (view.name === 'play') {
    const finish = () => {
      const p = view.practice;
      const s = summarize(p);
      if (p.practicedS >= 5) progress.add({
        songId: p.song.id, hands: p.options.hands, mode: p.options.mode, tempoPct: Math.round(p.options.tempo * 100),
        accuracy: s.accuracy, durationS: Math.round(p.practicedS), at: Date.now(),
      });
      go({ name: 'summary', practice: p });
    };
    return (
      <main class="practice wide">
        <h1 class="sr-only">{view.practice.song.title}</h1>
        <Player app={app} practice={view.practice} metronome={view.metronome} onEnd={finish} />
      </main>
    );
  }
  if (view.name === 'summary') return <Summary practice={view.practice} progress={progress}
    again={(o) => go({ name: 'play', practice: new Practice(view.practice.song, { ...view.practice.options, ...o }), metronome: false })}
    library={() => go({ name: 'library' })} />;
  return <Library progress={progress} open={(song) => go({ name: 'setup', song })} />;
}

function Library({ progress, open }: { progress: Progress; open: (song: Song) => void }) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<Difficulty | 'all'>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [imported, setImported] = useState<Song[]>(() => load<Song[]>(IMPORTED, []).filter((s) => Array.isArray(s?.notes)));
  const [error, setError] = useState<string | null>(null);
  const [, refresh] = useState(0);
  const favorites = progress.favorites;
  const q = query.trim().toLowerCase();
  const songs = [...SONGS, ...imported].filter((s) =>
    (level === 'all' || s.difficulty === level) && (!onlyFavorites || favorites.has(s.id)) &&
    (!q || `${s.title} ${s.composer}`.toLowerCase().includes(q)));

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const song = parseMidiFile(new Uint8Array(await file.arrayBuffer()), file.name.replace(/\.midi?$/i, ''));
      const next = [...imported.filter((s) => s.id !== song.id), song].slice(-20);
      localStore.set(IMPORTED, JSON.stringify(next));
      setImported(next);
      setError(null);
    } catch (e) {
      setError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  };

  return (
    <main class="practice">
      <h1>Piano Practice</h1>
      <div class="practice-stats">
        <div><strong>{progress.streak()}</strong><small>day streak</small></div>
        <div><strong>{progress.minutesThisWeek()}</strong><small>minutes this week</small></div>
        <div><strong>{progress.sessions.length}</strong><small>sessions</small></div>
      </div>
      <div class="practice-filters">
        <input type="search" placeholder="Search songs" aria-label="Search songs" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
        <select aria-label="Difficulty" value={level} onChange={(e) => setLevel(e.currentTarget.value as Difficulty | 'all')}>
          <option value="all">All levels</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <label class="check"><input type="checkbox" checked={onlyFavorites} onChange={(e) => setOnlyFavorites(e.currentTarget.checked)} /> Favourites</label>
      </div>
      <ul class="practice-songs">
        {songs.map((s) => {
          const best = progress.best(s.id);
          const fav = favorites.has(s.id);
          return (
            <li key={s.id}>
              <button type="button" class="plain" onClick={() => open(s)}>
                <strong>{s.title}</strong>
                <small>{s.composer} · {s.difficulty}{best !== null ? ` · best ${best}%` : ''}</small>
              </button>
              <button type="button" class="star plain" aria-pressed={fav} aria-label={`Favourite ${s.title}`}
                onClick={() => { progress.toggleFavorite(s.id); refresh((x) => x + 1); }}>{fav ? '★' : '☆'}</button>
            </li>
          );
        })}
      </ul>
      {!songs.length && <p class="hint">No songs match.</p>}
      <label class="button plain">
        Add a MIDI file
        <input type="file" accept=".mid,.midi,audio/midi" class="sr-only" onChange={(e) => { void importFile(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
      </label>
      {error && <p role="alert">{error}</p>}
      <p class="hint">Only add music you may use: public domain or your own.</p>
    </main>
  );
}

function Setup({ app, song, back, free, start }: {
  app: KeysApp; song: Song; back: () => void; free: () => void;
  start: (o: Options, metronome: boolean) => void;
}) {
  const last = load<Partial<Options & { metronome: boolean }>>(LAST, {});
  const bars = Math.ceil(song.notes.reduce((e, n) => Math.max(e, n.beat + n.beats), 0) / song.beatsPerBar - 1e-9);
  const [hands, setHands] = useState<Hands>(last.hands ?? 'R');
  const [mode, setMode] = useState<Mode>(last.mode ?? 'wait');
  const [difficulty, setDifficulty] = useState<Difficulty>(song.difficulty);
  const [tempo, setTempo] = useState(last.tempo ?? 0.75);
  const [loopOn, setLoopOn] = useState(false);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(Math.min(4, bars));
  const [metronome, setMetronome] = useState(last.metronome ?? false);
  const seg = <T extends string>(label: string, value: T, set: (v: T) => void, items: [T, string][]) => (
    <fieldset class="segmented">
      <legend>{label}</legend>
      {items.map(([v, text]) => (
        <label key={v}><input type="radio" name={label} checked={value === v} onChange={() => set(v)} /><span>{text}</span></label>
      ))}
    </fieldset>
  );
  const go = () => {
    const options: Options = { hands, mode, tempo, difficulty, loop: loopOn ? [from - 1, Math.max(from, to)] : null };
    localStore.set(LAST, JSON.stringify({ hands, mode, tempo, metronome }));
    // Ask for the piano only now, inside the tap, when it was used before or Web MIDI is here.
    if (app.rig.session.snapshot.status === 'disconnected' && app.rig.kind === 'web-midi') void app.connect('web-midi');
    start(options, metronome);
  };
  return (
    <main class="practice">
      <h1>{song.title}</h1>
      <p class="hint">{song.composer} · {song.difficulty} · {song.bpm} bpm · {bars} bars</p>
      <div class="segmented tabs" role="tablist">
        <button type="button" role="tab" aria-selected="true">Learn</button>
        <button type="button" role="tab" aria-selected="false" class="plain" onClick={free}>Free play</button>
      </div>
      {seg('Hand', hands, setHands, [['L', 'Left'], ['R', 'Right'], ['both', 'Both']])}
      {seg('Mode', mode, setMode, [['wait', 'Wait for me'], ['play', 'Play along']])}
      {seg('Timing', difficulty, setDifficulty, LEVELS.map((l) => [l, `${l} (±${WINDOW_MS[l]} ms)`]))}
      <label class="field">Tempo {Math.round(tempo * 100)}% ({Math.round(song.bpm * tempo)} bpm)
        <input type="range" min={0.25} max={1} step={0.05} value={tempo} onInput={(e) => setTempo(Number(e.currentTarget.value))} />
      </label>
      <label class="check"><input type="checkbox" checked={loopOn} onChange={(e) => setLoopOn(e.currentTarget.checked)} /> Loop a section</label>
      {loopOn && (
        <div class="practice-filters">
          <label>From bar <select value={from} onChange={(e) => setFrom(Number(e.currentTarget.value))}>
            {Array.from({ length: bars }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
          <label>to bar <select value={to} onChange={(e) => setTo(Number(e.currentTarget.value))}>
            {Array.from({ length: bars }, (_, i) => i + 1).filter((b) => b >= from).map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
        </div>
      )}
      <label class="check"><input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.currentTarget.checked)} /> Metronome</label>
      <button type="button" class="start" onClick={go}>Start</button>
      <button type="button" class="plain" onClick={back}>Back to songs</button>
    </main>
  );
}

function Summary({ practice: p, progress, again, library }: {
  practice: Practice; progress: Progress; again: (o: Partial<Options>) => void; library: () => void;
}) {
  const s = useMemo(() => summarize(p), [p]);
  const tips = useMemo(() => coach(s, p.options), [s, p]);
  const mine = p.targets.filter((n) => n.mine && n.verdict !== 'skip' && (n.verdict !== 'pending' || n.t <= p.time));
  const range = 2 * WINDOW_MS[p.options.difficulty];
  const colour = { hit: 'var(--ok)', early: 'var(--left)', late: 'var(--right)', miss: 'var(--danger)', pending: 'var(--danger)', skip: '' };
  const hardest = s.hardestBars;
  return (
    <main class="practice">
      <h1>{s.accuracy}% accuracy</h1>
      <p class="hint">{p.song.title} · best {progress.best(p.song.id) ?? s.accuracy}%</p>
      <p>{s.counts.hit} good · {s.counts.early} early · {s.counts.late} late · {s.counts.miss} missed · {s.counts.wrong} wrong</p>
      <h2>Timing</h2>
      <svg class="practice-chart" viewBox="0 0 100 40" preserveAspectRatio="none" role="img"
        aria-label={`Each note, early above and late below. Average ${s.meanOffsetMs} ms.`}>
        <line x1="0" x2="100" y1="20" y2="20" stroke="var(--line)" stroke-width="0.4" />
        {mine.map((n, i) => (
          <circle key={i} cx={(n.t / p.end) * 98 + 1} r="1" fill={colour[n.verdict]}
            cy={n.offsetMs === null ? 38 : 20 + Math.max(-1, Math.min(1, n.offsetMs / range)) * 17} />
        ))}
      </svg>
      <p class="hint">Dots above the line came early, below came late; red along the bottom were missed.</p>
      {hardest.length > 0 && <p>Hardest bars: {hardest.join(', ')}</p>}
      <h2>Coach</h2>
      <ul>{tips.map((t) => <li key={t}>{t}</li>)}</ul>
      <button type="button" onClick={() => again({})}>Play again</button>
      {hardest.length > 0 && (
        <button type="button" class="plain" onClick={() => again({ loop: [Math.min(...hardest) - 1, Math.max(...hardest)], tempo: Math.max(0.25, p.options.tempo - 0.15) })}>
          Loop bars {Math.min(...hardest)}–{Math.max(...hardest)} slower
        </button>
      )}
      <button type="button" class="plain" onClick={library}>Back to songs</button>
    </main>
  );
}

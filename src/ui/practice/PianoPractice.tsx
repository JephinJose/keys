import { useMemo, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { coach, Practice, summarize, WINDOW_MS, type Hands, type Mode, type Options } from '../../practice/engine';
import { Progress } from '../../practice/progress';
import { parseMidiFile, type Difficulty, type Song } from '../../practice/song';
import { SONGS } from '../../practice/songs';
import { localStore } from '../../util/storage';
import { usePager } from '../Paged';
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

  if (view.name === 'setup') return <Setup app={app} progress={progress} song={view.song} back={() => go({ name: 'library' })} free={() => go({ name: 'free' })}
    start={(o, metronome) => go({ name: 'play', practice: new Practice(view.song, o), metronome })} />;
  if (view.name === 'free') return (
    <main class="practice wide">
      <h1 class="sr-only">Free play</h1>
      <Player app={app} practice={null} metronome={false}>
        <button type="button" class="plain" onClick={() => go({ name: 'library' })}>Back to songs</button>
      </Player>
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
  return <Library progress={progress} open={(song) => go({ name: 'setup', song })} free={() => go({ name: 'free' })} />;
}

function Library({ progress, open, free }: { progress: Progress; open: (song: Song) => void; free: () => void }) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<Difficulty | 'all'>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [imported, setImported] = useState<Song[]>(() => load<Song[]>(IMPORTED, []).filter((s) => Array.isArray(s?.notes)));
  const [error, setError] = useState<string | null>(null);
  const [, refresh] = useState(0);
  const [ref, pager] = usePager<HTMLUListElement>();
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
      <div class="practice-split">
        <aside class="practice-side">
          <h1>Piano Practice</h1>
          <div class="practice-stats">
            <div><strong>{progress.streak()}</strong><small>day streak</small></div>
            <div><strong>{progress.minutesThisWeek()}</strong><small>min this week</small></div>
            <div><strong>{progress.sessions.length}</strong><small>sessions</small></div>
          </div>
          <input type="search" placeholder="Search songs" aria-label="Search songs" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          <div class="chips practice-levels" role="group" aria-label="Difficulty">
            {(['all', ...LEVELS] as const).map((l) => (
              <button type="button" key={l} aria-pressed={level === l} onClick={() => setLevel(l)}>{l === 'all' ? 'All' : l}</button>
            ))}
            <button type="button" class="fav" aria-pressed={onlyFavorites} aria-label="Favourites only" onClick={() => setOnlyFavorites(!onlyFavorites)}>★</button>
          </div>
          <div class="practice-gap" />
          {error && <p role="alert" class="practice-error">{error}</p>}
          <button type="button" class="plain" onClick={free}>Free play</button>
          <label class="button plain practice-add">
            Add a MIDI file
            <input type="file" accept=".mid,.midi,audio/midi" class="sr-only" onChange={(e) => { void importFile(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
          </label>
          <p class="hint">Only add music you may use: public domain or your own.</p>
        </aside>
        <section class="practice-main" aria-label="Songs">
          <ul class="paged practice-songs" ref={ref}>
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
          {pager}
        </section>
      </div>
    </main>
  );
}

function Setup({ app, progress, song, back, free, start }: {
  app: KeysApp; progress: Progress; song: Song; back: () => void; free: () => void;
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
  const best = progress.best(song.id);
  const seg = <T extends string>(label: string, value: T, set: (v: T) => void, items: [T, string, string?][]) => (
    <fieldset class="segmented">
      <legend>{label}</legend>
      {items.map(([v, text, sub]) => (
        <label key={v}><input type="radio" name={label} checked={value === v} onChange={() => set(v)} />
          <span>{text}{sub && <small>{sub}</small>}</span></label>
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
  const barOptions = (min: number) => Array.from({ length: bars }, (_, i) => i + 1).filter((b) => b >= min).map((b) => <option key={b} value={b}>{b}</option>);
  return (
    <main class="practice">
      <div class="practice-split">
        <aside class="practice-side">
          <h1>{song.title}</h1>
          <p class="hint">{song.composer} · {song.difficulty} · {song.bpm} bpm · {bars} bars{best !== null ? ` · best ${best}%` : ''}</p>
          <div class="segmented tabs" role="tablist">
            <button type="button" role="tab" aria-selected="true">Learn</button>
            <button type="button" role="tab" aria-selected="false" onClick={free}>Free play</button>
          </div>
          <p class="practice-about">
            {mode === 'wait'
              ? <><strong>Wait for me:</strong> the notes stop at the keys until you play them, so you can go at your own pace.</>
              : <><strong>Play along:</strong> the song keeps time; play each note as it reaches the keys.</>}
            {' '}{hands === 'both' ? 'Both hands are yours.' : `You play the ${hands === 'L' ? 'left' : 'right'} hand; the other plays itself.`}
          </p>
          <div class="practice-gap" />
          <button type="button" class="start" onClick={go}>Start</button>
          <button type="button" class="plain" onClick={back}>Back to songs</button>
        </aside>
        <section class="practice-main practice-options" aria-label="Options">
          {seg('Hand', hands, setHands, [['L', 'Left'], ['R', 'Right'], ['both', 'Both']])}
          {seg('Mode', mode, setMode, [['wait', 'Wait for me'], ['play', 'Play along']])}
          {seg('Timing', difficulty, setDifficulty, LEVELS.map((l) => [l, l, `±${WINDOW_MS[l]} ms`]))}
          <fieldset class="tempo">
            <legend>Tempo</legend>
            <div class="tempo-row">
              <button type="button" aria-label="Slower" disabled={tempo <= 0.25} onClick={() => setTempo(Math.max(0.25, Math.round((tempo - 0.05) * 100) / 100))}>−</button>
              <output>{Math.round(tempo * 100)}%<small>{Math.round(song.bpm * tempo)} bpm</small></output>
              <button type="button" aria-label="Faster" disabled={tempo >= 1} onClick={() => setTempo(Math.min(1, Math.round((tempo + 0.05) * 100) / 100))}>+</button>
            </div>
          </fieldset>
          <fieldset class="loop">
            <legend>Loop</legend>
            <div class="loop-row">
              <button type="button" class="toggle" aria-pressed={loopOn} onClick={() => setLoopOn(!loopOn)}>{loopOn ? 'Bars' : 'Off'}</button>
              {loopOn && <>
                <select aria-label="From bar" value={from} onChange={(e) => { const f = Number(e.currentTarget.value); setFrom(f); if (to < f) setTo(f); }}>{barOptions(1)}</select>
                <span>to</span>
                <select aria-label="To bar" value={to} onChange={(e) => setTo(Number(e.currentTarget.value))}>{barOptions(from)}</select>
              </>}
            </div>
          </fieldset>
          <fieldset class="loop">
            <legend>Metronome</legend>
            <div class="loop-row">
              <button type="button" class="toggle" aria-pressed={metronome} aria-label="Metronome" onClick={() => setMetronome(!metronome)}>{metronome ? 'On' : 'Off'}</button>
            </div>
          </fieldset>
        </section>
      </div>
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
      <div class="practice-split">
        <aside class="practice-side">
          <h1 class="score">{s.accuracy}%<small>accuracy</small></h1>
          <p class="hint">{p.song.title} · best {progress.best(p.song.id) ?? s.accuracy}%</p>
          <div class="practice-counts">
            <span class="good"><strong>{s.counts.hit}</strong> good</span>
            <span class="early"><strong>{s.counts.early}</strong> early</span>
            <span class="late"><strong>{s.counts.late}</strong> late</span>
            <span class="miss"><strong>{s.counts.miss}</strong> missed</span>
            <span><strong>{s.counts.wrong}</strong> wrong</span>
          </div>
          <div class="practice-gap" />
          <button type="button" class="start" onClick={() => again({})}>Play again</button>
          {hardest.length > 0 && (
            <button type="button" class="plain" onClick={() => again({ loop: [Math.min(...hardest) - 1, Math.max(...hardest)], tempo: Math.max(0.25, p.options.tempo - 0.15) })}>
              {Math.min(...hardest) === Math.max(...hardest) ? `Loop bar ${hardest[0]} slower` : `Loop bars ${Math.min(...hardest)}–${Math.max(...hardest)} slower`}
            </button>
          )}
          <button type="button" class="plain" onClick={library}>Back to songs</button>
        </aside>
        <section class="practice-main practice-report" aria-label="Report">
          <h2>Timing</h2>
          <svg class="practice-chart" viewBox="0 0 100 40" preserveAspectRatio="none" role="img"
            aria-label={`Each note, early above and late below. Average ${s.meanOffsetMs} ms.`}>
            <line x1="0" x2="100" y1="20" y2="20" stroke="var(--line)" stroke-width="0.4" />
            {mine.map((n, i) => (
              <circle key={i} cx={(n.t / p.end) * 98 + 1} r="1" fill={colour[n.verdict]}
                cy={n.offsetMs === null ? 38 : 20 + Math.max(-1, Math.min(1, n.offsetMs / range)) * 17} />
            ))}
          </svg>
          <p class="hint">Above the line came early, below came late; red along the bottom were missed.{hardest.length > 0 && ` Hardest bars: ${hardest.join(', ')}.`}</p>
          <h2>Coach</h2>
          <ul class="practice-tips">{tips.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
      </div>
    </main>
  );
}

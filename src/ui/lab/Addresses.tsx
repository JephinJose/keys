import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { KeysApp } from '../../app';
import { INIT_AREAS, PARAM_NAMES, paramDef, type ParamName } from '../../protocol/params';
import { addressAdd } from '../../protocol/sysex';
import { useChanges, useJob } from '../hooks';
import type { LabProps } from './Lab';
import { hexAddress } from './LiveTable';
import { SPEAKER_CANDIDATES, findSpeakerSwitch, hex } from '../../lab/speakerSearch';
import { LIGHT_CANDIDATES, currentTone, restoreTone, tryLight } from '../../lab/lightTest';
import {
  DELAY_TRIES, SONG_STEPS, STICK_NAMES, answersFor, describeDelays, describeSong, describeStep, needsSwitch, runSongStep, setPlaying,
  startTimed, type AskedStep, type Heard, type SongStep, type StepResult,
} from '../../lab/usbSongs';
import { MOVE_ANSWERS, MOVE_STEPS, describeMove, runMove, type Moved } from '../../lab/songMoves';
import { toneName, type Tone } from '../../protocol/tones';

const UNVERIFIED = PARAM_NAMES.filter((n) => !paramDef(n).verified && paramDef(n).access !== 'w');

const ownerOf = (address: number): string =>
  PARAM_NAMES.find((n) => {
    const { address: start, length } = paramDef(n);
    return address >= start && address <= addressAdd(start, length - 1);
  }) ?? 'unknown';

/** Lets long names like metronomeDownbeat wrap between words on a phone. */
const Breakable = ({ name }: { name: string }) => <>{name.split(/(?=[A-Z])/).map((part) => [part, <wbr />])}</>;

function WriteTest({ app, name }: { app: KeysApp; name: ParamName }) {
  const { session } = app.rig;
  const { busy, run } = useJob();
  const [input, setInput] = useState('');
  const [result, setResult] = useState('');
  const address = hexAddress(paramDef(name).address);
  const value = Number(input);
  const valid = input !== '' && Number.isInteger(value) && value >= 0 && value <= 127;

  const write = () => run(async () => {
    const before = await session.readParam(name);
    const after = await session.writeParam(name, value, { lab: true });
    const line = `${name} (${address}): was ${before ?? 'no answer'}, wrote ${value}, reads ${after ?? 'no answer'}`;
    setResult(after === value ? `Accepted. ${line}` : `Not accepted. ${line}`);
    app.findings.notes.push(line);
  });
  return (
    <tr>
      <td><Breakable name={name} /><br /><span class="mono hint">{address}</span></td>
      <td data-testid={name}>{String(session.state.values[name] ?? '–')}</td>
      <td>
        <div class="row">
          <input type="number" inputMode="numeric" min="0" max="127" aria-label={`New value for ${name}`} value={input}
            onInput={(e) => setInput(e.currentTarget.value)} />
          <button type="button" disabled={busy || !valid} onClick={write}>Write</button>
        </div>
        {result && <p class="hint" role="alert">{result}</p>}
      </td>
    </tr>
  );
}

/** Tries the likely places for the speakers setting, one write at a time. */
function SpeakerSearch({ app }: { app: KeysApp }) {
  const { session } = app.rig;
  const { busy, error, run } = useJob();
  const [log, setLog] = useState<string[]>([]);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const mode = session.state.values.speakerMode;

  const start = () => run(async () => {
    const abort = (stop.current = new AbortController());
    setLog([]);
    try {
      const result = await findSpeakerSwitch(session, abort.signal, (line) => setLog((lines) => [...lines, line]));
      app.findings.notes.push(`Speaker switch search: ${result.found ? `found at ${hex(result.found.address)} (${result.found.kind})` : 'not found'}. ${result.log.join(' ')}`);
    } finally {
      stop.current = null;
    }
  });
  return (
    <section>
      <h2>Find the speaker switch</h2>
      <p>
        The piano says whether its speakers stay on with headphones, but not where an app can set it. This tries
        {` ${SPEAKER_CANDIDATES.length} `}likely addresses, one at a time, and stops at the first one that changes it. Then it sets the speakers back.
      </p>
      <p class="hint">
        Stay at the piano and do not touch it while this runs. Some addresses are untested, so the piano might do something
        else, such as start a song. Write down anything you see or hear. Speakers now: {mode === undefined ? '–' : mode === 0 ? 'on with headphones' : 'off with headphones'}.
      </p>
      {error && <p role="alert">{error}</p>}
      <div class="row">
        <button type="button" disabled={busy} onClick={start}>Start the search</button>
        <button type="button" disabled={!busy} onClick={() => stop.current?.abort()}>Stop</button>
      </div>
      {log.length > 0 && <ol class="mono search-log" aria-label="Speaker search log">{log.map((line, i) => <li key={i}>{line}</li>)}</ol>}
    </section>
  );
}

const SEEN = ['No button lit', 'The same button', 'Another button', 'Blinking, or something else'] as const;

/** Sends tones that are in no group, one at a time, and asks what the tone buttons show. */
function LightTest({ app }: { app: KeysApp }) {
  const { session } = app.rig;
  const { busy, error, run } = useJob();
  const [own, setOwn] = useState<Tone | null>(null);
  /** The try on the piano now, waiting for an answer. */
  const [step, setStep] = useState<number | null>(null);
  const [readsBack, setReadsBack] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => { setLog((lines) => [...lines, line]); app.findings.notes.push(`Tone lights: ${line}`); };

  const send = async (i: number) => {
    setStep(i);
    setReadsBack('');
    setReadsBack(await tryLight(session, LIGHT_CANDIDATES[i]));
  };
  const start = () => run(async () => {
    const tone = await currentTone(session);
    if (!tone) throw new Error('The piano did not say which tone it has. Try again.');
    setOwn(tone);
    setLog([]);
    await send(0);
  });
  const putBack = async (tone: Tone) => {
    if (!(await restoreTone(session, tone))) throw new Error(`The piano did not take ${toneName(tone)} back. Press a tone button on the piano.`);
  };
  const answer = (seen: string) => run(async () => {
    const i = step!;
    const { label, bytes } = LIGHT_CANDIDATES[i];
    note(`${label} (${bytes.join(' ')}): ${seen}. Reads back ${readsBack}.`);
    await putBack(own!);
    if (i + 1 < LIGHT_CANDIDATES.length) await send(i + 1);
    else { setStep(null); note(`Done. ${toneName(own!)} is back.`); }
  });
  const stop = () => run(async () => {
    setStep(null);
    await putBack(own!);
    note(`Stopped. ${toneName(own!)} is back.`);
  });

  return (
    <section>
      <h2>Tone lights off</h2>
      <p>
        The tone buttons light the group of the piano's own tone. This sends {LIGHT_CANDIDATES.length} tones that are in no group, one at a
        time. After each, look at the tone buttons, play a key, and tap what you see. Your tone goes back before the next one.
      </p>
      <p class="hint">Untested: the piano may refuse a tone, go quiet, or need switching off and on. Write down anything odd.</p>
      {error && <p role="alert">{error}</p>}
      {step === null ? (
        <div class="row"><button type="button" disabled={busy} onClick={start}>Start the light test</button></div>
      ) : (
        <div role="group" aria-label="What the tone buttons show">
          <p><strong>{step + 1} of {LIGHT_CANDIDATES.length}: {LIGHT_CANDIDATES[step].label}.</strong> The piano reads back: <span class="mono">{busy && !readsBack ? '…' : readsBack}</span>. What do the tone buttons show?</p>
          <div class="row">
            {SEEN.map((seen) => <button type="button" key={seen} disabled={busy} onClick={() => answer(seen)}>{seen}</button>)}
          </div>
          <div class="row"><button type="button" class="plain" disabled={busy} onClick={stop}>Stop and put my tone back</button></div>
        </div>
      )}
      {log.length > 0 && <ol class="mono search-log" aria-label="Light test log">{log.map((line, i) => <li key={i}>{line}</li>)}</ol>}
    </section>
  );
}

/** Times how long a WAV takes to start: Play goes out, the player taps when the song is heard. */
function StartDelay({ app, onDone }: { app: KeysApp; onDone: (line: string) => void }) {
  const { busy, error, run } = useJob();
  const [times, setTimes] = useState<number[]>([]);
  /** When Play went out; null while no song is being timed. */
  const [sentAt, setSentAt] = useState<number | null>(null);
  const start = () => run(async () => setSentAt(await startTimed(app.rig.session)));
  const heard = () => {
    const all = [...times, performance.now() - sentAt!];
    setSentAt(null);
    setTimes(all);
    if (all.length === DELAY_TRIES) onDone(describeDelays(all));
  };
  return (
    <>
      <p><strong>How long does the song take to start? Try {Math.min(times.length + 1, DELAY_TRIES)} of {DELAY_TRIES}.</strong></p>
      <p class="hint">Tap Start the song. It stops first, then starts after a moment. Tap I hear it at the first sound.</p>
      {error && <p role="alert">{error}</p>}
      <div class="row">
        <button type="button" disabled={busy || sentAt !== null} onClick={start}>{busy ? 'Wait for it…' : 'Start the song'}</button>
        <button type="button" disabled={sentAt === null} onClick={heard}>I hear it</button>
        <button type="button" disabled={busy} onClick={() => onDone('Start delay: skipped, no song was heard.')}>No song starts</button>
      </div>
    </>
  );
}

/** Tries to run the WAV files on a USB stick in the piano, one command at a time, and asks what plays. */
function UsbSongTest({ app, show }: LabProps) {
  const { session } = app.rig;
  const { busy, error, run } = useJob();
  const [running, setRunning] = useState(false);
  /** The song heard last, to compare the next one with. */
  const [song, setSong] = useState<Heard>('Song 2');
  /** The switch stopped the song, so steps that need silence can run. */
  const [switchWorks, setSwitchWorks] = useState(true);
  /** The step waiting for the player. The start delay has no result to ask about. */
  const [step, setStep] = useState<{ name: AskedStep; result: StepResult } | { name: 'delay' } | null>(null);
  /** The step to send next, kept so a step that failed can be tried again. */
  const [next, setNext] = useState<{ after: SongStep | null; works: boolean } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => { setLog((lines) => [...lines, line]); app.findings.notes.push(`USB WAV files: ${line}`); };

  // Each step changes the length of the text, which moves the test to another page: turn along.
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (running || shown.current) show(running ? '.wav-test .together' : '.wav-test');
    shown.current = running;
  }, [running, step, busy]);

  const finish = async (line: string) => {
    setRunning(false);
    setStep(null);
    setNext(null);
    note(line);
    await setPlaying(session, false);
  };
  /** Goes on to the step after this one that can run. */
  const goOn = async (after: SongStep | null, works: boolean) => {
    setStep(null);
    setNext({ after, works });
    const name = SONG_STEPS.slice(after ? SONG_STEPS.indexOf(after) + 1 : 0).find((s) => works || !needsSwitch(s));
    if (!name) return finish('Done.');
    setStep(name === 'delay' ? { name } : { name, result: await runSongStep(session, name) });
  };
  const start = () => { setLog([]); setSong('Song 2'); setSwitchWorks(true); setStep(null); setNext(null); setRunning(true); };
  const begin = () => run(async () => {
    note(`Song 2 started on the piano: ${await describeSong(session)}.`);
    await goOn(null, true);
  });
  const answer = (name: AskedStep, result: StepResult, heard: Heard) => run(async () => {
    note(describeStep(name, result, song, heard));
    let works = switchWorks;
    if (name === 'stop') {
      works = heard === 'Yes';
      setSwitchWorks(works);
      if (!works) note('Skipped every step that needs the switch.');
    } else setSong(heard);
    await goOn(name, works);
  });
  const timed = (line: string) => run(async () => { note(line); await goOn('delay', switchWorks); });

  return (
    <section class="wav-test">
      <h2>WAV files on a USB stick</h2>
      {/* Out of the way while the test runs, so a question and its buttons share a page. */}
      {!running && (
        <>
          <p>
            The piano plays WAV files from a USB stick by itself, and an app can stop them. This tests whether an app can also start
            and choose them, and how long they take to start.
          </p>
          <p>
            Format the stick on the piano. Then put at least three songs on it, not in folders, named {STICK_NAMES[0]}, {STICK_NAMES[1]} and {STICK_NAMES[2]}.
            They must be 44.1 kHz and 16-bit. Pick songs you can tell apart that start straight away.
          </p>
          <p class="hint">
            Untested: the piano might do something else. Formatting erases the stick. If the piano holds a recording you want to keep,
            save it to another stick first: hold FUNCTION and press the play button. This test writes nothing to the stick.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!running ? (
        <div class="row"><button type="button" disabled={busy} onClick={start}>Start the WAV test</button></div>
      ) : (
        <div class="together" role="group" aria-label="WAV test">
          {step?.name === 'delay' ? <StartDelay app={app} onDone={timed} /> : step ? (
            <>
              <p><strong>{step.result.question}</strong></p>
              <div class="row">
                {answersFor(step.name).map((heard) => (
                  <button type="button" key={heard} disabled={busy} onClick={() => answer(step.name, step.result, heard)}>{heard}</button>
                ))}
              </div>
            </>
          ) : busy ? <p>Working. Leave the piano alone and listen…</p> : next ? (
            <div class="row"><button type="button" onClick={() => run(() => goOn(next.after, next.works))}>Try this step again</button></div>
          ) : (
            <>
              <p><strong>
                Play Song 2 on the piano: hold the play button and press C♯7, the C♯ near the right end. Then hold it again and press
                the white key just above. After this, leave the piano alone.
              </strong></p>
              <div class="row"><button type="button" onClick={begin}>Song 2 plays</button></div>
            </>
          )}
          <div class="row"><button type="button" class="plain" disabled={busy} onClick={() => run(() => finish('Stopped.'))}>Stop the test</button></div>
        </div>
      )}
      {log.length > 0 && <ol class="mono search-log" aria-label="WAV test log">{log.map((line, i) => <li key={i}>{line}</li>)}</ol>}
    </section>
  );
}

/** Presses rewind, forward and back to start on a WAV that speaks its time, and asks what that did. */
function SongMoveTest({ app, show }: LabProps) {
  useChanges(app.songs.onChange);
  const { session } = app.rig;
  const { busy, error, run } = useJob();
  /** null: not running. A step past the end never shows. */
  const [at, setAt] = useState<number | null>(null);
  const [pressed, setPressed] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => { setLog((lines) => [...lines, line]); app.findings.notes.push(`Moving in a WAV: ${line}`); };
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (at !== null || shown.current) show(at !== null ? '.move-test .together' : '.move-test');
    shown.current = at !== null;
  }, [at, pressed]);
  const step = at === null ? null : MOVE_STEPS[at];
  const press = () => run(async () => { await runMove(session, step!); setPressed(true); });
  const answer = (moved: Moved) => {
    note(describeMove(step!, moved, from, to));
    setPressed(false); setFrom(''); setTo('');
    setAt(at! + 1 < MOVE_STEPS.length ? at! + 1 : null);
  };
  const time = (label: string, value: string, set: (v: string) => void) => (
    <label>{label}<input type="text" inputMode="numeric" value={value} placeholder="Seconds" onInput={(e) => set(e.currentTarget.value)} /></label>
  );
  return (
    <section class="move-test">
      <h2>Rewind and forward in a WAV</h2>
      {!step && (
        <>
          <p>Tests how far one press of rewind and forward goes in a WAV from the stick.</p>
          <p>Put the time check track on the stick and play it in Songs until it has passed 40 seconds. Then start the test here.</p>
          {app.songs.jump && (
            <p>Keys measured: one tap goes {(app.songs.jump.on / 1000).toFixed(2)} s on and {(app.songs.jump.back / 1000).toFixed(2)} s back.{' '}
              <button type="button" class="small plain" onClick={() => app.songs.forgetJump()}>Measure again next time</button></p>
          )}
          <p class="hint">Type the times you hear: without them the test cannot say how far it went. It writes nothing to the stick.</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!step ? <div class="row"><button type="button" onClick={() => { setLog([]); setAt(0); }}>Start the rewind test</button></div> : (
        <div class="together" role="group" aria-label="Rewind test">
          <p><strong>{at! + 1} of {MOVE_STEPS.length}: {step.name}</strong></p>
          {!pressed ? (
            <>
              {time('The last time it spoke', from, setFrom)}
              <div class="row"><button type="button" disabled={busy} onClick={press}>{busy ? 'Working…' : 'Press it now'}</button></div>
            </>
          ) : (
            <>
              {time('The next time it speaks', to, setTo)}
              <div class="row">{MOVE_ANSWERS.map((moved) => <button type="button" key={moved} onClick={() => answer(moved)}>{moved}</button>)}</div>
            </>
          )}
          <div class="row"><button type="button" class="plain" disabled={busy} onClick={() => { note('Stopped.'); setPressed(false); setAt(null); }}>Stop the rewind test</button></div>
        </div>
      )}
      {log.length > 0 && <ol class="mono search-log" aria-label="Rewind test log">{log.map((line, i) => <li key={i}>{line}</li>)}</ol>}
    </section>
  );
}

export function Addresses({ app, show }: LabProps) {
  const { session } = app.rig;
  const { state } = session;
  useChanges(state.onChange);
  const { busy, error, run } = useJob();
  const [marked, setMarked] = useState(() => new Map(state.rawEntries()));

  const readAll = async () => {
    for (const { address, size } of INIT_AREAS.slice(0, 2)) {
      if (!(await session.read(address, size))) throw new Error('The piano did not answer. Try again.');
    }
  };
  useEffect(() => run(async () => {
    await readAll();
    setMarked(new Map(state.rawEntries()));
  }), []);

  const changes = state.rawEntries().filter(([a, byte]) => marked.get(a) !== byte);
  return (
    <>
      <SpeakerSearch app={app} />
      <LightTest app={app} />
      <UsbSongTest app={app} show={show} />
      <SongMoveTest app={app} show={show} />
      <section>
        <h2>Watch for changes</h2>
        <p>Tap Start fresh, change one thing on the piano, then tap Read again. Only what moved is listed.</p>
        {error && <p role="alert">{error}</p>}
        <div class="row">
          <button type="button" disabled={busy} onClick={() => setMarked(new Map(state.rawEntries()))}>Start fresh</button>
          <button type="button" disabled={busy} onClick={() => run(readAll)}>Read again</button>
          <button type="button" disabled={changes.length === 0} onClick={() => {
            app.findings.notes.push(`Changed bytes: ${changes.map(([a, b]) =>
              `${hexAddress(a)} (${ownerOf(a)}) ${marked.get(a) ?? '?'} to ${b}`).join('; ')}`);
            setMarked(new Map(state.rawEntries()));
          }}>Add to report</button>
        </div>
        {changes.length === 0 ? <p class="hint">Nothing has changed.</p> : (
          <table>
            <thead><tr><th>Address</th><th>Setting</th><th>Before</th><th>Now</th></tr></thead>
            <tbody>
              {changes.map(([a, b]) => (
                <tr key={a}><td class="mono">{hexAddress(a)}</td><td><Breakable name={ownerOf(a)} /></td><td>{marked.get(a) ?? '?'}</td><td>{b}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2>Unverified addresses</h2>
        <p>
          These come from other Roland pianos. Try small values, listen, and write the old value back.
          Results go into the report. Once confirmed, an address is switched on in params.ts.
        </p>
        <table>
          <thead><tr><th>Setting</th><th>Now</th><th>Write and read back</th></tr></thead>
          <tbody>{UNVERIFIED.map((name) => <WriteTest key={name} app={app} name={name} />)}</tbody>
        </table>
      </section>
    </>
  );
}

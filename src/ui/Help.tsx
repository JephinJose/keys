import { usePager } from './Paged';
/**
 * Key combinations are from Roland's FP-30 owner's manual, pages 5 to 7.
 * Anything not confirmed on a real piano belongs in HARDWARE_TESTS.md too.
 */
const COMBINATIONS: [what: string, key: string][] = [
  ['Bluetooth on', 'Lowest A (A0)'],
  ['Bluetooth off', 'Lowest black key (A♯0)'],
  ['Bluetooth for apps like Keys', 'Lowest B (B0)'],
  ['Bluetooth for turning pages. Keys cannot connect', 'Lowest C (C1)'],
  ['Give the keys their own sound back', 'Lowest F (F1)'],
  ['Transpose back to 0', 'Middle C (C4)'],
  ['Speakers off when headphones are in', 'Highest F (F7)'],
  ['Speakers on with headphones too', 'Highest F♯ (F♯7)'],
  ['Never switch off by itself', 'Highest key (C8)'],
];

export function Help() {
  const [ref, pager] = usePager();
  return (
    <main class="help paged" ref={ref}>{pager}
      <h1>Help</h1>

      <section>
        <h2>If something goes wrong</h2>
        <details>
          <summary>The piano makes no sound</summary>
          <ol>
            <li>In Keys, hold the red Panic button, or tap Back to piano.</li>
            <li>On the piano, hold FUNCTION and press the lowest F.</li>
            <li>Switch the piano off and on again.</li>
          </ol>
        </details>
        <details>
          <summary>Keys can't find the piano</summary>
          <ol>
            <li>Close Roland's app completely, on every device nearby.</li>
            <li>Turn Bluetooth on and choose apps, using the list below.</li>
            <li>If you ever paired the FP-30 in the iOS Bluetooth settings, remove it there. Connect from Keys instead.</li>
            <li>Switch Bluetooth off and on, on your iPhone or iPad.</li>
            <li>Still nothing? Use a USB cable.</li>
          </ol>
        </details>
        <details>
          <summary>A preset shows "Partly applied" or "Not applied"</summary>
          <p>The piano didn't confirm every setting. Tap Send again. If it keeps happening, open Lab, Timing, and test the send gaps.</p>
        </details>
        <details>
          <summary>A note keeps sounding</summary>
          <p>Hold Panic for half a second. It silences the hidden sounds and gives the keys back to the piano. If something still rings, switch the piano off and on.</p>
        </details>
        <details>
          <summary>The page-turner pedal does nothing</summary>
          <p>It steps through the presets on Home and on the Presets page, not while you edit. It has to send the arrow keys, Page Up, Page Down or Space. In MIDIWeb, turn off Musical Typing.</p>
        </details>
        <details>
          <summary>Some sounds are grey</summary>
          <p>Sounds with the USB sign are inside the FP-30, but only an app can play them. Connect the piano with a USB cable. If you use Bluetooth and accept late notes, switch them on under Utilities, Settings.</p>
        </details>
        <details>
          <summary>Where are the lid, string resonance and key noise?</summary>
          <p>The FP-30 has no such settings. Roland added them in the FP-30X. What you can change is brilliance, ambience, tuning and key touch, and for sounds with the USB sign also brightness, equalizer, attack, release, reverb and temperament.</p>
        </details>
        <details>
          <summary>Hidden sounds feel late</summary>
          <p>Every note travels to this device and back. Use a USB cable.</p>
        </details>
      </section>

      <section>
        <h2>Before a gig</h2>
        <ul>
          <li><strong>Stop the piano switching itself off.</strong> It does that after 30 minutes without playing. Hold FUNCTION and press the highest key.</li>
          <li>Set Auto-Lock to Never in the iOS display settings.</li>
          <li>Turn on Do Not Disturb, and charge or plug in this device.</li>
          <li>Open Keys once while you are online, then check that it opens in flight mode.</li>
          <li>Sync your presets with the cloud from the Presets page.</li>
          <li>Tap through all the presets you will use.</li>
          <li>Leave Keys on Home. It keeps this device awake; after 30 seconds without playing the screen goes black, and a key, the pedal or a touch brings it back.</li>
        </ul>
      </section>

      <section>
        <h2>Keys on the piano</h2>
        <p>Hold FUNCTION, then press:</p>
        <table>
          <tbody>
            {COMBINATIONS.map(([what, key]) => <tr key={key}><td>{what}</td><td><strong>{key}</strong></td></tr>)}
          </tbody>
        </table>
        <h3>Keep Bluetooth on after switching off</h3>
        <p>Hold FUNCTION and press the record button ●. Both lights blink. Press ● again to save. This also saves key touch, brilliance, ambience and tuning.</p>
        <h3>Lock the piano's buttons</h3>
        <p>Switch the piano on while holding PIANO, and keep holding for six seconds. Switching it off unlocks it.</p>
        <p class="hint">From Roland's FP-30 owner's manual.</p>
      </section>
    </main>
  );
}

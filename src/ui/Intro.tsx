import { useState } from 'preact/hooks';

/** Two things to do first. The third screen is the connect screen itself. */
export function Intro({ done }: { done: () => void }) {
  const [step, setStep] = useState(1);
  return (
    <main class="intro">
      <p class="hint">Step {step} of 3</p>
      {step === 1 ? (
        <>
          <h1>Get the piano ready</h1>
          <p>Switch on your FP-30. Then choose one:</p>
          <section>
            <h2>With a cable</h2>
            <p>Plug it into USB COMPUTER on the piano. This is the steadiest choice for a gig.</p>
          </section>
          <section>
            <h2>With Bluetooth</h2>
            <ol>
              <li>Hold FUNCTION and press the lowest key, A. Bluetooth is now on.</li>
              <li>Hold FUNCTION and press the lowest B, the second white key. The piano can now talk to apps.</li>
            </ol>
          </section>
        </>
      ) : (
        <>
          <h1>Close Roland's app</h1>
          <p>Only one app can control the piano. If Piano Partner 2 is on this device or another one nearby, close it completely.</p>
          <p>Don't pair the piano in the iOS Bluetooth settings. Keys connects to it for you.</p>
        </>
      )}
      <button type="button" onClick={() => (step === 1 ? setStep(2) : done())}>Next</button>
      <button type="button" class="plain" onClick={step === 1 ? done : () => setStep(1)}>{step === 1 ? 'Skip' : 'Back'}</button>
    </main>
  );
}

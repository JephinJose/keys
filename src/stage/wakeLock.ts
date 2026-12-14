import { Listeners } from '../util/listeners';

interface DimControl {
  setScreenDimEnabled?: (enabled: boolean) => unknown;
}

/** Keeps the screen on while Stage view is open. */
export class ScreenAwake {
  private readonly changes = new Listeners<void>();
  readonly onChange = this.changes.add;
  /** False when the user has to set Auto-Lock instead. Null until known. */
  working: boolean | null = null;
  private wanted = false;
  private sentinel: WakeLockSentinel | null = null;

  constructor(private readonly nav: Navigator = navigator, private readonly doc: Document = document) {
    // The browser drops the lock whenever the page is hidden.
    doc.addEventListener('visibilitychange', () => void this.refresh());
  }

  start(): void {
    this.wanted = true;
    void this.refresh();
  }

  stop(): void {
    this.wanted = false;
    this.dimControl()?.setScreenDimEnabled?.(true);
    void this.sentinel?.release().catch(() => {});
    this.sentinel = null;
  }

  private async refresh(): Promise<void> {
    if (!this.wanted || this.doc.visibilityState !== 'visible') return;
    if (this.sentinel && !this.sentinel.released) return;
    let working = false;
    try {
      if (this.nav.wakeLock) {
        const sentinel = await this.nav.wakeLock.request('screen');
        if (!this.wanted) return void sentinel.release();
        this.sentinel = sentinel;
        working = true;
      }
    } catch {
      // Refused, for example in low power mode.
    }
    try {
      const dim = this.dimControl();
      if (!working && dim?.setScreenDimEnabled) {
        dim.setScreenDimEnabled(false); // Bluefy
        working = true;
      }
    } catch {
      // Same result: the user needs the tip.
    }
    this.working = working;
    this.changes.emit();
  }

  private dimControl(): DimControl | undefined {
    return 'bluetooth' in this.nav ? (this.nav.bluetooth as DimControl) : undefined;
  }
}

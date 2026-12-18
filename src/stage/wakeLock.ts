interface DimControl {
  setScreenDimEnabled?: (enabled: boolean) => unknown;
}

/** Keeps the screen on while Keys is open. */
export class ScreenAwake {
  /** False when the user has to set Auto-Lock instead. Null until known. */
  working: boolean | null = null;
  private wanted = false;
  private sentinel: WakeLockSentinel | null = null;
  /** A request is under way: a second one would leave a lock that stop() cannot release. */
  private asking = false;
  /** The page was hidden or shown again while asking, so the answer may be stale. */
  private askAgain = false;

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
    try {
      this.dimControl()?.setScreenDimEnabled?.(true);
    } catch {
      // Nothing more to do.
    }
    release(this.sentinel);
    this.sentinel = null;
  }

  private async refresh(): Promise<void> {
    if (this.asking) {
      this.askAgain = true;
      return;
    }
    if (!this.wanted || this.doc.visibilityState !== 'visible') return;
    if (this.sentinel && !this.sentinel.released) return;
    let working = false;
    try {
      if (this.nav.wakeLock) {
        this.asking = true;
        const sentinel = await this.nav.wakeLock.request('screen');
        if (!this.wanted) return release(sentinel);
        this.sentinel = sentinel;
        working = true;
      }
    } catch {
      // Refused, for example in low power mode.
    } finally {
      this.asking = false;
      if (this.askAgain) {
        this.askAgain = false;
        void this.refresh();
      }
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
  }

  private dimControl(): DimControl | undefined {
    return 'bluetooth' in this.nav ? (this.nav.bluetooth as DimControl) : undefined;
  }
}

function release(sentinel: WakeLockSentinel | null): void {
  sentinel?.release().catch(() => {});
}

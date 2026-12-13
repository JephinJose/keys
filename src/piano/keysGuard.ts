import { localControl } from '../protocol/channel';
import { Listeners } from '../util/listeners';
import type { PianoSession } from './session';

const RELEASE_TRIES = 3;

/**
 * The only code that may turn Local Control off.
 *
 * While the guard is active the piano makes no sound of its own, so it lets go as
 * soon as the session is anything but Ready, and the app releases it whenever the
 * page is hidden or closed. After a lost link, the session turns Local Control back
 * on as its first message.
 */
export class KeysGuard {
  private readonly changes = new Listeners<boolean>();
  readonly onChange = this.changes.add;
  private onRelease: (() => void) | null = null;

  constructor(private readonly session: PianoSession) {
    session.onChange((s) => {
      if (s.status !== 'ready') this.release();
    });
  }

  get active(): boolean {
    return this.onRelease !== null;
  }

  /** Returns false if the piano is not ready. `onRelease` runs once, however control ends. */
  take(onRelease: () => void): boolean {
    if (this.session.snapshot.status !== 'ready') return false;
    this.release();
    this.onRelease = onRelease;
    void this.session.queue.send(localControl(false));
    this.changes.emit(true);
    return true;
  }

  release(): void {
    const { onRelease } = this;
    if (!onRelease) return;
    this.onRelease = null;
    void this.giveBack(RELEASE_TRIES);
    try {
      onRelease();
    } catch (error) {
      console.error('Clean-up failed', error);
    }
    this.changes.emit(false);
  }

  private async giveBack(tries: number): Promise<void> {
    const sent = await this.session.queue.send(localControl(true));
    // If the link is down, the next connect takes care of it.
    if (!sent && !this.active && tries > 1 && this.session.transport.state === 'connected') await this.giveBack(tries - 1);
  }
}

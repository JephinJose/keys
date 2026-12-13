import { Listeners } from './util/listeners';

/** Offline cache and updates. A new version only starts when the user taps Update. */
class Updates {
  private readonly changes = new Listeners<boolean>();
  readonly onChange = this.changes.add;
  private waiting: ServiceWorker | null = null;

  get available(): boolean {
    return this.waiting !== null;
  }

  async start(): Promise<void> {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      const check = () => {
        // Without a controller this is the first install, not an update.
        if (!registration.waiting || !navigator.serviceWorker.controller) return;
        this.waiting = registration.waiting;
        this.changes.emit(true);
      };
      check();
      registration.addEventListener('updatefound', () =>
        registration.installing?.addEventListener('statechange', check),
      );
    } catch (error) {
      console.warn('Offline mode unavailable', error);
    }
  }

  apply(): void {
    if (!this.waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    this.waiting.postMessage('apply-update');
  }
}

export const updates = new Updates();

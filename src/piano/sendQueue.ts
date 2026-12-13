import type { Bytes } from '../protocol/bytes';

export interface SendQueueOptions {
  /** Pause after each SysEx before the next one. */
  gapMs: number;
  onSent?: (bytes: Bytes) => void;
  onError?: (error: unknown) => void;
}

interface Item {
  bytes: Bytes;
  done: (sent: boolean) => void;
}

/**
 * The only way out to the piano.
 *
 * SysEx is sent one message at a time with a pause between messages. Everything
 * else (notes, pedals, Local Control) skips that pause and overtakes waiting SysEx,
 * but never cuts into one that is already on the wire. Each kind keeps its order.
 */
export class SendQueue {
  gapMs: number;
  private urgent: Item[] = [];
  private paced: Item[] = [];
  /** Identifies the write in progress; null when the wire is free. */
  private inFlight: Item | null = null;
  private nextPacedAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pumping = false;

  constructor(
    private readonly write: (bytes: Bytes) => void | Promise<void>,
    private readonly options: SendQueueOptions,
  ) {
    this.gapMs = options.gapMs;
  }

  /** Resolves true once the link took the message, false if it failed or was cleared. Never rejects. */
  send(bytes: Bytes): Promise<boolean> {
    return new Promise((done) => {
      (bytes[0] === 0xf0 ? this.paced : this.urgent).push({ bytes, done });
      this.pump();
    });
  }

  /** Drop everything that is waiting and stop tracking the write in progress. For use when the link is gone. */
  clear(): void {
    const dropped = [...(this.inFlight ? [this.inFlight] : []), ...this.urgent, ...this.paced];
    this.urgent = [];
    this.paced = [];
    this.inFlight = null;
    this.nextPacedAt = 0;
    this.stopTimer();
    for (const item of dropped) item.done(false);
  }

  private pump(): void {
    if (this.pumping) return; // a synchronous write re-entered us; the loop below continues
    this.pumping = true;
    try {
      while (!this.inFlight) {
        const item = this.next();
        if (!item) return;
        this.start(item);
      }
    } finally {
      this.pumping = false;
    }
  }

  private next(): Item | undefined {
    const urgent = this.urgent.shift();
    if (urgent || this.paced.length === 0) return urgent;
    const wait = this.nextPacedAt - performance.now();
    if (wait <= 0) {
      this.stopTimer();
      return this.paced.shift();
    }
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.pump();
    }, Math.ceil(wait));
    return undefined;
  }

  private start(item: Item): void {
    this.inFlight = item;
    let result: void | Promise<void>;
    try {
      result = this.write(item.bytes);
    } catch (error) {
      return this.finish(item, error);
    }
    if (!result) return this.finish(item);
    result.then(
      () => this.finish(item),
      (error) => this.finish(item, error ?? new Error('Send failed')),
    );
  }

  private finish(item: Item, error?: unknown): void {
    if (this.inFlight !== item) return; // cleared meanwhile
    this.inFlight = null;
    if (item.bytes[0] === 0xf0) this.nextPacedAt = performance.now() + this.gapMs;
    try {
      if (error === undefined) this.options.onSent?.(item.bytes);
      else this.options.onError?.(error);
    } catch (callbackError) {
      console.error('Send queue callback failed', callbackError);
    }
    item.done(error === undefined);
    this.pump();
  }

  private stopTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

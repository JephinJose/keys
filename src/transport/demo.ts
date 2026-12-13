import type { Bytes } from '../protocol/bytes';
import { FakeFP30 } from '../sim/fakeFp30';
import { BaseTransport } from './base';
import { TransportError } from './types';

/** "Demo piano": the whole app against a simulated FP-30. */
export class DemoTransport extends BaseTransport {
  readonly kind = 'demo';
  readonly name = 'Demo piano';
  /** False simulates a piano that is switched off or out of range. */
  available = true;

  constructor(readonly piano: FakeFP30 = new FakeFP30()) {
    super();
    piano.onSend = (bytes) => {
      if (this.state === 'connected') this.receive(bytes);
    };
  }

  async connect(): Promise<void> {
    this.setState('connecting');
    await Promise.resolve();
    if (!this.available) {
      this.setState('disconnected');
      throw new TransportError('not-found', 'The demo piano is switched off.');
    }
    this.setState('connected');
  }

  async disconnect(): Promise<void> {
    this.setState('disconnected');
  }

  send(bytes: Bytes): void {
    if (this.state !== 'connected') throw new TransportError('link-failed', 'Not connected.');
    this.piano.receive(bytes);
  }

  /** Simulate a lost link: cable pulled or Bluetooth out of range. */
  drop(): void {
    this.setState('disconnected');
  }
}

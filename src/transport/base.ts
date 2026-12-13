import type { Bytes } from '../protocol/bytes';
import { Listeners } from '../util/listeners';
import type { ConnectOptions, Transport, TransportKind, TransportState } from './types';

/** State and listener plumbing shared by all transports. */
export abstract class BaseTransport implements Transport {
  abstract readonly kind: TransportKind;
  abstract readonly name: string | null;
  abstract connect(options: ConnectOptions): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract send(bytes: Bytes): void | Promise<void>;

  private readonly messages = new Listeners<Bytes>();
  private readonly states = new Listeners<TransportState>();
  private current: TransportState = 'disconnected';

  readonly onMessage = this.messages.add;
  readonly onStateChange = this.states.add;

  get state(): TransportState {
    return this.current;
  }

  protected setState(state: TransportState): void {
    if (state === this.current) return;
    this.current = state;
    this.states.emit(state);
  }

  protected readonly receive = (bytes: Bytes): void => this.messages.emit(bytes);
}

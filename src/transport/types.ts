import type { Bytes } from '../protocol/bytes';

export type TransportKind = 'web-midi' | 'web-bluetooth' | 'demo';
export type TransportState = 'disconnected' | 'connecting' | 'connected';

export interface ConnectOptions {
  /** True only inside a tap handler, when the browser may show a chooser or permission prompt. */
  interactive: boolean;
}

/**
 * One link to the piano. `send` takes one complete MIDI message and resolves when
 * the link has taken it. Only the send queue may call it.
 */
export interface Transport {
  readonly kind: TransportKind;
  readonly state: TransportState;
  /** Port or device name, once known. */
  readonly name: string | null;
  /** Rejects with TransportError. Safe to call again after a failure or a drop. */
  connect(options: ConnectOptions): Promise<void>;
  disconnect(): Promise<void>;
  send(bytes: Bytes): void | Promise<void>;
  /** Complete MIDI messages. Returns an unsubscribe function. */
  onMessage(fn: (bytes: Bytes) => void): () => void;
  onStateChange(fn: (state: TransportState) => void): () => void;
  /** Pause between the packets of one SysEx. Only on links where we do the packeting. */
  packetGapMs?: number;
}

export type TransportErrorCode =
  | 'unsupported'
  | 'permission-denied'
  | 'sysex-unavailable'
  | 'not-found'
  | 'cancelled'
  | 'link-failed';

export class TransportError extends Error {
  constructor(readonly code: TransportErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'TransportError';
  }
}

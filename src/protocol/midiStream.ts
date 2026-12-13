import type { Bytes } from './bytes';

const MAX_SYSEX = 4096;

const dataLength = (status: number): number => {
  if (status < 0xf0) return (status & 0xe0) === 0xc0 ? 1 : 2; // Cn and Dn carry one byte
  return status === 0xf2 ? 2 : status === 0xf1 || status === 0xf3 ? 1 : 0;
};

/**
 * Turns a raw MIDI byte stream into complete messages. Handles running status,
 * real-time bytes inside other messages, and SysEx split over any number of chunks.
 */
export class MidiStreamParser {
  private sysex: number[] | null = null;
  private status = 0;
  private data: number[] = [];

  constructor(private readonly emit: (msg: Bytes) => void) {}

  get inSysex(): boolean {
    return this.sysex !== null;
  }

  push(bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length; i++) this.byte(bytes[i]);
  }

  /** Forget running status and any half-received short message. SysEx is kept. */
  endShortMessage(): void {
    this.status = 0;
    this.data = [];
  }

  reset(): void {
    this.sysex = null;
    this.endShortMessage();
  }

  private byte(b: number): void {
    if (b >= 0xf8) return this.emit(Uint8Array.of(b));
    if (b === 0xf7) {
      const sysex = this.sysex;
      this.reset();
      if (sysex) this.emit(Uint8Array.from([...sysex, b]));
      return;
    }
    if (b & 0x80) {
      // Any other status byte abandons an unfinished SysEx.
      this.reset();
      if (b === 0xf0) {
        this.sysex = [b];
      } else {
        this.status = b;
        this.finishIfComplete();
      }
      return;
    }
    if (this.sysex) {
      if (this.sysex.length >= MAX_SYSEX) this.reset();
      else this.sysex.push(b);
      return;
    }
    if (!this.status) return; // stray data
    this.data.push(b);
    this.finishIfComplete();
  }

  private finishIfComplete(): void {
    if (this.data.length < dataLength(this.status)) return;
    const msg = Uint8Array.of(this.status, ...this.data);
    this.data = [];
    if (this.status >= 0xf0) this.status = 0; // system common has no running status
    this.emit(msg);
  }
}

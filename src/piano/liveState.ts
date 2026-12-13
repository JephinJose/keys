import type { Bytes } from '../protocol/bytes';
import { PARAM_NAMES, decodeParam, paramDef, type ParamName, type ParamValue } from '../protocol/params';
import { addressAdd } from '../protocol/sysex';
import { Listeners } from '../util/listeners';

export type PianoValues = { readonly [N in ParamName]?: ParamValue<N> };

/**
 * What the piano has told us about itself. Only DT1 data received from the piano
 * may be applied here, never a value we merely sent.
 */
export class LiveState {
  private raw = new Map<number, number>();
  private current: PianoValues = {};
  private readonly changes = new Listeners<PianoValues>();
  readonly onChange = this.changes.add;

  get values(): PianoValues {
    return this.current;
  }

  /** Last reported byte at an address, including addresses we cannot decode. */
  rawByte(address: number): number | undefined {
    return this.raw.get(address);
  }

  /** Every byte heard so far, in address order. */
  rawEntries(): [address: number, byte: number][] {
    return [...this.raw].sort((a, b) => a[0] - b[0]);
  }

  apply(address: number, data: Bytes): void {
    const touched = new Set<number>();
    for (let i = 0; i < data.length; i++) {
      const a = addressAdd(address, i);
      this.raw.set(a, data[i]);
      touched.add(a);
    }
    const next: Record<string, unknown> = { ...this.current };
    for (const name of PARAM_NAMES) {
      const def = paramDef(name);
      if (def.access === 'w') continue;
      const addresses = Array.from({ length: def.length }, (_, i) => addressAdd(def.address, i));
      if (!addresses.some((a) => touched.has(a))) continue;
      const bytes = addresses.map((a) => this.raw.get(a));
      if (bytes.some((b) => b === undefined)) continue;
      next[name] = decodeParam(name, bytes as number[]);
    }
    this.current = next as PianoValues;
    this.changes.emit(this.current);
  }

  clear(): void {
    this.raw.clear();
    this.current = {};
    this.changes.emit(this.current);
  }
}

/** A listener set where one failing listener can never affect the others. */
export class Listeners<T> {
  private readonly set = new Set<(value: T) => void>();

  add = (fn: (value: T) => void): (() => void) => {
    this.set.add(fn);
    return () => void this.set.delete(fn);
  };

  emit(value: T): void {
    for (const fn of [...this.set]) {
      try {
        fn(value);
      } catch (error) {
        console.error('Listener failed', error);
      }
    }
  }
}

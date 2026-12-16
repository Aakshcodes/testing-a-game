type Listener<T> = (payload: T) => void;

export interface GameEvents {
  'game:phase': { phase: 'loading' | 'menu' | 'playing' | 'paused' };
  'camera:cycle': void;
  'vehicle:recover': void;
  'vehicle:headlights': void;
  'vehicle:collision': { speedImpact: number };
  'pause:toggle': void;
  'minimap:toggle': void;
  'settings:changed': void;
  'toast': { message: string };
}

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Listener<never>>>();

  on<K extends keyof GameEvents>(event: K, fn: Listener<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<never>);
    return () => {
      set?.delete(fn as Listener<never>);
    };
  }

  emit<K extends keyof GameEvents>(event: K, ...args: GameEvents[K] extends void ? [] : [GameEvents[K]]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    const payload = args[0] as GameEvents[K];
    for (const fn of set) {
      (fn as Listener<GameEvents[K]>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

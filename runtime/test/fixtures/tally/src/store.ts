export interface Event {
  name: string;
  at: number;
}

/** Keeps every event in memory, by name. Nothing is written to disk. */
export class Store {
  #events = new Map<string, Event[]>();

  add(event: Event): void {
    const list = this.#events.get(event.name) ?? [];
    list.push(event);
    this.#events.set(event.name, list);
  }

  count(name: string, since = 0): number {
    return (this.#events.get(name) ?? []).filter((event) => event.at >= since).length;
  }
}

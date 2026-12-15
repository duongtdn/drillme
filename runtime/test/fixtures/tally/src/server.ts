import { Store } from './store.js';

const store = new Store();

// POST /events {name}: records one event. GET /count?name=x: how many.
export function handle(method: string, path: string, body: { name?: string }): number {
  if (method === 'POST' && path === '/events') {
    if (!body.name) throw new Error('An event needs a name.');
    store.add({ name: body.name, at: Date.now() });
    return 1;
  }
  return store.count(body.name ?? '');
}

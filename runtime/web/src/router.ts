import { useEffect, useState } from 'preact/hooks';

export type Route =
  | { page: 'home' }
  | { page: 'lesson'; id: string }
  | { page: 'dialogue'; outcome: string; from: string };

function parse(path: string, search = ''): Route {
  const match = /^\/lesson\/([^/]+)\/?$/.exec(path);
  if (match?.[1] !== undefined) return { page: 'lesson', id: decodeURIComponent(match[1]) };
  const talk = /^\/dialogue\/([^/]+)\/?$/.exec(path);
  if (talk?.[1] !== undefined) {
    return {
      page: 'dialogue',
      outcome: decodeURIComponent(talk[1]),
      from: new URLSearchParams(search).get('from') ?? '',
    };
  }
  return { page: 'home' };
}

const listeners = new Set<() => void>();

export function navigate(path: string): void {
  if (path === location.pathname + location.search) return;
  history.pushState(null, '', path);
  window.scrollTo(0, 0);
  for (const listener of listeners) listener();
}

export const lessonPath = (id: string) => `/lesson/${encodeURIComponent(id)}`;

export const dialoguePath = (outcome: string, from: string) =>
  `/dialogue/${encodeURIComponent(outcome)}?from=${encodeURIComponent(from)}`;

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.pathname, location.search));
  useEffect(() => {
    const update = () => setRoute(parse(location.pathname, location.search));
    listeners.add(update);
    addEventListener('popstate', update);
    return () => {
      listeners.delete(update);
      removeEventListener('popstate', update);
    };
  }, []);
  return route;
}

/** A link the router follows without reloading the page. */
export function onLink(path: string) {
  return (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(path);
  };
}

import { useEffect, useState } from 'preact/hooks';

export type Route = { page: 'home' } | { page: 'lesson'; id: string };

function parse(path: string): Route {
  const match = /^\/lesson\/([^/]+)\/?$/.exec(path);
  if (match?.[1] !== undefined) return { page: 'lesson', id: decodeURIComponent(match[1]) };
  return { page: 'home' };
}

const listeners = new Set<() => void>();

export function navigate(path: string): void {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  window.scrollTo(0, 0);
  for (const listener of listeners) listener();
}

export const lessonPath = (id: string) => `/lesson/${encodeURIComponent(id)}`;

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.pathname));
  useEffect(() => {
    const update = () => setRoute(parse(location.pathname));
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

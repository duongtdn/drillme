import { useEffect, useRef, useState } from 'preact/hooks';
import type { QnaView, WidgetBlock } from '../../../src/shared/types';
import { AskedCount, AskPanel, nearbyQna, useAsked } from './Ask';
import { html } from './blocks';
import { useExpand } from './Expand';

/** The theme a widget gets, as the page's own CSS variables. */
const THEME_VARS = [
  '--ground',
  '--surface',
  '--surface-2',
  '--border',
  '--text',
  '--muted',
  '--mint',
  '--on-mint',
  '--mint-text',
  '--mint-soft',
  '--mint-line',
  '--ok',
  '--code',
  '--warn',
  '--warn-soft',
  '--radius',
  '--font',
  '--mono',
];

function theme() {
  const style = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const name of THEME_VARS) vars[name] = style.getPropertyValue(name).trim();
  return { vars, dark: document.documentElement.dataset.theme === 'dark' };
}

interface WidgetMessage {
  drillme?: number;
  type?: string;
  height?: number;
  text?: string;
  state?: string | null;
}

/**
 * A custom widget: its page in a frame with no origin of its own and no
 * network, so it cannot reach this page, its token or the agent. It gets
 * the lesson's data and the theme; it may ask to open Ask below it.
 */
export function Widget({
  lesson,
  block,
  qna,
}: {
  lesson: string;
  block: WidgetBlock;
  qna: QnaView[];
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(320);
  const [ready, setReady] = useState(false);
  const [asking, setAsking] = useState<{ key: number; initial: string } | undefined>(undefined);
  const asked = useAsked(lesson, block.id);

  useEffect(() => {
    const target = () => frame.current?.contentWindow ?? null;
    const post = (message: object) => target()?.postMessage({ drillme: 1, ...message }, '*');
    const onMessage = (event: MessageEvent<WidgetMessage>) => {
      const message = event.data;
      if (event.source !== target() || message?.drillme !== 1) return;
      if (message.type === 'hello') post({ type: 'init', data: block.data, theme: theme() });
      else if (message.type === 'ready') setReady(true);
      else if (message.type === 'resize' && typeof message.height === 'number') {
        setHeight(Math.min(Math.max(Math.round(message.height), 80), 2000));
      } else if (message.type === 'ask') {
        const said = String(message.text ?? '').slice(0, 1000);
        const state = message.state ? `\n(The widget shows: ${message.state})` : '';
        setAsking((last) => ({ key: (last?.key ?? 0) + 1, initial: `${said}${state}` }));
      } else if (message.type === 'error') {
        console.warn(`Widget ${block.widget}:`, message);
      }
    };
    window.addEventListener('message', onMessage);
    const themed = new MutationObserver(() => post({ type: 'theme', theme: theme() }));
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      window.removeEventListener('message', onMessage);
      themed.disconnect();
    };
  }, [block.data, block.widget]);

  const expand = useExpand('widget');

  return (
    <section
      ref={expand.ref}
      tabIndex={-1}
      class={`card check widget${expand.cls}`}
      id={block.id}
      aria-label={block.title || 'Widget'}
    >
      {expand.button}
      <div class="check-kicker">Try it</div>
      {block.titleHtml !== '' && <h2 class="check-title" {...html(block.titleHtml)} />}
      {block.problem !== undefined && <div class="problem">{block.problem}</div>}
      {block.src !== '' && (
        <iframe
          ref={frame}
          class={ready ? 'widget-frame' : 'widget-frame loading'}
          src={block.src}
          title={block.title || block.widget}
          sandbox="allow-scripts"
          referrerpolicy="no-referrer"
          style={{ height: `${height}px` }}
        />
      )}
      {block.captionHtml !== '' && (
        <div class="prose widget-caption" {...html(block.captionHtml)} />
      )}
      <div class="check-actions">
        <button
          type="button"
          class="btn"
          aria-expanded={asking !== undefined}
          onClick={() => setAsking(asking === undefined ? { key: 0, initial: '' } : undefined)}
        >
          Ask about this
          <AskedCount count={asked} />
        </button>
      </div>
      {asking !== undefined && (
        <AskPanel
          key={asking.key}
          lesson={lesson}
          block={block}
          nearby={nearbyQna(qna, block)}
          focus
          label="Ask about the widget"
          initial={asking.initial}
        />
      )}
    </section>
  );
}

import { useState } from 'preact/hooks';
import { api } from '../api';

/**
 * Feedback on a lesson, a track or the course: what did not work for the
 * reader. It goes to the course's inbox; `/drillme:update` reworks the
 * lesson, or the plan, through the course's review.
 */
export function Feedback({ target, what }: { target: string; what: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [written, setWritten] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  if (!open) {
    return (
      <button type="button" class="btn feedback-open" onClick={() => setOpen(true)}>
        Feedback on {what}
      </button>
    );
  }
  if (written !== undefined) {
    return (
      <section class="feedback" aria-label={`Feedback on ${what}`}>
        <b>Thanks: written to {written}.</b>
        <p class="muted">
          To rework it, run this in Claude Code, in this project's folder: it goes through the
          course's review, and the page follows the files.
        </p>
        <div class="command">
          <code>/drillme:update</code>
          <button
            type="button"
            class="btn"
            onClick={async () => {
              await navigator.clipboard.writeText('/drillme:update');
              setCopied(true);
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </section>
    );
  }
  const send = async () => {
    setSending(true);
    setError(undefined);
    try {
      setWritten((await api.feedback(target, text)).written);
    } catch {
      setError('It could not be written. Try again.');
    } finally {
      setSending(false);
    }
  };
  return (
    <section class="feedback" aria-label={`Feedback on ${what}`}>
      <b>Feedback on {what}</b>
      <p class="muted">
        What did not work for you, and what would? For example: too dense, the big picture is
        missing, an example would help, it goes too fast.
      </p>
      <textarea
        rows={4}
        value={text}
        aria-label={`Feedback on ${what}`}
        onInput={(event) => setText((event.target as HTMLTextAreaElement).value)}
      />
      {error !== undefined && (
        <div class="notice" role="alert">
          {error}
        </div>
      )}
      <div class="feedback-actions">
        <button
          type="button"
          class="btn btn-primary"
          disabled={sending || text.trim() === ''}
          onClick={send}
        >
          Send
        </button>
        <button type="button" class="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </section>
  );
}

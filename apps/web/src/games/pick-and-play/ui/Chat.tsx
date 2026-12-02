import { useRerender } from "../../../shared/hooks";
import { useEffect, useRef, useState } from "preact/hooks";
import type { OnlineGame } from "../game/online";
import type { GameController } from "../game/controller";

export function Chat({ ctrl }: { ctrl: GameController }) {
  const g = ctrl as OnlineGame;
  const [bump] = useRerender();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => ctrl.subscribe(bump), [ctrl, bump]);
  useEffect(() => {
    if (open) { g.markRead?.(); list.current?.scrollTo({ top: 1e6 }); }
  });
  const send = (e: Event) => { e.preventDefault(); g.sendChat?.(text); setText(""); };
  return (
    <div class={`chat ${open ? "open" : ""}`}>
      <button class="chat-toggle btn small" onClick={() => setOpen(!open)} aria-expanded={open}>
        Chat{!open && g.unread > 0 ? <span class="badge ok">{g.unread}</span> : null}
      </button>
      {open && (
        <div class="chat-body">
          <ul ref={list} aria-live="polite" aria-label="Chat messages">
            {g.chat?.map((m, i) => <li key={i}><b>{m.from}</b> {m.text}</li>)}
            {!g.chat?.length && <li class="muted">No messages yet.</li>}
          </ul>
          <form onSubmit={send}>
            <input value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} maxLength={300} placeholder="Say something…" aria-label="Chat message" />
            <button class="btn small primary" type="submit" disabled={!text.trim()}>Send</button>
          </form>
        </div>
      )}
    </div>
  );
}

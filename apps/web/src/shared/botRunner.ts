// Runs a game's bot in a Web Worker so long searches (hard / inhuman) never freeze the page.
// Used by solo games for the strong levels and by online games when the server delegates a bot
// seat to this browser ("botTurn" message). Each game supplies its own worker entry that calls
// serveBot(chooseBotAction) — see botWorker.ts.

export interface BotJob<V, L> { id: number; view: V; level: L; budgetMs: number }
export type BotReply<A> = { id: number; action: A } | { id: number; error: string };

export class BotRunner<V, A, L extends string> {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (a: A) => void; reject: (e: Error) => void }>();

  /** `make` creates the game's worker, e.g. () => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" }). */
  constructor(private make: () => Worker) {}

  private get w(): Worker {
    if (!this.worker) {
      const w = this.make();
      w.onmessage = (e: MessageEvent<BotReply<A>>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if ("action" in e.data) p.resolve(e.data.action);
        else p.reject(new Error(e.data.error));
      };
      w.onerror = (e) => {
        // A crashed worker fails every job in flight; the next choose() starts a fresh one.
        e.preventDefault();
        for (const p of this.pending.values()) p.reject(new Error(e.message || "bot worker failed"));
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
      this.worker = w;
    }
    return this.worker;
  }

  /** Chooses an action for `view` off the main thread. Rejects on error or after budgetMs + 5 s. */
  choose(view: V, level: L, budgetMs: number): Promise<A> {
    const id = ++this.seq;
    return new Promise<A>((resolve, reject) => {
      const t = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error("bot timed out"));
      }, budgetMs + 5000);
      this.pending.set(id, {
        resolve: (a) => { clearTimeout(t); resolve(a); },
        reject: (e) => { clearTimeout(t); reject(e); },
      });
      this.w.postMessage({ id, view, level, budgetMs } satisfies BotJob<V, L>);
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.pending.values()) p.reject(new Error("disposed"));
    this.pending.clear();
  }
}

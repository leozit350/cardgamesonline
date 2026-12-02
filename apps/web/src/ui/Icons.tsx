export function Icon({ k }: { k: "cap" | "tok" | "ss" | "sum" | "dot" }) {
  switch (k) {
    case "cap": return <svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><rect x="5" y="2" width="8" height="11" rx="2" fill="currentColor" opacity=".45" /><rect x="2.5" y="4" width="8" height="11" rx="2" fill="currentColor" /></svg>;
    case "tok": return <svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="currentColor" /><circle cx="8" cy="8" r="3" fill="none" stroke="var(--chip-bg)" stroke-width="1.5" /></svg>;
    case "ss": return <svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><path d="M9 1L3 9h4l-1 6 7-9H9z" fill="currentColor" /></svg>;
    case "sum": return <svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><path d="M3 3h10v2H7l4 3-4 3h6v2H3v-1.5L8 8 3 4.5z" fill="currentColor" /></svg>;
    default: return null;
  }
}

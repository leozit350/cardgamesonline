/** Segmented radio-style control. */
export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; t: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div class="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} class={o.v === value ? "on" : ""} onClick={() => onChange(o.v)}>{o.t}</button>
      ))}
    </div>
  );
}

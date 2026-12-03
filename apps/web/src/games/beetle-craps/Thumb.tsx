import { Glyph } from "./ui/Art";

/** Hub card illustration: three beetle cards fanned over a mossy log. */
export function Thumb() {
  const cards: [number, number, number][] = [[2, 66, -14], [4, 100, 0], [1, 134, 14]];
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="Three beetle cards fanned out on a mossy log" class="thumb-svg">
      <defs>
        <linearGradient id="bct-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f5a3a" /><stop offset="1" stop-color="#16301f" /></linearGradient>
      </defs>
      <rect width="200" height="130" fill="url(#bct-bg)" />
      <path d="M0 108c30-10 60-4 100-8s70-8 100 2v28H0z" fill="#6b4a2b" />
      <path d="M0 108c30-10 60-4 100-8s70-8 100 2" fill="none" stroke="#8c6a43" stroke-width="3" />
      {[[14, 20], [176, 16], [30, 58], [172, 62], [92, 12]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.8" fill="#ffe88a" opacity=".7" />)}
      {cards.map(([k, x, r], i) => (
        <g key={i} transform={`translate(${x} 112) rotate(${r})`}>
          <rect x="-22" y="-76" width="44" height="62" rx="5" fill="#fffdf7" stroke="#23412f" stroke-width="2" />
          <g transform="translate(-17 -68) scale(1.4)"><Glyph k={k} /></g>
        </g>
      ))}
    </svg>
  );
}

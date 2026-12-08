/** Hub card illustration: a night sky with a cat that is both there and not there, over a strip of coloured board spaces. */
const ROWS = ["#e0464e", "#3d7ff0", "#f2c230", "#2f9e65"];

export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A cat and its faint double above a grid of coloured spaces" class="thumb-svg">
      <defs>
        <linearGradient id="qct-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14163d" /><stop offset="1" stop-color="#3b2f73" /></linearGradient>
      </defs>
      <rect width="200" height="130" fill="url(#qct-sky)" />
      {[[18, 16], [52, 30], [170, 14], [184, 42], [120, 10], [90, 36]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.3" fill="#fff" opacity=".8" />)}
      <g transform="translate(58 8) scale(1.7)" opacity=".35"><path d="M5 6 L11 12 Q16 10 21 12 L27 6 L27 18 Q27 28 16 28 Q5 28 5 18 Z" fill="#a9abff" /></g>
      <g transform="translate(76 12) scale(1.7)">
        <path d="M5 6 L11 12 Q16 10 21 12 L27 6 L27 18 Q27 28 16 28 Q5 28 5 18 Z" fill="#0b0c24" />
        <ellipse cx="12" cy="18" rx="2" ry="2.6" fill="#f2c230" /><ellipse cx="20" cy="18" rx="2" ry="2.6" fill="#f2c230" />
      </g>
      <g transform="translate(19 70)">
        {ROWS.map((c, r) => Array.from({ length: 9 }, (_, k) => (
          <rect key={`${r}-${k}`} x={k * 18} y={r * 14} width="16" height="12" rx="3" fill={c} opacity={(r * 9 + k) % 4 === 0 ? 1 : 0.35} />
        )))}
      </g>
    </svg>
  );
}

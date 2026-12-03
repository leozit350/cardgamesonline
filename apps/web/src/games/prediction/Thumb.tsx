/** Hub card illustration: a fan of cards over a night sky with a set-aside face-down bet. */
export function Thumb() {
  const cards: [string, string, string][] = [["#c9d3df", "#6c7c92", "7"], ["#9fe0a6", "#2a9a52", "12"], ["#9cc8ff", "#2a6fd6", "4"], ["#ffb48a", "#e2461f", "9"]];
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A fan of cards and a face-down prediction card under a crescent moon" class="thumb-svg">
      <defs>
        <linearGradient id="prt-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1f5c" /><stop offset="1" stop-color="#5b3a8f" /></linearGradient>
      </defs>
      <rect width="200" height="130" fill="url(#prt-sky)" />
      {[[20, 20], [60, 14], [150, 24], [176, 12], [118, 10], [40, 44], [184, 50]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.8 : 1.1} fill="#fff5cf" opacity=".85" />)}
      <path d="M150 38a22 22 0 1 0 16 36 18 18 0 1 1-16-36z" fill="#f2b134" opacity=".95" />
      {cards.map(([a, b, r], i) => (
        <g key={i} transform={`translate(${62 + i * 24} 100) rotate(${(i - 1.5) * 11})`}>
          <rect x="-17" y="-52" width="34" height="48" rx="4" fill="#fffdf7" stroke={b} stroke-width="2" />
          <rect x="-17" y="-52" width="34" height="9" rx="4" fill={a} />
          <text x="-12" y="-36" font-size="11" font-weight="800" fill={b} font-family="ui-rounded, system-ui, sans-serif">{r}</text>
          <circle cx="2" cy="-22" r="8" fill={b} opacity=".85" />
        </g>
      ))}
      <g transform="translate(28 112) rotate(-8)">
        <rect x="-15" y="-21" width="30" height="42" rx="4" fill="#3d2a7a" stroke="#f2b134" stroke-width="2" />
        <circle cx="0" cy="0" r="7" fill="none" stroke="#f2b134" stroke-width="1.6" /><circle cx="0" cy="0" r="2.5" fill="#f2b134" />
      </g>
    </svg>
  );
}

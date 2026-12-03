/** Hub card illustration: a moonlit pine forest, a wolf on the ridge and a fan of three cards. */
const CARDS: [string, string, string][] = [["#37b26c", "#14623a", "7"], ["#6a86f6", "#2b3aa3", "11"], ["#ff8a3a", "#c4380a", "3"]];

export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A wolf on a ridge above a pine forest with a fan of cards" class="thumb-svg">
      <defs>
        <linearGradient id="wft-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2450" /><stop offset="1" stop-color="#4b5a9c" /></linearGradient>
        {CARDS.map(([a, b], i) => <linearGradient key={i} id={`wft-c${i}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color={a} /><stop offset="1" stop-color={b} /></linearGradient>)}
      </defs>
      <rect width="200" height="130" fill="url(#wft-sky)" />
      <circle cx="152" cy="28" r="16" fill="#f4efd4" /><circle cx="158" cy="24" r="14" fill="#2a3470" opacity=".35" />
      {[[20, 30], [60, 44], [96, 18], [178, 60], [34, 62]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.3" fill="#fff" opacity=".8" />)}
      <path d="M0 92 Q40 70 90 84 T200 74 V130 H0 Z" fill="#162b3a" />
      {[8, 30, 54, 150, 176, 194].map((x, i) => (
        <path key={i} d={`M${x} 98 l-11 20 h6 l-9 16 h28 l-9 -16 h6 z`} fill={i % 2 ? "#0f3b2a" : "#14523a"} transform={`translate(0 ${-24 + (i % 3) * 4})`} />
      ))}
      <path d="M112 80 l6 -12 5 4 7 -9 3 5 8 -2 -2 7 6 3 -6 4 2 7 -8 -3 -4 7 -5 -5 -9 2 -5 -4 -9 4 z" fill="#0b1018" transform="translate(-14 4)" />
      <g transform="translate(40 120)">
        {CARDS.map(([, , r], i) => (
          <g key={i} transform={`translate(${28 + i * 30} 0) rotate(${(i - 1) * 14})`}>
            <rect x="-17" y="-52" width="34" height="48" rx="4" fill={`url(#wft-c${i})`} stroke="#fff" stroke-width="2" />
            <text x="-12" y="-38" font-size="11" font-weight="800" fill="#fff" font-family="system-ui, sans-serif">{r}</text>
            <circle cx="0" cy="-26" r="8" fill="rgba(255,255,255,.55)" />
          </g>
        ))}
      </g>
    </svg>
  );
}

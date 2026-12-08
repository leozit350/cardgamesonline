/** Hub card illustration: a brass pressure gauge with its needle close to 99, and a fan of cream cards. */
export function Thumb() {
  const ticks = [...Array(11)].map((_, i) => (-220 + i * 26) * Math.PI / 180);
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A pressure gauge creeping towards 99" class="thumb-svg">
      <defs>
        <linearGradient id="nnt-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17454e" /><stop offset="1" stop-color="#0c2a30" /></linearGradient>
      </defs>
      <rect width="200" height="130" fill="url(#nnt-bg)" />
      <g transform="translate(62 68)">
        <circle r="44" fill="#f3e7c8" stroke="#c99a3b" stroke-width="6" />
        {ticks.map((a, i) => <line key={i} x1={Math.cos(a) * 31} y1={Math.sin(a) * 31} x2={Math.cos(a) * 38} y2={Math.sin(a) * 38} stroke={i > 8 ? "#d2502c" : "#17414a"} stroke-width="2.4" stroke-linecap="round" />)}
        <text y="22" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="16" fill="#17414a">97</text>
        <line x1="0" y1="0" x2={Math.cos(ticks[10]) * 30} y2={Math.sin(ticks[10]) * 30 + 2} stroke="#d2502c" stroke-width="4" stroke-linecap="round" />
        <circle r="5" fill="#c99a3b" />
      </g>
      {[["7", -14, 132], ["−10", 0, 150], ["99", 14, 168]].map(([t, r, x]) => (
        <g key={t as string} transform={`translate(${x} 70) rotate(${r})`}>
          <rect x="-15" y="-24" width="30" height="46" rx="4" fill={t === "99" ? "#2a2a2a" : "#f6f1e4"} stroke="#c99a3b" stroke-width="2" />
          <text y="7" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size={t === "−10" ? 12 : 17} fill={t === "99" ? "#c99a3b" : "#17414a"}>{t}</text>
        </g>
      ))}
    </svg>
  );
}

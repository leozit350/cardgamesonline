/** Hub card illustration: two starships between a ringed planet and a row of sector cards. */
export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="Two starships near a ringed planet" class="thumb-svg">
      <defs>
        <linearGradient id="stt-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1026" /><stop offset="1" stop-color="#2a1550" /></linearGradient>
        <radialGradient id="stt-pl" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffb3c6" /><stop offset="1" stop-color="#7b2cbf" /></radialGradient>
      </defs>
      <rect width="200" height="130" fill="url(#stt-sky)" />
      {[[12, 14], [40, 30], [70, 10], [150, 18], [180, 40], [120, 8], [24, 60], [190, 90], [100, 50]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 3 ? 1 : 1.6} fill="#fff" opacity=".8" />)}
      <circle cx="150" cy="58" r="24" fill="url(#stt-pl)" />
      <ellipse cx="150" cy="58" rx="40" ry="10" fill="none" stroke="#38d6ff" stroke-width="2.5" transform="rotate(-18 150 58)" />
      <g transform="translate(34 46) rotate(-12)"><path d="M0 10 L26 4 L40 10 L26 16 Z" fill="#e2e8f0" stroke="#38d6ff" stroke-width="1.5" /><path d="M-10 8 L0 10 L-10 12 Z" fill="#ffb14a" /></g>
      <g transform="translate(70 70) rotate(-8)"><path d="M0 10 L26 4 L40 10 L26 16 Z" fill="#fde68a" stroke="#ff6f91" stroke-width="1.5" /><path d="M-10 8 L0 10 L-10 12 Z" fill="#ffb14a" /></g>
      {[0, 1, 2, 3, 4].map((i) => <g key={i} transform={`translate(${30 + i * 30} 96)`}><rect width="24" height="30" rx="3" fill={["#3cc99a", "#9aa7b8", "#ffb14a", "#7b6cff", "#ff6f91"][i]} stroke="#fff" stroke-width="1.5" /><circle cx="12" cy="13" r="6" fill="rgba(255,255,255,.55)" /></g>)}
    </svg>
  );
}

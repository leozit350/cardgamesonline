/** Hub card illustration: a ridge with a flag and a fan of four suit cards. */
const SUITS: [string, string][] = [["#e5457f", "m12 3 10 17H2z"], ["#2f8fe6", "M12 2.5C12 2.5 5 10.5 5 15a7 7 0 0 0 14 0C19 10.5 12 2.5 12 2.5z"], ["#2fae5a", "M3.5 20.5C3.5 9 10 4 20.5 3.5 20.5 14 15 20.5 3.5 20.5z"], ["#f0b400", "M12 6.8a5.2 5.2 0 1 0 .01 0z"]];
export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="Mountain ridge with a flag and four suit cards" class="thumb-svg">
      <defs><linearGradient id="grpt-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe3ee" /><stop offset="1" stop-color="#eef7ef" /></linearGradient></defs>
      <rect width="200" height="130" fill="url(#grpt-sky)" />
      <path d="M0 96 L45 36 L72 70 L96 44 L150 96 Z" fill="#6b8f93" />
      <path d="M45 36 L56 52 L45 48 L36 53 Z" fill="#fff" />
      <path d="M45 36 V16" stroke="#8a2a10" stroke-width="2.4" stroke-linecap="round" /><path d="M46 17 H62 L57 23 L62 29 H46 Z" fill="#e4572e" />
      <path d="M0 96 H200 V130 H0 Z" fill="#7fb08a" />
      {SUITS.map(([c, d], i) => (
        <g key={i} transform={`translate(${100 + (i - 1.5) * 24} 98) rotate(${(i - 1.5) * 10})`}>
          <rect x="-15" y="-40" width="30" height="42" rx="4" fill="#fffdf7" stroke={c} stroke-width="3" />
          <g transform="translate(-9 -30) scale(.75)" fill={c}><path d={d} /></g>
        </g>
      ))}
    </svg>
  );
}

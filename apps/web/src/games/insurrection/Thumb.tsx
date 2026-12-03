/** Hub card illustration: a city gate with a banner, two role cards and a stack of coins at dusk. */
export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A city gate at dusk with a banner, two cards and a stack of coins" class="thumb-svg">
      <defs>
        <linearGradient id="inst-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b1d3a" /><stop offset="1" stop-color="#c2553a" /></linearGradient>
      </defs>
      <rect width="200" height="130" fill="url(#inst-sky)" />
      <circle cx="160" cy="34" r="14" fill="#ffd9a0" opacity=".9" />
      <path d="M0 130V82l14-6V62h10v14h10V62h10v14h12V96h56V76h12V62h10v14h10V62h10v14l14 6v48z" fill="#2a1722" />
      <path d="M78 130V92a22 22 0 0 1 44 0v38z" fill="#120a10" />
      <path d="M100 26v36" stroke="#e8d7b0" stroke-width="2.4" />
      <path d="M100 28l26 8-26 9z" fill="#e8573c" />
      <g transform="translate(46 108) rotate(-10)">
        <rect x="-16" y="-24" width="32" height="46" rx="4" fill="#ffe9a3" stroke="#d99a00" stroke-width="2" />
        <circle cx="0" cy="-4" r="9" fill="#d99a00" /><path d="M-3-4h6M0-7v6" stroke="#5b3c00" stroke-width="2" stroke-linecap="round" />
      </g>
      <g transform="translate(154 108) rotate(9)">
        <rect x="-16" y="-24" width="32" height="46" rx="4" fill="#ffc7c2" stroke="#c0392b" stroke-width="2" />
        <path d="M0-16 6-3 0 4-6-3z" fill="#c0392b" /><rect x="-7" y="4" width="14" height="3.6" rx="1.8" fill="#5c1010" />
      </g>
      {[0, 1, 2].map((i) => <ellipse key={i} cx="100" cy={118 - i * 5} rx="11" ry="4" fill="#f2b134" stroke="#8a5a00" stroke-width="1.2" />)}
    </svg>
  );
}

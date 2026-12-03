/** Hub card illustration: a gallery wall with a row of framed canvases whose colours sweep upward. */
const COLS: [string, string][] = [["#4b2fa0", "#7a5fd0"], ["#2f5fd0", "#5b8ae8"], ["#1796b5", "#4fc0d8"], ["#1fae6e", "#55d39a"], ["#9fc23a", "#c6e06a"], ["#f0b429", "#f7d36a"], ["#e5503a", "#f08a78"]];

export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A row of framed canvases in rising colour" class="thumb-svg">
      <defs>
        <linearGradient id="f0t-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3350" /><stop offset="1" stop-color="#262238" /></linearGradient>
        <linearGradient id="f0t-wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9a441" /><stop offset="1" stop-color="#8a5a1c" /></linearGradient>
        {COLS.map(([a, b], i) => <linearGradient key={i} id={`f0t-c${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color={b} /><stop offset="1" stop-color={a} /></linearGradient>)}
      </defs>
      <rect width="200" height="130" fill="url(#f0t-wall)" />
      <rect y="108" width="200" height="22" fill="#1a1726" />
      <rect y="106" width="200" height="3" fill="#d9a441" opacity=".55" />
      {COLS.map((_, i) => {
        const x = 12 + i * 26.5;
        const y = 46 - i * 1.5;
        return (
          <g key={i}>
            <rect x={x} y={y} width="23" height="34" rx="2" fill="url(#f0t-wood)" />
            <rect x={x + 3} y={y + 3} width="17" height="28" rx="1" fill="#fbf8f0" />
            <rect x={x + 4.5} y={y + 4.5} width="14" height="25" rx="1" fill={`url(#f0t-c${i})`} />
            <text x={x + 11.5} y={y + 22} text-anchor="middle" font-size="10" font-weight="700" fill={i === 4 || i === 5 ? "#1d1a2b" : "#fff"} font-family="Georgia, serif">{[3, 11, 19, 27, 35, 43, 51][i]}</text>
          </g>
        );
      })}
      <rect x="14" y="84" width="172" height="2" rx="1" fill="#d9a441" opacity=".7" />
    </svg>
  );
}

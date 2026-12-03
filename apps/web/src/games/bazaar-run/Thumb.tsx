/** Hub card illustration: a striped market stall with a fan of goods cards and a camel. */
const GOODS: [string, string][] = [["#f0447f", "#a50f43"], ["#ffd23f", "#e19a00"], ["#d3dce6", "#8497ad"], ["#9b6bff", "#5a2bd0"], ["#ff8a3d", "#cf4308"], ["#b97c43", "#6a3f1d"]];

export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="A market stall with a fan of goods cards" class="thumb-svg">
      <defs>
        <linearGradient id="bzt-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe6f5" /><stop offset="1" stop-color="#fdf3dc" /></linearGradient>
        {GOODS.map(([a, b], i) => <linearGradient key={i} id={`bzt-g${i}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color={a} /><stop offset="1" stop-color={b} /></linearGradient>)}
      </defs>
      <rect width="200" height="130" fill="url(#bzt-sky)" />
      <rect y="100" width="200" height="30" fill="#e8c98f" />
      <path d="M14 34 L26 8 H174 L186 34 Z" fill="#e4572e" />
      {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${14 + i * 28.7} 34 L${26 + i * 24.7} 8 H${26 + (i + 1) * 24.7} L${14 + (i + 1) * 28.7} 34 Z`} fill={i % 2 ? "#fff6e4" : "#e4572e"} />)}
      <path d="M14 34 q7 9 14.3 0 q7 9 14.4 0 q7 9 14.3 0 q7 9 14.4 0 q7 9 14.3 0 q7 9 14.4 0 q7 9 14.3 0" fill="#e4572e" />
      <rect x="22" y="36" width="5" height="64" fill="#6a3f1d" /><rect x="173" y="36" width="5" height="64" fill="#6a3f1d" />
      <rect x="18" y="84" width="164" height="10" rx="3" fill="#8b5a2b" />
      {GOODS.map((_, i) => {
        const rot = (i - 2.5) * 9;
        return <g key={i} transform={`translate(${100 + (i - 2.5) * 20} 76) rotate(${rot})`}><rect x="-13" y="-36" width="26" height="38" rx="3" fill={`url(#bzt-g${i})`} stroke="#fff" stroke-width="1.5" /><circle cx="0" cy="-17" r="6" fill="rgba(255,255,255,.55)" /></g>;
      })}
      <g fill="#7a5a2c" transform="translate(150 100)"><rect x="-20" y="-16" width="26" height="12" rx="6" /><ellipse cx="-8" cy="-18" rx="7" ry="6" /><path d="M2 -14 L7 -14 L11 -28 L6 -30 Z" /><ellipse cx="12" cy="-30" rx="6" ry="3.6" /><rect x="-17" y="-6" width="4" height="12" rx="2" /><rect x="-10" y="-6" width="4" height="12" rx="2" /><rect x="0" y="-6" width="4" height="12" rx="2" /></g>
      {[0, 1, 2].map((i) => <circle key={i} cx={30 + i * 11} cy="104" r="5.5" fill={["#ffd23f", "#d3dce6", "#ff8a3d"][i]} stroke="#7a5a2c" stroke-width="1" />)}
    </svg>
  );
}

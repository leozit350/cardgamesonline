/** Small original illustration for the hub card: three fanned Pick & Play cards. */
function C({ x, rot, top, bot, a, b }: { x: number; rot: number; top: string; bot: string; a: number; b: number }) {
  const id = `pp-${a}${b}`;
  return (
    <g transform={`translate(${x} 70) rotate(${rot})`}>
      <defs><clipPath id={id}><rect x="-26" y="-38" width="52" height="76" rx="8" /></clipPath></defs>
      <rect x="-26" y="-38" width="52" height="76" rx="8" fill="#fffdf7" />
      <g clip-path={`url(#${id})`}><rect x="-26" y="-38" width="52" height="53" fill={top} /><rect x="-26" y="15" width="52" height="23" fill={bot} /></g>
      <rect x="-26" y="-38" width="52" height="76" rx="8" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1.5" />
      <text x="-19" y="-10" font-size="26" font-weight="800" fill="#fff" font-family="ui-rounded, 'Nunito', system-ui, sans-serif">{a}</text>
      <text x="-19" y="32" font-size="13" font-weight="800" fill="#fff" font-family="ui-rounded, 'Nunito', system-ui, sans-serif">{b}</text>
      <circle cx="10" cy="-14" r="9" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="3" />
    </g>
  );
}

export function Thumb() {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label="Fanned Pick & Play cards" class="thumb-svg">
      <C x={64} rot={-16} top="#2a7de1" bot="#e4572e" a={4} b={7} />
      <C x={136} rot={14} top="#1b9e5a" bot="#8a4fd0" a={8} b={2} />
      <C x={100} rot={-1} top="#e4572e" bot="#ee8a1f" a={6} b={9} />
    </svg>
  );
}

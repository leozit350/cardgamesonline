/** Original wordmark for the hub: a fan of three cards plus the site name. */
export function HubLogo({ height = 64 }: { height?: number }) {
  return (
    <svg class="wordmark hub-logo" height={height} viewBox="0 0 380 72" role="img" aria-label="Card Games Online">
      <g transform="rotate(-16 30 40)"><rect x="12" y="10" width="34" height="48" rx="7" fill="#2f7a62" /><path d="M29 24l8 10-8 10-8-10z" fill="#ffd166" /></g>
      <g transform="rotate(-2 50 38)"><rect x="32" y="8" width="34" height="48" rx="7" fill="#ffd166" stroke="#fffdf7" stroke-width="2.5" /><circle cx="49" cy="32" r="8" fill="#e4572e" /></g>
      <g transform="rotate(14 70 40)"><rect x="52" y="10" width="34" height="48" rx="7" fill="#e4572e" stroke="#fffdf7" stroke-width="2.5" /><path d="M69 21l3.2 7.4 8 .7-6.1 5.3 1.9 7.9-7-4.3-7 4.3 1.9-7.9-6.1-5.3 8-.7z" fill="#fffdf7" /></g>
      <text x="104" y="40" font-size="34" font-weight="800" fill="currentColor" font-family="ui-rounded, 'SF Pro Rounded', 'Nunito', 'Segoe UI', system-ui, sans-serif" letter-spacing="-.5">Card Games</text>
      <text x="106" y="62" font-size="17" font-weight="800" fill="#e4572e" font-family="ui-rounded, 'SF Pro Rounded', 'Nunito', 'Segoe UI', system-ui, sans-serif" letter-spacing="7">ONLINE</text>
    </svg>
  );
}

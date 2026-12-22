export function getCleanLineLabel(val?: string | null): string {
  if (!val) return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('#') || /^[0-9a-f]{5,}$/i.test(trimmed)) return '';
  return trimmed;
}

export function sanitizeHexColor(raw?: string | null, fallback = '#008E8C'): string {
  if (!raw) return fallback;
  const t = raw.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(t) ? t : fallback;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 2D Map Pastilles:
 * - Clean colored circle/pill pastille with 2px crisp white border
 * - Small directional chevron on the outer rim rotated with vehicle bearing
 * - Bold upright white line number centered inside (never #hex IDs; white dot fallback if unlabeled)
 */
export function buildVehicleSvgHtml(
  mode: 'bus' | 'tram',
  rawColor: string,
  rawLineLabel: string
): string {
  const safeColor = sanitizeHexColor(rawColor, mode === 'tram' ? '#E30613' : '#008E8C');
  const label = getCleanLineLabel(rawLineLabel);
  const safeLabel = escapeHtmlText(label);
  const isLong = safeLabel.length >= 3;
  const width = isLong ? 34 : 26;
  const height = 26;
  const fontSize = safeLabel.length >= 4 ? 9.5 : safeLabel.length === 3 ? 10.5 : 12;

  return `
    <div class="vehicle-3d-rotator" style="width:${width + 8}px;height:${height + 10}px;position:relative;display:flex;align-items:center;justify-content:center;">
      <svg width="${width + 8}" height="${height + 10}" viewBox="0 0 ${width + 8} ${height + 10}" fill="none" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible;">
        <!-- Subtle direction chevron at top rim (points UP at 0 deg) -->
        <path d="M ${(width + 8) / 2} 0.5 L ${(width + 8) / 2 + 4.2} 6 L ${(width + 8) / 2 - 4.2} 6 Z" fill="${safeColor}" stroke="#FFFFFF" stroke-width="1.4" stroke-linejoin="round" />
        <!-- Pastille circle / pill body -->
        <rect
          x="4"
          y="5"
          width="${width}"
          height="${height}"
          rx="${height / 2}"
          fill="${safeColor}"
          stroke="#FFFFFF"
          stroke-width="2"
        />
        ${!safeLabel ? `<circle cx="${(width + 8) / 2}" cy="${5 + height / 2}" r="2.6" fill="#FFFFFF" />` : ''}
      </svg>
      ${safeLabel ? `
        <div
          class="vehicle-3d-label"
          style="position:absolute;top:5px;left:4px;width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-family:'Plus Jakarta Sans',system-ui,sans-serif;font-weight:900;font-size:${fontSize}px;line-height:1;letter-spacing:-0.02em;pointer-events:none;text-shadow:0 1px 1px rgba(0,0,0,0.22);"
        >${safeLabel}</div>
      ` : ''}
    </div>
  `;
}

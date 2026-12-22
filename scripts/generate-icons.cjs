const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function makePng(width, height, drawPixel) {
  const rowSize = width * 4 + 1;
  const rawData = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    rawData[y * rowSize] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = drawPixel(x, y, width, height);
      const offset = y * rowSize + 1 + x * 4;
      rawData[offset] = r;
      rawData[offset + 1] = g;
      rawData[offset + 2] = b;
      rawData[offset + 3] = a;
    }
  }
  const compressed = zlib.deflateSync(rawData);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const body = Buffer.concat([typeBuf, data]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crcBuf]);
  }
  function crc32(buf) {
    let crc = -1;
    for (let i = 0; i < buf.length; i++) {
      crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
    }
    return (crc ^ (-1)) >>> 0;
  }
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

// Generate PWA Icon Pixel Function
function createIconPixel(isMaskable) {
  return function(x, y, w, h) {
    const nx = x / w; // 0 to 1
    const ny = y / h; // 0 to 1
    const cx = nx - 0.5;
    const cy = ny - 0.5;
    const distFromCenter = Math.sqrt(cx * cx + cy * cy);

    // If standard icon (not maskable), apply rounded corners
    if (!isMaskable) {
      // Rounded rect check
      const cornerRadius = 0.22;
      const dx = Math.max(0, Math.abs(cx) - (0.5 - cornerRadius));
      const dy = Math.max(0, Math.abs(cy) - (0.5 - cornerRadius));
      if (Math.sqrt(dx * dx + dy * dy) > cornerRadius) {
        return [0, 0, 0, 0]; // Transparent outside rounded corner
      }
    }

    // Gradient background: Teal #008E8C -> Deep Teal #045250
    const gradFactor = (nx + ny) / 2;
    let bgR = Math.round(0 * (1 - gradFactor) + 4 * gradFactor);
    let bgG = Math.round(142 * (1 - gradFactor) + 82 * gradFactor);
    let bgB = Math.round(140 * (1 - gradFactor) + 80 * gradFactor);

    // Safe zone scale (shrink bus graphic for maskable)
    const scale = isMaskable ? 0.75 : 0.88;
    const sx = (nx - 0.5) / scale + 0.5;
    const sy = (ny - 0.5) / scale + 0.5;

    // Bus body rectangle: x between 0.25 and 0.75, y between 0.24 and 0.68
    const inBusBody = sx >= 0.26 && sx <= 0.74 && sy >= 0.24 && sy <= 0.66;
    const inBusRoof = sx >= 0.32 && sx <= 0.68 && sy >= 0.20 && sy < 0.24;
    const inWindshield = sx >= 0.30 && sx <= 0.70 && sy >= 0.27 && sy <= 0.44;
    const inDestDisplay = sx >= 0.38 && sx <= 0.62 && sy >= 0.23 && sy <= 0.26;
    const inHeadlightLeft = sx >= 0.30 && sx <= 0.38 && sy >= 0.54 && sy <= 0.58;
    const inHeadlightRight = sx >= 0.62 && sx <= 0.70 && sy >= 0.54 && sy <= 0.58;
    const inWheelLeft = sx >= 0.31 && sx <= 0.39 && sy >= 0.66 && sy <= 0.72;
    const inWheelRight = sx >= 0.61 && sx <= 0.69 && sy >= 0.66 && sy <= 0.72;

    // Bumper bar
    const inBumper = sx >= 0.35 && sx <= 0.65 && sy >= 0.59 && sy <= 0.62;

    // Rails / road accent line below
    const inRoad = sx >= 0.20 && sx <= 0.80 && sy >= 0.75 && sy <= 0.77;
    const inRoadDots = sx >= 0.15 && sx <= 0.85 && sy >= 0.82 && sy <= 0.835 && (Math.floor(sx * 24) % 2 === 0);

    if (inWheelLeft || inWheelRight) {
      return [15, 23, 42, 255]; // Dark slate tires
    }
    if (inHeadlightLeft || inHeadlightRight) {
      return [56, 189, 248, 255]; // Cyan bright headlights
    }
    if (inDestDisplay) {
      return [251, 191, 36, 255]; // Amber LED line sign
    }
    if (inWindshield) {
      return [15, 23, 42, 240]; // Dark tinted glass windshield
    }
    if (inBumper) {
      return [203, 213, 225, 255]; // Slate-200 bumper
    }
    if (inBusBody || inBusRoof) {
      // White glossy body
      return [255, 255, 255, 255];
    }
    if (inRoad) {
      return [20, 184, 166, 255]; // Mint road accent
    }
    if (inRoadDots) {
      return [255, 255, 255, 180]; // Dashed white lane
    }

    return [bgR, bgG, bgB, 255];
  };
}

const publicDir = path.resolve(__dirname, '../public');
if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir, { recursive: true });

console.log('Generating PWA icons...');
const icon192 = makePng(192, 192, createIconPixel(false));
fs.writeFileSync(path.join(publicDir, 'pwa-192x192.png'), icon192);

const icon512 = makePng(512, 512, createIconPixel(false));
fs.writeFileSync(path.join(publicDir, 'pwa-512x512.png'), icon512);

const iconMaskable = makePng(512, 512, createIconPixel(true));
fs.writeFileSync(path.join(publicDir, 'pwa-maskable-512x512.png'), iconMaskable);

const appleIcon = makePng(180, 180, createIconPixel(false));
fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), appleIcon);

// SVG Vector Icon
const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#008E8C" />
      <stop offset="100%" stop-color="#045250" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="115" fill="url(#bgGrad)" />
  <!-- Bus / Tram Silhouette -->
  <rect x="130" y="115" width="252" height="225" rx="35" fill="#FFFFFF" />
  <rect x="195" y="98" width="122" height="20" rx="8" fill="#FFFFFF" />
  <!-- Windshield -->
  <rect x="155" y="140" width="202" height="85" rx="14" fill="#0F172A" />
  <!-- Destination sign -->
  <rect x="190" y="122" width="132" height="15" rx="4" fill="#FBBF24" />
  <!-- Headlights -->
  <circle cx="178" cy="285" r="16" fill="#38BDF8" />
  <circle cx="334" cy="285" r="16" fill="#38BDF8" />
  <rect x="210" y="280" width="92" height="12" rx="4" fill="#CBD5E1" />
  <!-- Tires -->
  <rect x="160" y="338" width="40" height="25" rx="6" fill="#0F172A" />
  <rect x="312" y="338" width="40" height="25" rx="6" fill="#0F172A" />
  <!-- Ground track -->
  <rect x="100" y="385" width="312" height="8" rx="4" fill="#14B8A6" />
  <text x="256" y="445" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="34" fill="#FFFFFF" text-anchor="middle" letter-spacing="4">IRIGO ANGERS</text>
</svg>`;

fs.writeFileSync(path.join(publicDir, 'favicon.svg'), svgContent);
fs.writeFileSync(path.join(publicDir, 'icon.svg'), svgContent);

console.log('Icons successfully created in /public!');

export interface WorkerFeedPayload {
  ok?: boolean;
  status?: number;
  cached?: boolean;
  contentType?: string;
  byteLength?: number;
  error?: string;
  reason?: string;
  dataBase64?: string | null;
}

export interface DecodedGtfsRtVehicle {
  id: string;
  vehicleId: string;
  routeId: string;
  tripId: string;
  directionId: number;
  latitude: number;
  longitude: number;
  bearing: number;
  speed: number | null;
  currentStopId: string;
  currentStatus: string;
  timestamp: number;
}

export interface DecodedGtfsRtAlert {
  id: string;
  header: string;
  description: string;
  url?: string;
  routeIds: string[];
}

export interface DecodedGtfsRtResult {
  ok: boolean;
  status: 'decoded' | 'missing_url' | 'feed_error' | 'empty' | 'decode_error';
  timestamp: number;
  vehicles: DecodedGtfsRtVehicle[];
  alerts: DecodedGtfsRtAlert[];
  departures: Array<{ tripId: string; routeId: string; stopId: string; delaySeconds: number }>;
}

export const API_BASE_URL = String(
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) || ''
)
  .trim()
  .replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const buf = (globalThis as any).Buffer?.from(clean, 'base64');
  if (buf) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  return new Uint8Array(0);
}

// Minimal, zero-dependency wire-format protobuf reader for GTFS-RT FeedMessage
class ProtoReader {
  private pos = 0;
  private readonly view: DataView;
  private readonly decoder = new TextDecoder();

  constructor(
    private readonly buf: Uint8Array,
    start = 0,
    private readonly end = buf.length
  ) {
    this.pos = start;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  get hasMore(): boolean {
    return this.pos < this.end;
  }

  readVarint(): number {
    let result = 0;
    let shift = 0;
    while (this.pos < this.end && shift < 53) {
      const byte = this.buf[this.pos++];
      result += (byte & 0x7f) * Math.pow(2, shift);
      if ((byte & 0x80) === 0) return result;
      shift += 7;
    }
    while (this.pos < this.end && (this.buf[this.pos++] & 0x80) !== 0) {}
    return result;
  }

  readTag(): [number, number] | null {
    if (this.pos >= this.end) return null;
    const tag = this.readVarint();
    if (!Number.isFinite(tag) || tag <= 0) return null;
    return [tag >>> 3, tag & 0x07];
  }

  readBytes(): Uint8Array {
    const len = this.readVarint();
    const next = Math.min(this.end, this.pos + len);
    const slice = this.buf.subarray(this.pos, next);
    this.pos = next;
    return slice;
  }

  readString(): string {
    return this.decoder.decode(this.readBytes());
  }

  readFloat(): number {
    if (this.pos + 4 > this.end) {
      this.pos = this.end;
      return NaN;
    }
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readDouble(): number {
    if (this.pos + 8 > this.end) {
      this.pos = this.end;
      return NaN;
    }
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  skip(wireType: number) {
    if (wireType === 0) this.readVarint();
    else if (wireType === 1) this.pos = Math.min(this.end, this.pos + 8);
    else if (wireType === 2) {
      const len = this.readVarint();
      this.pos = Math.min(this.end, this.pos + len);
    } else if (wireType === 5) this.pos = Math.min(this.end, this.pos + 4);
    else this.pos = this.end;
  }
}

function readTranslatedString(bytes: Uint8Array): string {
  const r = new ProtoReader(bytes);
  let fallback = '';
  while (r.hasMore) {
    const t = r.readTag();
    if (!t) break;
    const [field, wire] = t;
    if (field === 1 && wire === 2) {
      const tr = new ProtoReader(r.readBytes());
      let text = '';
      let lang = '';
      while (tr.hasMore) {
        const tt = tr.readTag();
        if (!tt) break;
        if (tt[0] === 1 && tt[1] === 2) text = tr.readString();
        else if (tt[0] === 2 && tt[1] === 2) lang = tr.readString().toLowerCase();
        else tr.skip(tt[1]);
      }
      if (text && (!fallback || lang.startsWith('fr'))) fallback = text;
    } else {
      r.skip(wire);
    }
  }
  return fallback;
}

const VEHICLE_STOP_STATUS: Record<number, string> = {
  0: 'INCOMING_AT',
  1: 'STOPPED_AT',
  2: 'IN_TRANSIT_TO',
};

function parseVehiclePosition(entityId: string, bytes: Uint8Array): DecodedGtfsRtVehicle | null {
  const r = new ProtoReader(bytes);
  let tripId = '';
  let routeId = '';
  let directionId = 0;
  let vehicleId = entityId;
  let lat = NaN;
  let lon = NaN;
  let bearing = 0;
  let speed: number | null = null;
  let stopId = '';
  let status = 'IN_TRANSIT_TO';
  let timestamp = 0;

  while (r.hasMore) {
    const t = r.readTag();
    if (!t) break;
    const [field, wire] = t;
    if (field === 1 && wire === 2) {
      const tr = new ProtoReader(r.readBytes());
      while (tr.hasMore) {
        const tt = tr.readTag();
        if (!tt) break;
        if (tt[0] === 1 && tt[1] === 2) tripId = tr.readString();
        else if (tt[0] === 5 && tt[1] === 2) routeId = tr.readString();
        else if (tt[0] === 6 && tt[1] === 0) directionId = tr.readVarint();
        else tr.skip(tt[1]);
      }
    } else if (field === 2 && wire === 2) {
      const pr = new ProtoReader(r.readBytes());
      while (pr.hasMore) {
        const pt = pr.readTag();
        if (!pt) break;
        if (pt[0] === 1 && pt[1] === 5) lat = pr.readFloat();
        else if (pt[0] === 2 && pt[1] === 5) lon = pr.readFloat();
        else if (pt[0] === 3 && pt[1] === 5) bearing = pr.readFloat();
        else if (pt[0] === 5 && pt[1] === 5) {
          const mps = pr.readFloat();
          if (Number.isFinite(mps) && mps >= 0) speed = Math.round(mps * 3.6);
        } else pr.skip(pt[1]);
      }
    } else if (field === 4 && wire === 0) {
      status = VEHICLE_STOP_STATUS[r.readVarint()] || 'IN_TRANSIT_TO';
    } else if (field === 5 && wire === 0) {
      timestamp = r.readVarint();
    } else if (field === 7 && wire === 2) {
      stopId = r.readString();
    } else if (field === 8 && wire === 2) {
      const vr = new ProtoReader(r.readBytes());
      while (vr.hasMore) {
        const vt = vr.readTag();
        if (!vt) break;
        if (vt[0] === 1 && vt[1] === 2) vehicleId = vr.readString() || vehicleId;
        else if (vt[0] === 2 && vt[1] === 2 && vehicleId === entityId) vehicleId = vr.readString() || vehicleId;
        else vr.skip(vt[1]);
      }
    } else {
      r.skip(wire);
    }
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  return {
    id: entityId || vehicleId,
    vehicleId,
    routeId,
    tripId,
    directionId,
    latitude: lat,
    longitude: lon,
    bearing: Number.isFinite(bearing) ? Math.round(bearing) : 0,
    speed,
    currentStopId: stopId,
    currentStatus: status,
    timestamp,
  };
}

function parseAlert(entityId: string, bytes: Uint8Array): DecodedGtfsRtAlert {
  const r = new ProtoReader(bytes);
  let header = '';
  let description = '';
  let url = '';
  const routeIds: string[] = [];

  while (r.hasMore) {
    const t = r.readTag();
    if (!t) break;
    const [field, wire] = t;
    if (field === 5 && wire === 2) {
      const er = new ProtoReader(r.readBytes());
      while (er.hasMore) {
        const et = er.readTag();
        if (!et) break;
        if (et[0] === 2 && et[1] === 2) routeIds.push(er.readString());
        else er.skip(et[1]);
      }
    } else if (field === 8 && wire === 2) {
      url = readTranslatedString(r.readBytes());
    } else if (field === 10 && wire === 2) {
      header = readTranslatedString(r.readBytes());
    } else if (field === 11 && wire === 2) {
      description = readTranslatedString(r.readBytes());
    } else {
      r.skip(wire);
    }
  }

  return { id: entityId, header, description, url: url || undefined, routeIds };
}

export function decodeGtfsRtBase64(feed?: WorkerFeedPayload | null): DecodedGtfsRtResult {
  const empty = (status: DecodedGtfsRtResult['status']): DecodedGtfsRtResult => ({
    ok: false,
    status,
    timestamp: 0,
    vehicles: [],
    alerts: [],
    departures: [],
  });

  if (!feed) return empty('empty');
  if (feed.error === 'missing_url' || feed.reason === 'missing_url') return empty('missing_url');
  if (feed.ok === false) return empty('feed_error');
  if (!feed.dataBase64 || typeof feed.dataBase64 !== 'string') return empty('empty');

  try {
    const bytes = base64ToUint8Array(feed.dataBase64);
    if (bytes.length === 0) return empty('empty');

    const root = new ProtoReader(bytes);
    let timestamp = 0;
    const vehicles: DecodedGtfsRtVehicle[] = [];
    const alerts: DecodedGtfsRtAlert[] = [];
    const departures: Array<{ tripId: string; routeId: string; stopId: string; delaySeconds: number }> = [];

    while (root.hasMore) {
      const t = root.readTag();
      if (!t) break;
      const [field, wire] = t;
      if (field === 1 && wire === 2) {
        const hr = new ProtoReader(root.readBytes());
        while (hr.hasMore) {
          const ht = hr.readTag();
          if (!ht) break;
          if (ht[0] === 3 && ht[1] === 0) timestamp = hr.readVarint();
          else hr.skip(ht[1]);
        }
      } else if (field === 2 && wire === 2) {
        const er = new ProtoReader(root.readBytes());
        let entityId = '';
        let vehicleBytes: Uint8Array | null = null;
        let alertBytes: Uint8Array | null = null;
        let tripUpdateBytes: Uint8Array | null = null;
        while (er.hasMore) {
          const et = er.readTag();
          if (!et) break;
          if (et[0] === 1 && et[1] === 2) entityId = er.readString();
          else if (et[0] === 3 && et[1] === 2) tripUpdateBytes = er.readBytes();
          else if (et[0] === 4 && et[1] === 2) vehicleBytes = er.readBytes();
          else if (et[0] === 5 && et[1] === 2) alertBytes = er.readBytes();
          else er.skip(et[1]);
        }
        if (vehicleBytes) {
          const v = parseVehiclePosition(entityId, vehicleBytes);
          if (v) vehicles.push(v);
        }
        if (alertBytes) {
          const a = parseAlert(entityId, alertBytes);
          if (a.header || a.description) alerts.push(a);
        }
        if (tripUpdateBytes) {
          const tur = new ProtoReader(tripUpdateBytes);
          let tripId = '';
          let routeId = '';
          let stopId = '';
          let delaySeconds = 0;
          while (tur.hasMore) {
            const tut = tur.readTag();
            if (!tut) break;
            if (tut[0] === 1 && tut[1] === 2) {
              const tr = new ProtoReader(tur.readBytes());
              while (tr.hasMore) {
                const tt = tr.readTag();
                if (!tt) break;
                if (tt[0] === 1 && tt[1] === 2) tripId = tr.readString();
                else if (tt[0] === 5 && tt[1] === 2) routeId = tr.readString();
                else tr.skip(tt[1]);
              }
            } else if (tut[0] === 2 && tut[1] === 2 && !stopId) {
              const sur = new ProtoReader(tur.readBytes());
              while (sur.hasMore) {
                const st = sur.readTag();
                if (!st) break;
                if (st[0] === 4 && st[1] === 2) stopId = sur.readString();
                else if ((st[0] === 2 || st[0] === 3) && st[1] === 2) {
                  const ev = new ProtoReader(sur.readBytes());
                  while (ev.hasMore) {
                    const evt = ev.readTag();
                    if (!evt) break;
                    if (evt[0] === 1 && evt[1] === 0) delaySeconds = ev.readVarint();
                    else ev.skip(evt[1]);
                  }
                } else sur.skip(st[1]);
              }
            } else tur.skip(tut[1]);
          }
          if (tripId || routeId) {
            departures.push({ tripId, routeId, stopId, delaySeconds });
          }
        }
      } else {
        root.skip(wire);
      }
    }

    return {
      ok: true,
      status: vehicles.length > 0 || alerts.length > 0 || departures.length > 0 ? 'decoded' : 'empty',
      timestamp,
      vehicles,
      alerts,
      departures,
    };
  } catch {
    return empty('decode_error');
  }
}

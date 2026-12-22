export const BRAKE_MARGIN_M = 10.0; // Safety gap (8–12m requested)
export const CAR_FOLLOW_SLOWDOWN_M = 28.0;
export const STOP_OCCUPANCY_RADIUS_M = 20.0;
export const INTERSECTION_MARGIN_M = 3.2;

export type CollisionClampReason = 'car_following' | 'stop_fifo' | 'intersection_lock';

export interface CollisionClampEvent {
  timestampMs: number;
  reason: CollisionClampReason;
  followerId: string;
  followerLine: string;
  leaderId: string;
  leaderLine: string;
  gapM: number;
  minSafeGapM: number;
}

export interface CollisionVehicleNode {
  id: string;
  lineLabel: string;
  shapeKey: string | null;
  visualDistM: number;
  prevDistM: number;
  proposedSpeedMps: number;
  lon: number;
  lat: number;
  prevLon: number;
  prevLat: number;
  bearingDeg: number;
  halfLengthM: number;
  halfWidthM: number;
  isDwelling: boolean;
  isStoppedAtStopId: string | null;
  upcomingStopId: string | null;
  upcomingStopDistM: number | null;
  lockAcquiredAtMs: number;
  clampedByCollision: boolean;
}

const EARTH_M_PER_DEG_LAT = 111320;

export function angleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/**
 * Exact 2D Separating Axis Theorem (SAT) test between two oriented vehicle bounding boxes.
 * Returns { colliding, lateralOffsetM, centerDistM } in local meters.
 */
export function testVehicleObbProximity(
  a: Pick<CollisionVehicleNode, 'lon' | 'lat' | 'bearingDeg' | 'halfLengthM' | 'halfWidthM'>,
  b: Pick<CollisionVehicleNode, 'lon' | 'lat' | 'bearingDeg' | 'halfLengthM' | 'halfWidthM'>,
  extraLongMarginM = 0,
  extraLatMarginM = 0
): { colliding: boolean; centerDistM: number; lateralOffsetM: number } {
  const meanLatRad = (((a.lat + b.lat) * 0.5) * Math.PI) / 180;
  const mPerLon = EARTH_M_PER_DEG_LAT * Math.cos(meanLatRad);
  const dx = (b.lon - a.lon) * mPerLon;
  const dy = (b.lat - a.lat) * EARTH_M_PER_DEG_LAT;
  const centerDistM = Math.hypot(dx, dy);

  // Fast broad-phase circle reject
  const maxR =
    Math.hypot(a.halfLengthM + extraLongMarginM, a.halfWidthM + extraLatMarginM) +
    Math.hypot(b.halfLengthM + extraLongMarginM, b.halfWidthM + extraLatMarginM);
  if (centerDistM > maxR) {
    return { colliding: false, centerDistM, lateralOffsetM: centerDistM };
  }

  // Forward (North=0°, clockwise) & right unit vectors
  const radA = (a.bearingDeg * Math.PI) / 180;
  const aFx = Math.sin(radA);
  const aFy = Math.cos(radA);
  const aRx = Math.cos(radA);
  const aRy = -Math.sin(radA);

  const radB = (b.bearingDeg * Math.PI) / 180;
  const bFx = Math.sin(radB);
  const bFy = Math.cos(radB);
  const bRx = Math.cos(radB);
  const bRy = -Math.sin(radB);

  const aHL = a.halfLengthM + extraLongMarginM * 0.5;
  const aHW = a.halfWidthM + extraLatMarginM * 0.5;
  const bHL = b.halfLengthM + extraLongMarginM * 0.5;
  const bHW = b.halfWidthM + extraLatMarginM * 0.5;

  const lateralOffsetM = Math.abs(dx * aRx + dy * aRy);

  const axes: [number, number][] = [
    [aFx, aFy],
    [aRx, aRy],
    [bFx, bFy],
    [bRx, bRy],
  ];

  for (const [ux, uy] of axes) {
    const distProj = Math.abs(dx * ux + dy * uy);
    const projA = aHL * Math.abs(aFx * ux + aFy * uy) + aHW * Math.abs(aRx * ux + aRy * uy);
    const projB = bHL * Math.abs(bFx * ux + bFy * uy) + bHW * Math.abs(bRx * ux + bRy * uy);
    if (distProj >= projA + projB) {
      return { colliding: false, centerDistM, lateralOffsetM };
    }
  }

  return { colliding: true, centerDistM, lateralOffsetM };
}

/**
 * Pass 1 & 2: Car-following curvilinear clamping + Stop/Terminus FIFO queueing.
 * Mutates node visualDistM, proposedSpeedMps, and clampedByCollision in-place.
 */
export function enforceCarFollowingAndStopQueues(
  nodes: CollisionVehicleNode[],
  nowMs: number,
  brakeMarginM = BRAKE_MARGIN_M
): CollisionClampEvent[] {
  const events: CollisionClampEvent[] = [];
  const byShape = new Map<string, CollisionVehicleNode[]>();
  const stopOccupants = new Map<string, CollisionVehicleNode[]>();

  for (const n of nodes) {
    if (n.shapeKey) {
      let arr = byShape.get(n.shapeKey);
      if (!arr) {
        arr = [];
        byShape.set(n.shapeKey, arr);
      }
      arr.push(n);
    }
    if (n.isDwelling && n.isStoppedAtStopId) {
      let occ = stopOccupants.get(n.isStoppedAtStopId);
      if (!occ) {
        occ = [];
        stopOccupants.set(n.isStoppedAtStopId, occ);
      }
      occ.push(n);
    }
  }

  for (const group of byShape.values()) {
    if (group.length < 2) continue;
    // Sort leader-first (descending curvilinear distance along shape)
    group.sort((a, b) => b.visualDistM - a.visualDistM);

    for (let i = 1; i < group.length; i++) {
      const leader = group[i - 1];
      const follower = group[i];
      const minSafeGapM = leader.halfLengthM + follower.halfLengthM + brakeMarginM;
      const centerGapM = leader.visualDistM - follower.visualDistM;
      const freeClearanceM = centerGapM - minSafeGapM;

      // Also verify FIFO queue if follower is approaching the exact stop occupied by leader
      const leaderAtSameStop =
        Boolean(follower.upcomingStopId) &&
        leader.isDwelling &&
        leader.isStoppedAtStopId === follower.upcomingStopId &&
        follower.upcomingStopDistM != null &&
        Math.abs(leader.visualDistM - follower.upcomingStopDistM) <= STOP_OCCUPANCY_RADIUS_M;

      if (freeClearanceM <= 0) {
        const clampedDist = Math.max(0, leader.visualDistM - minSafeGapM);
        follower.visualDistM = clampedDist;
        follower.proposedSpeedMps = 0;
        follower.clampedByCollision = true;
        events.push({
          timestampMs: nowMs,
          reason: leaderAtSameStop ? 'stop_fifo' : 'car_following',
          followerId: follower.id,
          followerLine: follower.lineLabel,
          leaderId: leader.id,
          leaderLine: leader.lineLabel,
          gapM: Math.round(centerGapM * 10) / 10,
          minSafeGapM: Math.round(minSafeGapM * 10) / 10,
        });
      } else if (freeClearanceM < CAR_FOLLOW_SLOWDOWN_M) {
        // Smooth deceleration proportional to remaining free clearance down to 0 km/h
        const factor = Math.max(0, freeClearanceM / CAR_FOLLOW_SLOWDOWN_M);
        follower.proposedSpeedMps = Math.min(follower.proposedSpeedMps, follower.proposedSpeedMps * factor);
        if (leaderAtSameStop && follower.upcomingStopDistM != null) {
          const fifoLimit = Math.max(0, leader.visualDistM - minSafeGapM);
          if (follower.visualDistM > fifoLimit) {
            follower.visualDistM = fifoLimit;
            follower.proposedSpeedMps = 0;
            follower.clampedByCollision = true;
            events.push({
              timestampMs: nowMs,
              reason: 'stop_fifo',
              followerId: follower.id,
              followerLine: follower.lineLabel,
              leaderId: leader.id,
              leaderLine: leader.lineLabel,
              gapM: Math.round(centerGapM * 10) / 10,
              minSafeGapM: Math.round(minSafeGapM * 10) / 10,
            });
          }
        }
      }
    }
  }

  // Cross-shape FIFO guard for shared single-bay stops (e.g. multiple lines serving the exact same pole)
  for (const node of nodes) {
    if (node.isDwelling || !node.upcomingStopId || node.upcomingStopDistM == null) continue;
    const occupants = stopOccupants.get(node.upcomingStopId);
    if (!occupants || occupants.length === 0) continue;

    for (const occ of occupants) {
      if (occ.id === node.id) continue;
      // Same physical bay only (skip distinct opposite-side platforms/quais separated > 5.5m)
      const prox = testVehicleObbProximity(node, occ, 0, 0);
      if (prox.lateralOffsetM > 5.5) continue;
      const distToStop = node.upcomingStopDistM - node.visualDistM;
      const minBayGapM = occ.halfLengthM + node.halfLengthM + brakeMarginM;
      if (distToStop >= 0 && distToStop < minBayGapM) {
        node.visualDistM = Math.min(node.visualDistM, node.prevDistM);
        node.proposedSpeedMps = 0;
        node.clampedByCollision = true;
        events.push({
          timestampMs: nowMs,
          reason: 'stop_fifo',
          followerId: node.id,
          followerLine: node.lineLabel,
          leaderId: occ.id,
          leaderLine: occ.lineLabel,
          gapM: Math.round(prox.centerDistM * 10) / 10,
          minSafeGapM: Math.round(minBayGapM * 10) / 10,
        });
        break;
      }
    }
  }

  return events;
}

/**
 * Pass 3: Cross-shape intersection / shared-corridor zone lock using exact 2D OBB SAT.
 * Prevents two vehicles from ever rendering overlapping boxes across converging routes.
 */
export function enforceIntersectionZoneLocks(
  nodes: CollisionVehicleNode[],
  nowMs: number
): CollisionClampEvent[] {
  const events: CollisionClampEvent[] = [];
  const count = nodes.length;
  if (count < 2) return events;

  // Deterministic priority order: dwelling vehicles first, then earlier lock, then stable ID
  const order = nodes.map((n, idx) => idx);
  order.sort((ia, ib) => {
    const a = nodes[ia];
    const b = nodes[ib];
    if (a.isDwelling !== b.isDwelling) return a.isDwelling ? -1 : 1;
    if (a.lockAcquiredAtMs !== b.lockAcquiredAtMs) return a.lockAcquiredAtMs - b.lockAcquiredAtMs;
    return a.id.localeCompare(b.id);
  });

  for (let oi = 0; oi < order.length; oi++) {
    const leader = nodes[order[oi]];
    for (let oj = oi + 1; oj < order.length; oj++) {
      const follower = nodes[order[oj]];
      if (leader.shapeKey && leader.shapeKey === follower.shapeKey) {
        // Same-shape vehicles are handled by curvilinear car-following; skip only if strictly separated
        const check = testVehicleObbProximity(leader, follower, 0, 0);
        if (!check.colliding) continue;
      }

      // Allow opposite-direction vehicles on parallel lanes/tracks with physical lateral clearance
      const headingDiff = angleDiffDeg(leader.bearingDeg, follower.bearingDeg);
      const prox = testVehicleObbProximity(leader, follower, INTERSECTION_MARGIN_M, 0.8);
      if (!prox.colliding) continue;

      if (headingDiff > 135 && prox.lateralOffsetM >= leader.halfWidthM + follower.halfWidthM + 0.35) {
        continue;
      }

      // Yield follower back to its previous non-overlapping position & zero velocity
      const minSafeGapM = leader.halfLengthM + follower.halfLengthM + INTERSECTION_MARGIN_M;
      follower.visualDistM = follower.prevDistM;
      follower.lon = follower.prevLon;
      follower.lat = follower.prevLat;
      follower.proposedSpeedMps = 0;
      follower.clampedByCollision = true;
      leader.lockAcquiredAtMs = leader.lockAcquiredAtMs || nowMs;

      events.push({
        timestampMs: nowMs,
        reason: 'intersection_lock',
        followerId: follower.id,
        followerLine: follower.lineLabel,
        leaderId: leader.id,
        leaderLine: leader.lineLabel,
        gapM: Math.round(prox.centerDistM * 10) / 10,
        minSafeGapM: Math.round(minSafeGapM * 10) / 10,
      });
    }
  }

  return events;
}

/**
 * Runtime assertion helper: returns exact count of physically overlapping bus/tram OBB pairs.
 */
export function countOverlappingVehicleBoxes(
  nodes: Array<Pick<CollisionVehicleNode, 'id' | 'lon' | 'lat' | 'bearingDeg' | 'halfLengthM' | 'halfWidthM'>>
): Array<{ aId: string; bId: string; centerDistM: number }> {
  const overlaps: Array<{ aId: string; bId: string; centerDistM: number }> = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const res = testVehicleObbProximity(nodes[i], nodes[j], 0, 0);
      if (res.colliding) {
        overlaps.push({ aId: nodes[i].id, bId: nodes[j].id, centerDistM: res.centerDistM });
      }
    }
  }
  return overlaps;
}

/** triangulate — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { z, t } = ctx
reg('triangulate', '纯计算：多条 (x,z,yaw) 射线求交点，用于末影之眼三角定位。射线夹角可以很小（远距离目标），质量按夹角和交点在两条射线前方判断。', {    rays: z.array(z.object({ x: z.number(), z: z.number(), yaw: z.number() })).min(2).max(6),
  }, async (a) => {
    const d = (yaw) => ({ x: -Math.sin(yaw * Math.PI / 180), z: Math.cos(yaw * Math.PI / 180) });
    const d1 = d(a.rays[0].yaw);
    const d2 = d(a.rays[1].yaw);
    const det = d1.x * d2.z - d1.z * d2.x;
    const angle = Math.acos(Math.max(-1, Math.min(1, d1.x * d2.x + d1.z * d2.z))) * 180 / Math.PI;
    if (Math.abs(det) < 1e-6) {
      return { ok: false, error: 'rays are parallel', angleDeg: angle };
    }
    const px = a.rays[1].x - a.rays[0].x;
    const pz = a.rays[1].z - a.rays[0].z;
    const t = (px * d2.z - pz * d2.x) / det;
    const t2 = (px * d1.z - pz * d1.x) / det;
    if (t < 0 || t2 < 0) {
      return { ok: false, error: 'intersection is behind one of the rays', angleDeg: angle, distanceFromFirstRay: Math.round(t) };
    }
    // Angular noise dominates the error: a 1-block position error at a 1 degree angle is ~57 blocks.
    // Quality therefore only says how sharp the intersection is, not how close it is to the target.
    const quality = angle >= 10 ? 'good' : angle >= 2 ? 'fair' : 'poor';
    return {
      ok: true,
      x: Math.round(a.rays[0].x + d1.x * t),
      z: Math.round(a.rays[0].z + d1.z * t),
      distanceFromFirstRay: Math.round(t),
      distanceFromSecondRay: Math.round(t2),
      angleDeg: Math.round(angle * 100) / 100,
      quality,
      note: 'near-parallel rays are normal when the target is far; the error is roughly (position noise) / sin(angle)',
    };
  })
}

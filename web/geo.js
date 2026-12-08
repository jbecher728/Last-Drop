/* Last Drop: small geo helpers (all on the WGS84 sphere, good to well under 1% at hunting distances). */
const Geo = (() => {
  const R = 6371008.8; // mean earth radius, m
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

  // [lat,lng] pairs
  function dist(a, b) {
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // initial bearing a -> b, degrees 0..360 from true north
  function bearing(a, b) {
    const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
    const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }
  // point at distance m and bearing deg from a
  function dest(a, brg, m) {
    const d = m / R, t = rad(brg), p1 = rad(a[0]), l1 = rad(a[1]);
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
    const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [deg(p2), ((deg(l2) + 540) % 360) - 180];
  }
  function pathLen(pts) {
    let s = 0;
    for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
    return s;
  }
  // polygon area in m² (spherical excess approximation, fine for fields)
  function area(pts) {
    if (pts.length < 3) return 0;
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i], p2 = pts[(i + 1) % pts.length];
      s += rad(p2[1] - p1[1]) * (2 + Math.sin(rad(p1[0])) + Math.sin(rad(p2[0])));
    }
    return Math.abs(s * R * R / 2);
  }
  const CARD = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  const card = b => CARD[Math.round(((b % 360) + 360) % 360 / 22.5) % 16];

  // units: "yd" or "m". Long distances switch to miles / km.
  function fmt(m, units) {
    if (units === "m") return m >= 1000 ? [(m / 1000).toFixed(m >= 10000 ? 0 : 2), "km"] : [Math.round(m), "m"];
    const yd = m * 1.0936133;
    return yd >= 1760 ? [(yd / 1760).toFixed(yd >= 17600 ? 0 : 2), "mi"] : [Math.round(yd), "yd"];
  }
  const fmtStr = (m, u) => fmt(m, u).join(" ");
  const toMeters = (v, units) => units === "m" ? v : v / 1.0936133;
  const acres = m2 => m2 / 4046.8564;

  return { dist, bearing, dest, pathLen, area, card, fmt, fmtStr, toMeters, acres };
})();

/* Nearest Street View: closest drivable road to a point (OpenStreetMap), opened in Google Street View facing the point */
{
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const cache = new Map();
const rad = Math.PI / 180;
// local metric projection around the target
const proj = (o, p) => ({x: (p.lng - o.lng) * 111320 * Math.cos(o.lat * rad), y: (p.lat - o.lat) * 110540});
const unproj = (o, q) => ({lat: o.lat + q.y / 110540, lng: o.lng + q.x / (111320 * Math.cos(o.lat * rad))});
function closestOnSeg(a, b){
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / l)) : 0;
  return {x: a.x + t * dx, y: a.y + t * dy};
}
async function query(o, r){
  const q = `[out:json][timeout:15];way(around:${r},${o.lat},${o.lng})[highway~"^(${ROADS})$"];out geom;`;
  const ctrls = MIRRORS.map(() => new AbortController());
  return Promise.any(MIRRORS.map(async (u, i) => {
    const res = await fetch(u, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'content-type':'application/x-www-form-urlencoded'}, signal: ctrls[i].signal});
    if (!res.ok) throw new Error(res.status);
    const j = await res.json();
    if (!j.elements) throw new Error('empty');
    ctrls.forEach((c, k) => k !== i && c.abort());
    return j.elements;
  }));
}
async function find(lat, lng){
  const o = {lat: +lat, lng: +lng}, key = o.lat.toFixed(4) + ',' + o.lng.toFixed(4);
  if (cache.has(key)) return cache.get(key);
  let best = null;
  for (const r of [400, 4000]){
    let ways;
    for (let k = 0; ; k++){ try{ ways = await query(o, r); break; }catch(e){ if (k >= 2) throw e; await new Promise(z => setTimeout(z, 3000)); } }
    for (const w of ways){
      const pts = (w.geometry || []).map(p => proj(o, {lat: p.lat, lng: p.lon}));
      const pen = w.tags?.highway === 'service' ? 1.6 : 1; // service roads are rarely covered
      for (let i = 1; i < pts.length; i++){
        const c = closestOnSeg(pts[i - 1], pts[i]), d = Math.hypot(c.x, c.y);
        if (!best || d * pen < best.score) best = {score: d * pen, d, c, name: w.tags?.name || ''};
      }
    }
    if (best) break;
  }
  let out = null;
  if (best){
    const p = unproj(o, best.c);
    const heading = (Math.atan2(-best.c.x, -best.c.y) / rad + 360) % 360;
    out = {lat: p.lat, lng: p.lng, heading: Math.round(heading), dist: Math.round(best.d), road: best.name};
  }
  cache.set(key, out);
  return out;
}
const url = (lat, lng, h) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${(+lat).toFixed(6)},${(+lng).toFixed(6)}${h != null ? '&heading=' + h : ''}&pitch=0&fov=90`;
const distTxt = d => d < 1000 ? d + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km';
// fill a link: opens Street View on the site at once, then on the nearest road once found
window.streetView = async function(a, lat, lng, isCurrent){
  if (!a) return;
  const t = a.querySelector('.nl-btn__t') || a;
  a.href = url(lat, lng);
  t.textContent = 'Street View · recherche de la route';
  try{
    const r = await find(lat, lng);
    if (isCurrent && !isCurrent()) return;
    if (!r){ t.textContent = 'Street View · aucune route à 4 km'; return; }
    a.href = r.dist < 15 ? url(lat, lng) : url(r.lat, r.lng, r.heading);
    t.textContent = r.dist < 15 ? 'Street View · sur place' : `Street View · route à ${distTxt(r.dist)}`;
    a.title = r.road ? `Depuis ${r.road}, tourné vers le site` : 'Depuis la route la plus proche, tourné vers le site';
  }catch(e){ if (!isCurrent || isCurrent()) t.textContent = 'Street View · sur place'; }
};
}

/* Approach: nearest drivable road + nearest car parks (OpenStreetMap), Street View facing the site, GPS formats */
{
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const cache = new Map();
const rad = Math.PI / 180;
const proj = (o, p) => ({x: (p.lng - o.lng) * 111320 * Math.cos(o.lat * rad), y: (p.lat - o.lat) * 110540});
const unproj = (o, q) => ({lat: o.lat + q.y / 110540, lng: o.lng + q.x / (111320 * Math.cos(o.lat * rad))});
function closestOnSeg(a, b){
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / l)) : 0;
  return {x: a.x + t * dx, y: a.y + t * dy};
}
async function query(q){
  const ctrls = MIRRORS.map(() => new AbortController());
  return Promise.any(MIRRORS.map(async (u, i) => {
    const tm = setTimeout(() => ctrls[i].abort(), 18000);
    const res = await fetch(u, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'content-type':'application/x-www-form-urlencoded'}, signal: ctrls[i].signal}).finally(() => clearTimeout(tm));
    if (!res.ok) throw new Error(res.status);
    const j = await res.json();
    if (!j.elements) throw new Error('empty');
    ctrls.forEach((c, k) => k !== i && c.abort());
    return j.elements;
  }));
}
const retry = q => query(q);
async function viaOverpass(o){
  let road = null, parks = [];
  for (const r of [400, 4000]){
    // bounding boxes are much faster than around: on busy public servers
    const bb = m => { const a = unproj(o, {x:-m, y:-m}), b = unproj(o, {x:m, y:m}); return `${a.lat.toFixed(5)},${a.lng.toFixed(5)},${b.lat.toFixed(5)},${b.lng.toFixed(5)}`; };
    const els = await retry(`[out:json][timeout:20];way[highway~"^(${ROADS})$"](${bb(r)});out geom;` + (r === 400 ? `nwr[amenity=parking](${bb(3000)});out center tags 60;` : ''));
    for (const w of els){
      if (w.tags?.amenity === 'parking'){
        const p = {lat: w.lat ?? w.center?.lat, lng: w.lon ?? w.center?.lon};
        if (p.lat != null){ const q = proj(o, p); parks.push({...p, name: w.tags.name || '', access: w.tags.access || '', fee: w.tags.fee || '', d: Math.round(Math.hypot(q.x, q.y))}); }
        continue;
      }
      const pts = (w.geometry || []).map(p => proj(o, {lat: p.lat, lng: p.lon}));
      const pen = w.tags?.highway === 'service' ? 1.6 : 1; // service roads are rarely covered by Street View
      for (let i = 1; i < pts.length; i++){
        const c = closestOnSeg(pts[i - 1], pts[i]), d = Math.hypot(c.x, c.y);
        if (!road || d * pen < road.score) road = {score: d * pen, d, c, name: w.tags?.name || w.tags?.ref || ''};
      }
    }
    if (road) break;
  }
  if (road){ const p = unproj(o, road.c); road = {lat: p.lat, lng: p.lng, heading: Math.round((Math.atan2(-road.c.x, -road.c.y) / rad + 360) % 360), dist: Math.round(road.d), name: road.name}; }
  parks = parks.filter(p => !/^(private|no|customers)$/.test(p.access)).sort((a, b) => a.d - b.d).slice(0, 3);
  return {road, parks};
}
// Fallback when every Overpass server is full: Nominatim (nearest street + car parks by name search)
async function viaNominatim(o){
  const N = 'https://nominatim.openstreetmap.org/';
  const a = unproj(o, {x:-3000, y:-3000}), b = unproj(o, {x:3000, y:3000});
  const [rev, pk] = await Promise.all([
    fetch(`${N}reverse?format=jsonv2&lat=${o.lat}&lon=${o.lng}&zoom=17&layer=address&polygon_geojson=1`).then(r => r.json()).catch(() => null),
    new Promise(z => setTimeout(z, 1100)).then(() => fetch(`${N}search?format=jsonv2&q=parking&viewbox=${a.lng},${b.lat},${b.lng},${a.lat}&bounded=1&limit=20`).then(r => r.json())).catch(() => [])
  ]);
  let road = null;
  const g = rev?.geojson;
  if (rev?.category === 'highway' && new RegExp(`^(${ROADS})$`).test(rev.type) && g && /LineString/.test(g.type)){
    const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
    for (const line of lines){ const pts = line.map(([x, y]) => proj(o, {lat: y, lng: x}));
      for (let i = 1; i < pts.length; i++){ const c = closestOnSeg(pts[i - 1], pts[i]), d = Math.hypot(c.x, c.y); if (!road || d < road.d) road = {d, c, name: rev.name || ''}; } }
    if (road){ const p = unproj(o, road.c); road = {lat: p.lat, lng: p.lng, heading: Math.round((Math.atan2(-road.c.x, -road.c.y) / rad + 360) % 360), dist: Math.round(road.d), name: road.name}; }
  }
  const parks = (Array.isArray(pk) ? pk : []).filter(p => p.type === 'parking' || /parking/i.test(p.category + p.type)).map(p => { const q = proj(o, {lat: +p.lat, lng: +p.lon}); return {lat: +p.lat, lng: +p.lon, name: p.name || '', access: '', fee: '', d: Math.round(Math.hypot(q.x, q.y))}; }).sort((x, y) => x.d - y.d).slice(0, 3);
  return {road, parks, approx: true};
}
async function approach(lat, lng){
  const o = {lat: +lat, lng: +lng}, key = o.lat.toFixed(4) + ',' + o.lng.toFixed(4);
  if (cache.has(key)) return cache.get(key);
  let out;
  try{ out = await viaOverpass(o); }catch(e){ out = await viaNominatim(o); }
  if (out.road || out.parks.length) cache.set(key, out);
  return out;
}
const sv = (lat, lng, h) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${(+lat).toFixed(6)},${(+lng).toFixed(6)}${h != null ? '&heading=' + h : ''}&pitch=0&fov=90`;
const drive = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${(+lat).toFixed(6)},${(+lng).toFixed(6)}&travelmode=driving`;
const dist = d => d < 1000 ? d + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dms = (v, pos, neg) => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = ((a - d - m / 60) * 3600).toFixed(1); return `${d}°${String(m).padStart(2, '0')}'${s.padStart(4, '0')}"${v >= 0 ? pos : neg}`; };
// French national inventory of underground cavities (BRGM / Géorisques): natural caves, mines, underground quarries, civil and military works
const gcache = new Map();
async function cavites(lat, lng, radius){
  const key = `${(+lat).toFixed(3)},${(+lng).toFixed(3)},${radius}`;
  if (gcache.has(key)) return gcache.get(key);
  const out = [];
  for (let page = 1; page <= 4; page++){
    const r = await fetch(`https://georisques.gouv.fr/api/v1/cavites?latlon=${(+lng).toFixed(5)},${(+lat).toFixed(5)}&rayon=${Math.round(radius)}&page_size=500&page=${page}`);
    if (!r.ok) break;
    const j = await r.json();
    out.push(...(j.data || []));
    if (!j.total_pages || page >= j.total_pages) break;
  }
  gcache.set(key, out);
  return out;
}
const nice = n => String(n || '').replace(/(^|[\s'-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
window.geo = {
  cavites, nice,
  dms: (lat, lng) => `${dms(+lat, 'N', 'S')} ${dms(+lng, 'E', 'O')}`,
  dist, drive, sv,
  apple: (lat, lng, name) => `https://maps.apple.com/?ll=${(+lat).toFixed(6)},${(+lng).toFixed(6)}&q=${encodeURIComponent(name || 'Point')}`,
  gmaps: (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${(+lat).toFixed(6)},${(+lng).toFixed(6)}`,
  ign: (lat, lng) => `https://www.geoportail.gouv.fr/carte?c=${(+lng).toFixed(6)},${(+lat).toFixed(6)}&z=16&l0=GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN25TOUR::GEOPORTAIL:OGC:WMTS(1)&permalink=yes`,
};
// Fill the start-point box, the drive button and the Street View button of a sheet
window.approachUI = async function({box, driveA, svA, lat, lng, isCurrent, onFound}){
  const set = (a, href, text) => { if (!a) return; a.href = href; const t = a.querySelector('.nl-btn__t'); if (t && text) t.textContent = text; };
  set(svA, sv(lat, lng), 'Street View · recherche');
  if (box) box.innerHTML = '<p class="lab mut">Recherche du parking et de la route les plus proches</p>';
  let r;
  try{ r = await approach(lat, lng); }catch(e){ r = null; }
  if (isCurrent && !isCurrent()) return;
  if (!r){ if (box) box.innerHTML = '<p class="lab mut">OpenStreetMap ne répond pas. Rouvre la fiche plus tard pour voir le parking.</p>'; set(svA, sv(lat, lng), 'Street View · sur place'); return; }
  const {road, parks} = r, park = parks[0];
  if (road) set(svA, road.dist < 15 ? sv(lat, lng) : sv(road.lat, road.lng, road.heading), road.dist < 15 ? 'Street View · sur place' : `Street View · route à ${dist(road.dist)}`);
  else set(svA, sv(lat, lng), 'Street View · aucune route à 4 km');
  const target = park && (!road || park.d < road.dist + 1500) ? park : road;
  if (target) set(driveA, drive(target.lat, target.lng), target === park ? 'En voiture jusqu’au parking' : 'En voiture jusqu’à la route');
  if (box){
    const rows = [];
    parks.forEach((p, i) => rows.push(`<div class="st"><span class="lab mut">${i ? 'Autre parking' : 'Parking le plus proche'}</span><b>${esc(p.name || 'Parking sans nom')}</b><span class="lab soft">${dist(p.d)} à vol d’oiseau${p.fee === 'yes' ? ' · payant' : ''} · <a href="${drive(p.lat, p.lng)}" target="_blank" rel="noopener">y aller</a> · <a href="${sv(p.lat, p.lng)}" target="_blank" rel="noopener">Street View</a></span></div>`));
    if (road) rows.push(`<div class="st"><span class="lab mut">Route carrossable la plus proche</span><b>${esc(road.name || 'Route sans nom')}</b><span class="lab soft">${dist(road.dist)} à vol d’oiseau · <a href="${drive(road.lat, road.lng)}" target="_blank" rel="noopener">y aller</a></span></div>`);
    box.innerHTML = rows.join('') || '<p class="lab mut">Aucun parking ni route carrossable à 4 km.</p>';
  }
  onFound?.(r);
};
}

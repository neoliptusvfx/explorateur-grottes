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
    const els = await retry(`[out:json][timeout:20];way[highway~"^(${ROADS})$"](${bb(r)});out geom;`);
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
    Promise.resolve([])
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

  let r;
  try{ r = await approach(lat, lng); }catch(e){ r = null; }
  if (isCurrent && !isCurrent()) return;
  if (!r){ if (box) box.innerHTML = ''; set(svA, sv(lat, lng), 'Street View · sur place'); return; }
  const {road, parks} = r, park = parks[0];
  if (road) set(svA, road.dist < 15 ? sv(lat, lng) : sv(road.lat, road.lng, road.heading), road.dist < 15 ? 'Street View · sur place' : `Street View · route à ${dist(road.dist)}`);
  else set(svA, sv(lat, lng), 'Street View · aucune route à 4 km');
  if (box) box.innerHTML = '';
};
}
/* Deep search on one place: open sources queried live, targeted web searches, and a full research prompt for Claude */
{
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const strip = s => String(s || '').replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
const link = (href, t) => `<a href="${esc(href)}" target="_blank" rel="noopener">${t}</a>`;
const WP = 'https://fr.wikipedia.org/w/api.php?format=json&origin=*&';
window.deepSearch = async function(el, {name, place, kind, kw, lat, lng, caves}){
  const q = `"${name}"`, qp = `${q} ${place || ''}`.trim();
  const g = s => 'https://www.google.com/search?q=' + encodeURIComponent(s);
  const prompt = `Fais une recherche approfondie sur ${kind} « ${name} »${place ? ` (${place})` : ''}, coordonnées GPS ${(+lat).toFixed(6)}, ${(+lng).toFixed(6)}. Je prépare une sortie d’exploration. Je veux : 1) l’accès exact (où se garer, sentier, temps de marche, repères) ; 2) l’état actuel et l’accessibilité (fermeture, interdiction, propriété, saison) ; 3) l’histoire ; 4) les dangers et le matériel nécessaire ; 5) les topos, plans ou documents ; 6) des récits et photos récents (forums, blogs, réseaux sociaux). Cite toutes les sources avec leurs liens et signale ce qui est incertain.`;
  el.innerHTML = `<section class="sec deep" id="s-deep"><h2><span class="lab">↗</span>Recherche approfondie</h2>
    <a class="nl-btn nl-btn--block nl-btn--main" href="https://claude.ai/new?q=${encodeURIComponent(prompt)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">AI</span><span class="nl-btn__t">Recherche complète avec Claude</span><span class="nl-btn__ar"><i>→</i></span></a>
    <p class="lab mut" style="margin:8px 0 0">Ouvre Claude avec une demande prête : accès, état, histoire, dangers, topos, récits, sources.</p>
    <h3 class="lab mut gh">Recherches web ciblées</h3>
    <div class="links" style="margin:8px 0 0">${link(g(qp), 'Web')}${link(g(qp) + '&tbm=isch', 'Images')}${link('https://www.youtube.com/results?search_query=' + encodeURIComponent(`${name} ${kw || ''}`), 'Vidéos')}${link(g(`${q} filetype:pdf`), 'PDF et topos')}${link(g(`${q} (forum OR blog OR récit OR sortie OR "compte rendu")`), 'Récits et forums')}${link(g(`${q} ${kw || ''} accès parking`), 'Accès')}${link(g(`${q} (interdit OR fermé OR arrêté OR danger)`), 'Interdictions')}</div>
    <div id="dsRes"><p class="lab mut" style="margin-top:20px">Interrogation des sources ouvertes</p></div></section>`;
  el.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
  const box = el.querySelector('#dsRes');
  const parts = [];
  const add = () => { box.innerHTML = parts.join('') || '<p class="lab mut" style="margin-top:20px">Rien trouvé dans les sources ouvertes. Utilise les recherches ci-dessus ou Claude.</p>'; };
  const block = (title, rows) => rows.length ? `<h3 class="lab mut gh">${title}</h3>${rows.join('')}` : '';
  const card = (t, meta, body, href) => `<div class="card"><h3>${href ? link(href, esc(t)) : esc(t)}</h3>${meta ? `<div class="meta">${esc(meta)}</div>` : ''}${body ? `<div class="body">${esc(body)}</div>` : ''}</div>`;
  await Promise.allSettled([
    fetch(WP + 'action=query&list=search&srlimit=6&srsearch=' + encodeURIComponent(q)).then(r => r.json()).then(j => {
      parts.push(block('Wikipédia · articles qui citent ce nom', (j.query?.search || []).map(x => card(x.title, `${x.wordcount} mots`, strip(x.snippet) + '…', 'https://fr.wikipedia.org/wiki/' + encodeURIComponent(x.title.replace(/ /g, '_'))))));
    }),
    fetch(WP + `action=query&list=geosearch&gsradius=3000&gslimit=8&gscoord=${lat}|${lng}`).then(r => r.json()).then(j => {
      parts.push(block('Wikipédia · articles à moins de 3 km', (j.query?.geosearch || []).map(x => card(x.title, `${Math.round(x.dist)} m`, '', 'https://fr.wikipedia.org/wiki/' + encodeURIComponent(x.title.replace(/ /g, '_'))))));
    }),
    caves ? fetch('https://api.grottocenter.org/api/v1/advanced-search', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({query: name, entity:'entrances', size:8})}).then(r => r.json()).then(j => {
      parts.push(block('Grottocenter · entrées au même nom', (j.results || []).map(x => card(x.name, [x.city, x.cave?.depth && '−' + x.cave.depth + ' m', x.cave?.length && x.cave.length + ' m de long'].filter(Boolean).join(' · '), '', './?cave=' + x.id))));
    }) : null,
    fetch('https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&list=search&srnamespace=6&srlimit=1&srsearch=' + encodeURIComponent(q)).then(r => r.json()).then(j => {
      const n = j.query?.searchinfo?.totalhits || 0;
      if (n) parts.push(block('Wikimedia Commons', [card(`${n} fichier${n > 1 ? 's' : ''} citant ce nom`, '', '', 'https://commons.wikimedia.org/w/index.php?ns6=1&search=' + encodeURIComponent(q))]));
    }),
  ].filter(Boolean));
  add();
};
}
/* Loading gauge: one line per source (waiting, done, failed), a bar, and a clear "all loaded" state */
{
let el, st = {}, t0 = 0, tick, gen = 0;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function draw(){
  if (!el) return;
  const names = Object.keys(st), done = names.filter(n => st[n].s !== 'wait').length, all = done === names.length;
  const sec = Math.round((Date.now() - t0) / 1000);
  el.className = 'ld' + (all ? ' ok' : '');
  el.innerHTML = `<div class="ldh lab"><b>${all ? 'Tout est chargé' : `Chargement ${done}/${names.length}`}</b><span class="mut">${all ? '' : sec + ' s'}</span></div>
    <div class="ldb"><i style="width:${names.length ? Math.max(6, done / names.length * 100) : 0}%"></i></div>
    <ul class="lab">${names.map(n => `<li class="${st[n].s}"><span>${st[n].s === 'wait' ? '…' : st[n].s === 'ok' ? '✓' : '✕'}</span>${esc(n)}<em>${esc(st[n].note || (st[n].s === 'wait' ? 'en cours' : ''))}</em></li>`).join('')}</ul>`;
  if (all){ clearInterval(tick); const g = gen; setTimeout(() => { if (g === gen && el) el.classList.add('fade'); }, 4000); }
}
window.loader = {
  start(names){
    el = el || Object.assign(document.createElement('div'), {className: 'ld'});
    if (!el.isConnected) document.getElementById('map').appendChild(el);
    gen++; st = {}; t0 = Date.now(); names.forEach(n => st[n] = {s: 'wait'});
    clearInterval(tick); tick = setInterval(draw, 1000); draw();
  },
  done(name, ok = true, note = ''){ if (!st[name]) return; st[name] = {s: ok ? 'ok' : 'ko', note}; draw(); },
  wrap(name, p, note){ return p.then(v => { this.done(name, true, typeof note === 'function' ? note(v) : note); return v; }, e => { if (e?.name !== 'AbortError') this.done(name, false, 'indisponible'); throw e; }); },
  hide(){ gen++; clearInterval(tick); if (el) el.classList.add('fade'); },
};
}
/* Refresh button on the map: drops what is in memory for the area and reloads every source */
window.refreshControl = function(map, fn){
  const C = L.Control.extend({options:{position:'topright'}, onAdd(){
    const b = L.DomUtil.create('button', 'rfb lab');
    b.type = 'button'; b.title = 'Actualiser la carte'; b.innerHTML = '↻ <span>Actualiser</span>';
    L.DomEvent.disableClickPropagation(b);
    b.addEventListener('click', () => { b.classList.add('spin'); setTimeout(() => b.classList.remove('spin'), 900); fn(); });
    return b; }});
  new C().addTo(map);
};

// Keep the same map view when switching tabs (Tout / Grottes / Urbex / Mines)
window.sharedView = (() => {
  const m = location.hash.match(/^#@(-?[\d.]+),(-?[\d.]+),(\d+)/);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return {c:[+m[1], +m[2]], z:+m[3]};
})();
window.linkView = map => {
  document.querySelectorAll('nav.mode a').forEach(a => a.addEventListener('click', () => {
    const c = map.getCenter();
    a.href = a.getAttribute('href').split('#')[0] + '#@' + c.lat.toFixed(5) + ',' + c.lng.toFixed(5) + ',' + map.getZoom();
  }));
};

// ---------- Fast markers: everything on one canvas, updated in place ----------
// Spot marker = small labelled plate drawn on the canvas (was one DOM element per spot)
L.CodeMarker = L.CircleMarker.extend({
  options: {radius: 12, code: '··', bg: '#050506', fg: '#ececee', bd: '#ececee', bw: 1, s: 1},
  _updatePath(){
    const R = this._renderer; if (!R._drawing || this._empty()) return;
    const c = R._ctx, p = this._point, o = this.options, w = 24 * o.s, h = 18 * o.s;
    c.fillStyle = o.bg; c.fillRect(p.x - w / 2, p.y - h / 2, w, h);
    c.lineWidth = o.bw; c.strokeStyle = o.bd; c.strokeRect(p.x - w / 2 + o.bw / 2, p.y - h / 2 + o.bw / 2, w - o.bw, h - o.bw);
    c.fillStyle = o.fg; c.font = `700 ${Math.round(10 * o.s)}px "JetBrains Mono", ui-monospace, monospace`;
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(o.code, p.x, p.y + .5);
  }
});
// Diff the visible items against what is drawn: add new ones, restyle changed ones, drop the rest
window.syncMarkers = (layer, cache, items, make) => {
  const seen = new Set(), front = [];
  for (const it of items){
    seen.add(it.id);
    const c = cache.get(it.id);
    if (!c){ const m = make(it); layer.addLayer(m); cache.set(it.id, {m, key: it.key}); if (it.top) front.push(m); }
    else if (c.key !== it.key){ if (it.opts.radius) c.m.setRadius(it.opts.radius); c.m.setStyle(it.opts); c.key = it.key; if (it.top) front.push(c.m); }
  }
  for (const [id, c] of cache) if (!seen.has(id)){ layer.removeLayer(c.m); cache.delete(id); }
  front.forEach(m => m.bringToFront());
};
// Run fn at most once per frame
window.perFrame = fn => { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(); }); }; };
// Smoother pan/zoom: keep more tiles around, don't fetch tiles mid-zoom
L.TileLayer.mergeOptions({keepBuffer: 4, updateWhenZooming: false});

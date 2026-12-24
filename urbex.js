/* Urbex Index · abandoned places from OpenStreetMap (Overpass) + Wikidata, photos from Wikimedia */
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = {
  get(k, d){ try{ return JSON.parse(localStorage.getItem(k)) ?? d }catch(e){ return d } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }
};
const MINES = window.MODE === 'mines', SPOTS = window.MODE === 'spots';
const M = SPOTS ? {k:'sp-', name:'Index Spots', web:'', gpx:'saved-spots.gpx'} : MINES ? {k:'mn-', name:'Index Mines', web:' mine', gpx:'saved-mines.gpx'} : {k:'ux-', name:'Urbex Index', web:' urbex', gpx:'saved-urbex.gpx'};
const mobile = () => matchMedia('(max-width:820px)').matches;
const km = (a, b) => { const t = Math.PI/180, dl = (b.lat-a.lat)*t, dn = (b.lng-a.lng)*t;
  const x = Math.sin(dl/2)**2 + Math.cos(a.lat*t)*Math.cos(b.lat*t)*Math.sin(dn/2)**2; return 12742*Math.asin(Math.sqrt(x)); };
const kmTxt = d => (d < 1 ? Math.round(d * 1000) + ' m' : (d < 10 ? d.toFixed(1).replace('.', ',') : Math.round(d)) + ' km');

// ---------- Map ----------
const ign = l => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${l}&STYLE=normal&FORMAT=${l.includes('ORTHO')?'image/jpeg':'image/png'}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const topoUrl = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
const base = {
  'Topo': L.tileLayer(topoUrl, {maxZoom:17, attribution:'© OpenStreetMap, SRTM, OpenTopoMap', mode:''}),
  'Plan': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'© OpenStreetMap', mode:''}),
  'Carte IGN': L.tileLayer(ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), {maxZoom:19, attribution:'© IGN', mode:''}),
  'Photo aérienne IGN': L.tileLayer(ign('ORTHOIMAGERY.ORTHOPHOTOS'), {maxZoom:19, attribution:'© IGN', mode:''}),
  'Satellite': L.layerGroup([L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom:19, attribution:'© Esri'}), L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {maxZoom:19})]),
  'IGN nuit': L.tileLayer(ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), {maxZoom:19, attribution:'© IGN', mode:'night'}),
};
const view = window.sharedView || store.get(M.k + 'view', {c:[45.19, 5.72], z:13});
const layerName = store.get(M.k + 'layer2', 'Satellite');
const coarse = matchMedia('(pointer:coarse)').matches;
const map = L.map('map', {renderer:L.canvas({padding:.5, tolerance: coarse ? 14 : 5}), center:view.c, zoom:view.z, zoomControl:!mobile(), tap:false, layers:[base[layerName] || base['Satellite']]});
const setMode = l => { const el = $('map'); el.classList.remove('night','mono'); if (l.options.mode) el.classList.add(l.options.mode); };
setMode(base[layerName] || base['Satellite']);
linkView(map);
map.on('baselayerchange', e => { setMode(e.layer); store.set(M.k + 'layer2', e.name); });
L.control.layers(base, null, {position:'topright'}).addTo(map);
L.control.scale({imperial:false, position:'bottomright'}).addTo(map);
const layer = L.layerGroup().addTo(map);
let current = null;

const all = new Map();
let favs = store.get(M.k + 'fav', {});
const imgCache = store.get(M.k + 'img2', {});
const saveImg = () => { const k = Object.keys(imgCache); if (k.length > 1500) k.slice(0, 500).forEach(x => delete imgCache[x]); store.set(M.k + 'img2', imgCache); };

// ---------- Categories ----------
const CATS_UX = [
  ['military', 'Militaire', /military|bunker|blockhaus|historic=fort|=battery|=barracks|casemate|caserne|militaire|batterie/],
  ['hospital', 'Hôpital', /hospital|clinic|sanatorium|nursing_home|preventorium|asylum|psychiatr|hôpital|hopital|clinique/],
  ['religious', 'Religieux', /place_of_worship|church|chapel|monastery|convent|cathedral|abbey|religion=|église|eglise|chapelle|couvent|abbaye|monastère|prieuré/],
  ['school', 'École', /school|college|university|kindergarten|école|ecole|collège|lycée/],
  ['under', 'Souterrain', /ouvrage civil|souterrain|aqueduc|cave=cellar/],
  ['railway', 'Ferroviaire', /railway|station|=train|tunnel|gare|ferroviaire|halte/],
  ['mine', 'Mine', /adit|mineshaft|=mine|quarry|mining|carrière|minière|mine /],
  ['castle', 'Château', /castle|chateau|château|manor|=fort|tower|château|manoir|fortification/],
  ['leisure', 'Loisirs', /hotel|tourism|cinema|theatre|swimming|casino|restaurant|=bar|=pub|=cafe|leisure|ski|attraction|camp_site|hôtel|cinéma|théâtre|piscine|casino|tremplin/],
  ['industrial', 'Industriel', /industrial|factory|works|=mill|watermill|power|plant|brownfield|man_made|warehouse|depot|silo|kiln|hydro|dam|usine|centrale|moulin|industriel|barrage|filature/],
  ['house', 'Maison', /house|residential|farm|barn|apartments|villa|detached|cabin|hut|shed|building=yes|village|ghost town|maison|ferme|village|hameau/],
  ['ruins', 'Ruines', /ruin/],
];
const CATS_MN = [
  ['shaft', 'Puits', /mineshaft|mine_shaft|puits/],
  ['adit', 'Galerie', /adit|mine_adit|galerie|tunnel/],
  ['quarry', 'Carrière', /quarry|carri[eè]re|ardoisi[eè]re|marbri[eè]re/],
  ['visit', 'Visitable', /tourism|museum|attraction|mus[ée]e|visite/],
  ['mine', 'Mine', /mine|mining|mini[eè]re|houill|charbon|plomb|argent|fer |cuivre|uranium|or |exploitation/],
];
const CATS = MINES ? CATS_MN : CATS_UX;
const catOf = s => (CATS.find(c => c[2].test(s)) || ['other', 'Autre'])[0];
const catName = k => SPOTS ? (SP.find(c => c[0] === k) || [, 'Autre'])[1] : (CATS.find(c => c[0] === k) || [, 'Autre'])[1];

// ---------- Data: OpenStreetMap ----------
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const QPARTS_UX = ['["building"="ruins"]', '["historic"="ruins"]', '["abandoned:building"]', '["disused:building"]', '["building"]["abandoned"="yes"]', '["building"]["disused"="yes"]',
  '["abandoned:amenity"]', '["disused:amenity"~"^(hospital|clinic|school|college|university|prison|place_of_worship|theatre|cinema|sanatorium|nursing_home|swimming_pool|townhall|courthouse|casino|fire_station|monastery)$"]',
  '["abandoned:man_made"]', '["abandoned:tourism"]', '["disused:tourism"]', '["abandoned:landuse"]', '["landuse"="brownfield"]',
  '["abandoned:railway"="station"]', '["disused:railway"="station"]', '["military"="bunker"]', '["building"="bunker"]', '["man_made"~"^(adit|mineshaft)$"]',
  '["abandoned:military"]', '["disused:military"]'];
const QPARTS_MN = ['["man_made"~"^(adit|mineshaft)$"]', '["historic"~"^(mine|mine_shaft|mine_adit|mining)$"]', '["disused:man_made"~"^(adit|mineshaft)$"]', '["abandoned:man_made"~"^(adit|mineshaft)$"]',
  '["abandoned:landuse"="quarry"]', '["disused:landuse"="quarry"]', '["landuse"="quarry"]["disused"="yes"]', '["landuse"="quarry"]["abandoned"="yes"]', '["historic"="quarry"]', '["tourism"]["historic"~"mine"]', '["natural"="cave_entrance"]["cave"~"mine|artificial"]'];
const QPARTS = MINES ? QPARTS_MN : QPARTS_UX;
// Spots: every kind of place worth a trip, each a toggle (key, name, map code, on by default, Overpass parts, test on tags)
const AB = s => /abandoned|disused|ruin/.test(s);
const SP = [
  ['cave', 'Grottes', 'GR', 1, [], () => false],
  ['waterfall', 'Cascades', 'CA', 1, ['["waterway"="waterfall"]'], s => /waterway=waterfall/.test(s)],
  ['river', 'Rivières et baignades', 'RI', 1, ['["leisure"="swimming_area"]', '["natural"="beach"]["name"]', '["waterway"="rapids"]'], s => /swimming_area|natural=beach|waterway=rapids/.test(s)],
  ['view', 'Points de vue', 'VU', 1, ['["tourism"="viewpoint"]', '["man_made"="tower"]["tower:type"="observation"]'], s => /viewpoint|tower:type=observation/.test(s)],
  ['hut', 'Cabanes abandonnées', 'CB', 1, ['["building"~"^(hut|cabin|barn|farm_auxiliary)$"]["abandoned"="yes"]', '["abandoned:building"~"^(hut|cabin|barn|house|farm|farm_auxiliary)$"]', '["disused:building"~"^(hut|cabin|barn)$"]', '["historic"="ruins"]["ruins"~"hut|cabin|barn|farm|house|shepherd|chalet"]', '["building"="ruins"]["ruins"~"hut|cabin|barn|farm|house|chalet"]'], s => AB(s) && /hut|cabin|barn|chalet|shepherd|farm|house/.test(s)],
  ['refuge', 'Refuges non gardés', 'RF', 1, ['["tourism"="wilderness_hut"]', '["amenity"="shelter"]["shelter_type"="basic_hut"]'], s => /wilderness_hut|shelter_type=basic_hut/.test(s)],
  ['mine', 'Mines', 'MI', 1, QPARTS_MN, s => /adit|mineshaft|mine|quarry/.test(s)],
  ['urbex', 'Urbex', 'UX', 1, QPARTS_UX, s => true],
  ['spring', 'Sources', 'SO', 0, ['["natural"="spring"]'], s => /natural=spring/.test(s)],
  ['lake', 'Lacs', 'LA', 0, ['["natural"="water"]["water"~"^(lake|pond|reservoir)$"]["name"]'], s => /natural=water/.test(s)],
  ['gorge', 'Gorges', 'GO', 0, ['["natural"="gorge"]', '["natural"="valley"]["name"~"[Gg]orges?"]'], s => /natural=(gorge|valley)/.test(s)],
  ['arch', 'Arches naturelles', 'AR', 0, ['["natural"="arch"]'], s => /natural=arch/.test(s)],
  ['peak', 'Sommets', 'PI', 0, ['["natural"="peak"]["name"]'], s => /natural=peak/.test(s)],
  ['megalith', 'Mégalithes', 'ME', 0, ['["historic"="megalith"]', '["historic"="archaeological_site"]["site_type"="megalith"]'], s => /megalith/.test(s)],
  ['tree', 'Arbres remarquables', 'AB', 0, ['["natural"="tree"]["name"]', '["natural"="tree"]["denotation"="natural_monument"]'], s => /natural=tree/.test(s)],
  ['chapel', 'Chapelles isolées', 'CH', 0, ['["building"="chapel"]["name"]'], s => /building=chapel/.test(s)],
  ['bivouac', 'Bivouacs', 'BI', 0, ['["tourism"="camp_site"]["camp_site"~"basic|bivouac"]', '["tourism"="camp_site"]["backcountry"="yes"]'], s => /camp_site/.test(s)],
];
const ORDER = ['refuge', 'hut', 'waterfall', 'river', 'view', 'spring', 'lake', 'gorge', 'arch', 'peak', 'megalith', 'tree', 'chapel', 'bivouac', 'mine', 'urbex'];
let on = new Set(store.get(M.k + 'on', SP.filter(c => c[3]).map(c => c[0])));
const spotCat = sig => ORDER.find(k => on.has(k) && SP.find(c => c[0] === k)[5](sig)) || ORDER.find(k => SP.find(c => c[0] === k)[5](sig));
const qparts = () => SPOTS ? [...new Set(SP.filter(c => on.has(c[0])).flatMap(c => c[4]))] : QPARTS;
const SKIP = /^(name|source|note|fixme|check_date|survey|wikipedia|wikidata|image|wikimedia_commons|addr:|ref:|start_date|end_date|description|website|url|heritage|alt_name|old_name|contact)/;
async function overpass(b, signal){
  const bb = `${b.getSouth().toFixed(5)},${b.getWest().toFixed(5)},${b.getNorth().toFixed(5)},${b.getEast().toFixed(5)}`;
  const q = `[out:json][timeout:60][bbox:${bb}];(${qparts().map(p => `nwr${p};`).join('')});out center tags 2500;`;
  // race the mirrors: first one that answers wins, the others are cancelled
  const ctrls = OVERPASS.map(() => new AbortController());
  signal?.addEventListener('abort', () => ctrls.forEach(c => c.abort()));
  const one = async (u, i) => {
    if (signal?.aborted || ctrls[i].signal.aborted) throw new DOMException('', 'AbortError');
    const tm = setTimeout(() => ctrls[i].abort(), 60000);
    const r = await fetch(u, {method:'POST', body:'data=' + encodeURIComponent(q), headers:{'content-type':'application/x-www-form-urlencoded'}, signal: ctrls[i].signal}).finally(() => clearTimeout(tm));
    if (!r.ok) throw new Error('OSM ' + r.status);
    const j = await r.json();
    if (!j.elements) throw new Error('OSM empty');
    ctrls.forEach((c, k) => k !== i && c.abort());
    return j.elements;
  };
  // public servers are often full: retry twice before giving up
  for (let tryN = 0; ; tryN++){
    try{ return await Promise.any(OVERPASS.map(one)); }
    catch(e){ if (signal?.aborted) throw new DOMException('', 'AbortError'); if (tryN >= 2) throw new Error('OpenStreetMap ne répond pas'); }
    ctrls.forEach((c, k) => ctrls[k] = new AbortController());
    await new Promise(r => setTimeout(r, 5000));
  }
}
const statusOf = t => MINES ? (t.tourism || /museum|attraction/.test(t.tourism || '') ? 'Visitable' : Object.keys(t).some(k => k.startsWith('abandoned')) || t.abandoned === 'yes' ? 'Abandonnée' : Object.keys(t).some(k => k.startsWith('disused')) || t.disused === 'yes' ? 'Désaffectée' : t.historic ? 'Historique' : '') : t.historic === 'ruins' || t.building === 'ruins' || t.ruins === 'yes' ? 'En ruine'
  : Object.keys(t).some(k => k.startsWith('abandoned')) || t.abandoned === 'yes' ? 'Abandonné'
  : Object.keys(t).some(k => k.startsWith('disused')) || t.disused === 'yes' ? 'Désaffecté'
  : t.landuse === 'brownfield' ? 'Friche' : t.military === 'bunker' || t.building === 'bunker' ? 'Bunker' : '';
function fromOsm(el){
  const t = el.tags || {}, lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
  if (lat == null) return null;
  const sig = Object.entries(t).filter(([k]) => !SKIP.test(k)).map(([k, v]) => k + '=' + v).join(' ').toLowerCase();
  const name = t.name || t['abandoned:name'] || t['disused:name'] || t.old_name || '';
  const file = /^File:/i.test(t.wikimedia_commons || '') ? t.wikimedia_commons.replace(/^File:/i, '') : '';
  return {id: el.type[0] + el.id, osm: el.type + '/' + el.id, name, lat, lng, tags:t, cat: SPOTS ? spotCat(sig) : catOf(sig + ' ' + name.toLowerCase()), status: statusOf(t),
    qid: /^Q\d+$/.test(t.wikidata || '') ? t.wikidata : '', wp: t.wikipedia || '', file, src:'OSM'};
}

// ---------- Data: Wikidata ----------
const WD = 'https://query.wikidata.org/sparql?format=json&query=';
const wdBox = b => `SERVICE wikibase:box { ?item wdt:P625 ?coord. bd:serviceParam wikibase:cornerWest "Point(${b.getWest().toFixed(4)} ${b.getSouth().toFixed(4)})"^^geo:wktLiteral. bd:serviceParam wikibase:cornerEast "Point(${b.getEast().toFixed(4)} ${b.getNorth().toFixed(4)})"^^geo:wktLiteral. }`;
const STATES = {Q11639308:'Désaffecté', Q104664889:'Fermé définitivement', Q56557159:'En ruine', Q896586:'Friche'};
async function sparql(q){
  const r = await fetch(WD + encodeURIComponent(q));
  if (!r.ok) throw new Error('Wikidata ' + r.status);
  return (await r.json()).results?.bindings || [];
}
const qidOf = u => u?.split('/').pop();
const fileOf = u => u ? decodeURIComponent(u.split('/').pop()).replace(/_/g, ' ') : '';
async function wikidataBox(b){
  const rows = await sparql(`SELECT ?item ?itemLabel ?image ?cat ?coord ?state ?typeLabel ?article ?start ?end WHERE { ${wdBox(b)}
    ${MINES ? '?item wdt:P31/wdt:P279* ?ty. VALUES ?ty {wd:Q820477 wd:Q188040} OPTIONAL{?item wdt:P5817 ?state}' : '{ ?item wdt:P5817 ?state. VALUES ?state {wd:Q11639308 wd:Q104664889 wd:Q56557159 wd:Q896586} } UNION { ?item wdt:P31 ?ty. VALUES ?ty {wd:Q109607 wd:Q74047} }'}
    OPTIONAL{?item wdt:P18 ?image} OPTIONAL{?item wdt:P373 ?cat} OPTIONAL{?item wdt:P31 ?type}
    OPTIONAL{?item wdt:P571 ?start} OPTIONAL{?item wdt:P576 ?end} OPTIONAL{?item wdt:P3999 ?end}
    OPTIONAL{?article schema:about ?item; schema:isPartOf <https://fr.wikipedia.org/>}
    SERVICE wikibase:label {bd:serviceParam wikibase:language "fr,en".} } LIMIT 800`);
  const out = new Map();
  for (const r of rows){
    const qid = qidOf(r.item.value), pt = r.coord?.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    if (!pt) continue;
    const o = out.get(qid) || {id: qid, qid, name: r.itemLabel?.value || '', lat:+pt[2], lng:+pt[1], tags:{}, types:new Set(), src:'Wikidata'};
    if (r.typeLabel) o.types.add(r.typeLabel.value);
    if (r.image && !o.file) o.file = fileOf(r.image.value);
    if (r.cat) o.ccat = r.cat.value;
    if (r.state) o.status = STATES[qidOf(r.state.value)] || o.status;
    if (r.article && !o.wp) o.wp = 'fr:' + decodeURIComponent(r.article.value.split('/wiki/')[1] || '').replace(/_/g, ' ');
    if (r.start) o.start = r.start.value.slice(0, 4);
    if (r.end) o.end = r.end.value.slice(0, 4);
    out.set(qid, o);
  }
  return [...out.values()].map(o => { const ty = [...o.types].join(', ');
    return {...o, type: ty, status: o.status || (MINES ? '' : /ruine|ruin/i.test(ty) ? 'En ruine' : 'Abandonné'), cat: catOf((ty + ' ' + o.name).toLowerCase()), name: /^Q\d+$/.test(o.name) ? '' : o.name}; });
}

// ---------- Loading ----------
let loaded = null, timer, ctrl, loading = false;
async function load(){
  const b = map.getBounds(), c = map.getCenter();
  const area = (b.getNorth()-b.getSouth())*111 * (b.getEast()-b.getWest())*111*Math.cos(c.lat*Math.PI/180);
  store.set(M.k + 'view', {c:[c.lat, c.lng], z:map.getZoom()});
  if (area > 1500){ $('zoomMsg').hidden = false; loader.hide(); render(); return; }
  $('zoomMsg').hidden = true;
  if (loaded && loaded.contains(b)){ render(); return; }
  const useBrgm = !SPOTS || on.has('mine') || on.has('urbex'), useGc = SPOTS && on.has('cave'), sigQ = qparts().join();
  loader.start([useGc && 'Grottocenter', !SPOTS && 'Wikidata', useBrgm && 'Inventaire BRGM', (!SPOTS || sigQ) && 'OpenStreetMap'].filter(Boolean));
  const q = b.pad(.1);
  ctrl?.abort(); ctrl = new AbortController(); loading = true;
  $('hudCount').textContent = 'Chargement OpenStreetMap'; $('stat').textContent = 'Chargement';
  const t0 = Date.now(), tick = setInterval(() => { if (loading) $('hudCount').textContent = `Chargement OpenStreetMap ${Math.round((Date.now()-t0)/1000)} s`; }, 1000);
  const addWd = list => list.forEach(w => {
    const hit = [...all.values()].find(o => o.qid === w.qid && o.src === 'OSM');
    if (hit) all.set(hit.id, {...hit, file: hit.file || w.file, ccat: w.ccat, wp: hit.wp || w.wp, type: w.type, start: w.start, end: w.end, name: hit.name || w.name});
    else if (!all.has(w.id)) all.set(w.id, w);
  });
  const wdP = SPOTS ? Promise.resolve([]) : loader.wrap('Wikidata', wikidataBox(q), l => l.length + ' sites').then(l => { addWd(l); render(); return l; });
  // Spots: caves from Grottocenter
  if (useGc) loader.wrap('Grottocenter', fetch(`https://api.grottocenter.org/api/v1/geoloc/entrances?sw_lat=${q.getSouth().toFixed(5)}&sw_lng=${q.getWest().toFixed(5)}&ne_lat=${q.getNorth().toFixed(5)}&ne_lng=${q.getEast().toFixed(5)}`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }), l => (l || []).length + ' grottes').then(l => {
    (l || []).forEach(x => all.set('c' + x.id, {id: 'c' + x.id, gc: x.id, name: x.name, lat: +x.latitude, lng: +x.longitude, cat: 'cave', src: 'Grottocenter', status: x.depth ? '−' + x.depth + ' m' : '', depth: x.depth, length: x.length,
      tags: {commune: x.city || '', réseau: x.caveName || '', profondeur: x.depth ? x.depth + ' m' : '', développement: x.length ? x.length + ' m' : ''}}));
    render();
  }).catch(() => {});
  // BRGM national inventory of underground cavities (France): mines, underground quarries, military and civil works
  const keepT = SPOTS ? new RegExp('^(' + [on.has('mine') && 'mine|carri[eè]re', on.has('urbex') && 'ouvrage (militaire|civil)'].filter(Boolean).join('|') + ')$') : MINES ? /^(mine|carri[eè]re)$/ : /^ouvrage (militaire|civil)$/;
  const rad = Math.min(25000, map.distance(q.getCenter(), q.getNorthEast()));
  if (useBrgm) loader.wrap('Inventaire BRGM', geo.cavites(q.getCenter().lat, q.getCenter().lng, rad), l => l.filter(x => keepT.test(x.type)).length + ' cavités').then(l => {
    l.filter(x => keepT.test(x.type) && x.latitude).forEach(x => { const id = 'g' + x.identifiant; if (all.has(id)) return;
      all.set(id, {id, name: geo.nice(x.nom), lat: +x.latitude, lng: +x.longitude, src: 'BRGM', brgm: x.identifiant,
        cat: SPOTS ? (/ouvrage/.test(x.type) ? 'urbex' : 'mine') : MINES ? (/mine/.test(x.type) ? 'mine' : 'quarry') : (/militaire/.test(x.type) ? 'military' : 'under'),
        status: MINES ? 'Souterraine' : 'Souterrain', type: x.type, tags: {'inventaire BRGM': x.identifiant, 'type de cavité': x.type, 'repérage': x.reperage_geo || '', commune: x.code_insee || '', département: x.departement?.nom || ''}}); });
    render();
  }).catch(() => {});
  // OSM answers are slow (20-40 s): keep the last areas for 7 days in this browser
  const cache = store.get(M.k + 'osm', []).filter(c => Date.now() - c.t < 7 * 864e5);
  const hitC = cache.find(c => (c.s || '') === (SPOTS ? sigQ : '') && L.latLngBounds(c.b).contains(b));
  const osmP = hitC ? Promise.resolve(hitC.e) : SPOTS && !sigQ ? Promise.resolve([]) : overpass(q, ctrl.signal).then(e => {
    const slim = e.map(x => ({type:x.type, id:x.id, lat:x.lat ?? x.center?.lat, lon:x.lon ?? x.center?.lon, tags:x.tags}));
    for (let keep = 6; keep > 0; keep--){ const next = [{t:Date.now(), s: SPOTS ? sigQ : '', b:[[q.getSouth(), q.getWest()], [q.getNorth(), q.getEast()]], e:slim}, ...cache].slice(0, keep);
      try{ localStorage.setItem(M.k + 'osm', JSON.stringify(next)); break; }catch(err){} }
    return slim; });
  const [osm, wd] = await Promise.allSettled([(!SPOTS || sigQ) ? loader.wrap('OpenStreetMap', osmP, e => hitC ? e.length + ' · en mémoire' : e.length + ' éléments') : osmP, wdP]);
  clearInterval(tick);
  if (osm.reason?.name === 'AbortError') return;
  loading = false;
  if (osm.status === 'fulfilled') osm.value.map(fromOsm).filter(Boolean).forEach(o => {
    all.set(o.id, {...all.get(o.id), ...o});
    if (o.qid && all.has(o.qid)){ const w = all.get(o.qid); all.delete(o.qid); all.set(o.id, {...all.get(o.id), file: o.file || w.file, ccat: w.ccat, wp: o.wp || w.wp, type: w.type, start: w.start, end: w.end, name: o.name || w.name}); }
  });
  if (osm.status === 'fulfilled') loaded = hitC ? L.latLngBounds(hitC.b) : q;
  render();
  if (osm.status === 'rejected') $('hudCount').textContent = 'OpenStreetMap saturé. Déplace la carte pour réessayer';
}
map.on('moveend', () => { clearTimeout(timer); timer = setTimeout(load, 500); });
refreshControl(map, () => {
  ctrl?.abort(); loading = false; loaded = null;
  const b = map.getBounds();
  store.set(M.k + 'osm', store.get(M.k + 'osm', []).filter(c => !L.latLngBounds(c.b).intersects(b)));
  for (const [k, e] of all) if (!favs[k]) all.delete(k);
  load();
});

// ---------- Filters ----------
let cat = 'all';
function drawCats(rows){
  if (SPOTS){ const n = {}; rows.forEach(e => n[e.cat] = (n[e.cat] || 0) + 1);
    $('cats').innerHTML = SP.map(([k, l, code]) => `<button class="chip" data-c="${k}" aria-pressed="${on.has(k)}"><i class="qc">${code}</i>${l} <span class="mut">${on.has(k) ? n[k] || 0 : ''}</span></button>`).join(''); return; }
  const n = {}; rows.forEach(e => n[e.cat] = (n[e.cat] || 0) + 1);
  const list = [['all', 'Tous', rows.length], ...CATS.map(c => [c[0], c[1], n[c[0]] || 0]), ['other', 'Autre', n.other || 0]].filter(c => c[2] || c[0] === 'all' || c[0] === cat);
  $('cats').innerHTML = list.map(([k, l, v]) => `<button class="chip" data-c="${k}" aria-pressed="${k === cat}">${l} <span class="mut">${v}</span></button>`).join('');
}
$('cats').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return;
  if (SPOTS){ const k = c.dataset.c; if (on.has(k)) on.delete(k); else { on.add(k); loaded = null; } store.set(M.k + 'on', [...on]); if (loaded) render(); else load(); return; }
  cat = c.dataset.c; render(); });
const syncN = () => { const n = [$('fTxt').value].filter(Boolean).length + ['fPhoto','fHide'].filter(i => $(i).checked).length + !$('fNamed').checked; $('advN').textContent = n ? `(${n})` : ''; };
$('advBtn').onclick = () => { const a = $('adv'); a.hidden = !a.hidden; $('advBtn').setAttribute('aria-expanded', !a.hidden); };
$('reset').onclick = () => { $('fTxt').value = ''; $('fPhoto').checked = $('fHide').checked = false; $('fNamed').checked = true; cat = 'all'; syncN(); render(); };
['fTxt','sort','fNamed','fPhoto','fHide'].forEach(i => $(i).addEventListener('input', () => { syncN(); render(); }));

const thumbUrl = (file, w) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${w || 320}`;
const pic = e => imgCache[e.id] || (e.file ? thumbUrl(e.file) : '');
const score = e => (e.name ? 4 : 0) + (pic(e) ? 3 : 0) + (e.wp ? 3 : 0) + (e.qid ? 1 : 0) + (e.tags?.start_date || e.start ? 1 : 0) + (e.cat !== 'other' && e.cat !== 'house' ? 1 : 0);
const label = e => e.name || (catName(e.cat) === 'Autre' ? e.status || 'Site sans nom' : catName(e.cat) + (e.status && e.status !== catName(e.cat) ? ' · ' + e.status.toLowerCase() : ''));
function inView(){
  const b = map.getBounds(), named = $('fNamed').checked, photo = $('fPhoto').checked, hide = $('fHide').checked, txt = $('fTxt').value.trim().toLowerCase();
  return [...all.values()].filter(e => b.contains([e.lat, e.lng]) && (!named || e.name || e.wp || e.file) && (!photo || pic(e)) && !(hide && favs[e.id]?.status === 'done')
    && (!txt || `${e.name} ${e.type || ''} ${catName(e.cat)} ${e.tags?.operator || ''} ${Object.values(e.tags || {}).join(' ')}`.toLowerCase().includes(txt)));
}
function filtered(){
  const c = map.getCenter(), s = $('sort').value;
  const base = inView();
  drawCats(base);
  const out = base.filter(e => SPOTS ? on.has(e.cat) : cat === 'all' || e.cat === cat);
  out.forEach(e => { e.dist = km(c, e); if (me) e.fromMe = km(me, e); e.score = score(e); });
  out.sort((a, b) => s === 'name' ? (a.name || '~').localeCompare(b.name || '~') : s === 'dist' ? a.dist - b.dist : s === 'me' ? (a.fromMe ?? 1e9) - (b.fromMe ?? 1e9) : b.score - a.score || a.dist - b.dist);
  return out;
}
const row = (e, i) => `<button class="it" data-id="${esc(e.id)}">
  <span class="th">${pic(e) ? `<img src="${esc(pic(e))}" alt="" loading="lazy">` : `<span>#${String(i + 1).padStart(3, '0')}</span>`}</span>
  <span><b>${favs[e.id] ? (favs[e.id].status === 'done' ? '✓ ' : '+ ') : ''}${esc(label(e))}</b>
  <span class="m">${esc([catName(e.cat), e.status, e.tags?.start_date || e.start].filter(Boolean).filter((v, j, a) => a.indexOf(v) === j).join(' · '))}${e.wp ? ' · Wikipédia' : ''}</span></span>
  <span class="d">${me && e.fromMe != null ? kmTxt(e.fromMe) : ''}<small>${me ? 'de toi' : ''}</small></span></button>`;

const mk = new Map();
let listKey = '';
const SPC = Object.fromEntries(SP.map(c => [c[0], c[2]]));
function render(){
  const rows = filtered();
  syncMarkers(layer, mk, [...rows].sort((a, b) => score(a) - score(b)).map(e => {
    const f = !!favs[e.id], sel = current === e.id, big = !!(pic(e) || e.wp), r = big ? 8 : 5;
    const opts = SPOTS ? (sel ? {bg:'#ff2a2a', fg:'#050506', bd:'#050506', bw:2, s:1.25, radius:15} : f ? {bg:'#ececee', fg:'#050506', bd:'#ececee', bw:1, s:1, radius:12} : {bg: big ? '#1c1c20' : '#050506', fg:'#ececee', bd:'#ececee', bw: big ? 2 : 1, s:1, radius:12})
      : sel ? {radius: r + 4, color:'#050506', weight:3, fillColor:'#ff2a2a', fillOpacity:1}
      : f ? {radius: r + 1, color:'#050506', weight:2, fillColor:'#ececee', fillOpacity:1}
      : {radius: r, color:'#ececee', weight:1.5, fillColor:'#050506', fillOpacity: big ? .95 : .6};
    return {id: e.id, key: (sel ? 's' : f ? 'f' : '') + r, top: sel || f, opts, e};
  }), it => {
    const e = it.e, m = SPOTS ? new L.CodeMarker([e.lat, e.lng], {...it.opts, code: SPC[e.cat] || '··'}) : L.circleMarker([e.lat, e.lng], it.opts);
    if (!coarse) m.bindTooltip(() => (pic(e) ? `<img src="${esc(pic(e))}" alt="">` : '') + `${esc(label(e))}<br><small>${esc(catName(e.cat).toUpperCase())}${e.status ? ' · ' + esc(e.status.toUpperCase()) : ''}</small>`, {direction:'top', offset:[0, -6]});
    m.on('click', () => openDet(e.id));
    return m;
  });
  const n = rows.length.toLocaleString('fr-FR');
  $('stat').textContent = `${n} sites`;
  if (!loading) $('hudCount').textContent = `${n} sites visibles`;
  const top = rows.slice(0, 300), k = top.map(e => e.id + (favs[e.id]?.status || '') + (pic(e) ? 'p' : '') + (e.fromMe != null ? Math.round(e.fromMe * 10) : '')).join() + rows.length + loading;
  if (k !== listKey){ listKey = k; $('list').innerHTML = rows.length ? top.map(row).join('') + (rows.length > 300 ? '<p class="empty lab">300 premiers affichés. Zoome ou filtre.</p>' : '')
    : `<p class="empty">${loading ? 'Chargement des sites.' : 'Aucun site ici. Déplace la carte, choisis un autre type, ou décoche Sites nommés uniquement dans Filtres.'}</p>`; }
  if (!$('p-photo').hidden) drawPhotos();
}
$('list').addEventListener('click', e => { const r = e.target.closest('.it'); if (r) openDet(r.dataset.id, true); });

// ---------- Detail ----------
const btn = (id, n, t, main) => `<button class="nl-btn nl-btn--block${main ? ' nl-btn--main' : ''}" id="${id}"><span class="nl-btn__tx"></span><span class="nl-btn__n">${n}</span><span class="nl-btn__t">${t}</span><span class="nl-btn__ar"><i>→</i></span></button>`;
const abtn = (href, n, t) => `<a class="nl-btn nl-btn--block" href="${esc(href)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">${n}</span><span class="nl-btn__t">${t}</span><span class="nl-btn__ar"><i>→</i></span></a>`;
const ext = (href, t) => `<a href="${esc(href)}" target="_blank" rel="noopener">${t}</a>`;
const wpUrl = wp => { const m = wp.match(/^([a-z-]+):(.+)$/); return m ? `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_'))}` : ''; };
const yr = s => s ? String(s).replace(/^~?(\d{4}).*/, '$1') : '';

function openDet(id, fly){
  const e = all.get(id) || (favs[id] && {id, name:favs[id].name, lat:favs[id].lat, lng:favs[id].lng, cat:favs[id].cat || 'other', status:favs[id].status2 || '', tags:{}, src:''});
  if (!e) return;
  if (!all.has(id)) all.set(id, e);
  current = id; goLayer.clearLayers(); render();
  if (fly) map.flyTo([e.lat, e.lng], Math.max(map.getZoom(), 16), {duration:.6});
  const box = $('det'), t = e.tags || {}, f = favs[id];
  const ll = `${(+e.lat).toFixed(5)}, ${(+e.lng).toFixed(5)}`;
  const stat = (l, v) => v ? `<div><span class="lab mut">${l}</span><b>${esc(v)}</b></div>` : '';
  const kind = t['abandoned:amenity'] || t['disused:amenity'] || t['abandoned:building'] || t['disused:building'] || t['abandoned:man_made'] || t['abandoned:railway'] || t['disused:railway'] || t['abandoned:tourism'] || t['disused:tourism'] || t['abandoned:military'] || t.military || t.building || t.historic || e.type || '';
  const tagRows = Object.entries(t).filter(([k]) => !/^(name|wikidata|wikipedia|image|wikimedia_commons)$/.test(k));
  const NAT = SPOTS && !['mine', 'urbex', 'hut'].includes(e.cat);
  const haz = NAT ? [] : MINES || e.cat === 'mine' ? ['Puits et effondrements', 'Air vicié (CO₂, radon)', 'Boisages pourris', /quarry/.test(e.cat) && 'Fronts de taille instables'].filter(Boolean) : [/mine|adit|shaft/.test(kind + e.cat) && 'Puits, sol instable', /industrial|hospital|school/.test(e.cat) && 'Amiante probable', e.status === 'En ruine' && 'Chutes de pierres', /military/.test(e.cat) && 'Munitions non explosées possibles'].filter(Boolean);
  const secs = [
    ['about', 'Histoire', [`<div id="wpSec"><p class="lab mut">${e.wp ? 'Chargement de Wikipédia' : 'Aucun article Wikipédia lié.'}</p></div>`, t.description ? `<div class="card"><h3>Note OpenStreetMap</h3><div class="body">${esc(t.description)}</div></div>` : '']],
    ['photos', 'Photos', ['<div id="phSec"><p class="lab mut">Recherche de photos</p></div>']],
    ['tags', 'Données carto', tagRows.length ? [`<div class="scroll"><table class="rig"><thead><tr><th>Clé</th><th>Valeur</th></tr></thead><tbody>${tagRows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table></div>`] : []],
    ['rules', 'Avant d’y aller', [NAT ? `<div class="card"><div class="body">Vérifie la météo et l’accès avant de partir, reste sur les sentiers, ne laisse aucune trace. Les cascades, gorges et rivières changent vite après la pluie : pas de baignade en crue ni sous une chute. Un refuge non gardé se partage et se laisse propre.</div></div>` : MINES || e.cat === 'mine' ? `<div class="card"><div class="body">Une mine abandonnée tue chaque année : puits cachés, effondrements, poches de gaz sans odeur. Beaucoup d’accès sont fermés par arrêté. N’y va jamais seul, avec détecteur de gaz si tu entres, casque, deux éclairages, et préviens quelqu’un de ton heure de retour.</div></div>` : `<div class="card"><div class="body">Un site sur cette carte n’est pas une invitation. La plupart sont des propriétés privées ou gardées. Ne force jamais une entrée, ne prends rien, ne laisse rien, ne partage pas l’emplacement exact des lieux fragiles. Pars accompagné, préviens quelqu’un, prends une frontale, des gants et un masque.</div></div>`]],
  ].filter(s => s[2].length);
  box.scrollTop = 0; // before any DOM change, so it doesn't force a layout
  box.classList.add('on');
  box.innerHTML = `
  <div class="dbar"><button class="lab" id="xDet">← Carte</button><span class="lab mut">${esc(e.osm ? 'OSM ' + e.osm : e.qid || (e.brgm ? 'BRGM ' + e.brgm : ''))}</span><span class="lab ${f ? '' : 'mut'}">${f ? (f.status === 'done' ? '✓ Fait' : '+ À faire') : ''}</span></div>
  <nav class="dnav lab"><a href="#s-go">Y aller</a>${secs.map(s => `<a href="#s-${s[0]}">${s[1]}</a>`).join('')}</nav>
  <div class="hero">${pic(e) ? `<img src="${esc(e.file ? thumbUrl(e.file, 1280) : pic(e))}" alt="${esc(label(e))}" id="heroImg">` : '<span class="nl-placeholder">[ pas de photo ]</span>'}</div>
  <div class="dh">
    <div class="lab mut">${esc(catName(e.cat))}${e.status ? ' · ' + esc(e.status) : ''}</div>
    <h1 style="${label(e).length > 28 ? 'font-size:clamp(32px,7vw,48px)' : ''}">${esc(label(e))}</h1>
    <div class="lab soft" id="place">${esc([t['addr:city'], t['addr:street']].filter(Boolean).join(' · '))}</div>
  </div>
  <section class="sec go" id="s-go"><h2><span class="lab">01</span>Y aller</h2>
    <div class="gps">
      <span class="lab mut">GPS WGS84 · ${e.src === 'Wikidata' ? 'position Wikidata' : e.src === 'BRGM' ? 'inventaire national BRGM' + (t['repérage'] ? ' · repérage : ' + esc(t['repérage']) : '') : 'position OpenStreetMap'}</span>
      <b>${(+e.lat).toFixed(6)}, ${(+e.lng).toFixed(6)}</b>
      <span class="lab soft">${geo.dms(e.lat, e.lng)}</span>
      <div class="links"><button id="cpy">Copier</button><a href="${geo.apple(e.lat, e.lng, label(e))}" target="_blank" rel="noopener">Plans</a><a href="${geo.gmaps(e.lat, e.lng)}" target="_blank" rel="noopener">Google Maps</a>${ext(`https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}&basemap=satellite`, 'Vue satellite')}<a href="${geo.ign(e.lat, e.lng)}" target="_blank" rel="noopener">Carte IGN</a><button id="gpx1">GPX</button></div>
    </div>
    <div class="start" id="goStart"></div>
    <div class="acts2 goacts">
      <a class="nl-btn nl-btn--block nl-btn--main" id="goDrive" href="${geo.drive(e.lat, e.lng)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">01</span><span class="nl-btn__t">Itinéraire</span><span class="nl-btn__ar"><i>→</i></span></a>
      ${coarse ? '<button class="nl-btn nl-btn--block" id="aimBtn"><span class="nl-btn__tx"></span><span class="nl-btn__n">02</span><span class="nl-btn__t">Viser avec la caméra</span><span class="nl-btn__ar"><i>→</i></span></button>' : ''}
      <a class="nl-btn nl-btn--block" id="svBtn" href="${geo.sv(e.lat, e.lng)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">${coarse ? '03' : '02'}</span><span class="nl-btn__t">Street View</span><span class="nl-btn__ar"><i>→</i></span></a>
      <button class="nl-btn nl-btn--block" id="deepBtn"><span class="nl-btn__tx"></span><span class="nl-btn__n">${coarse ? '04' : '03'}</span><span class="nl-btn__t">Recherche approfondie</span><span class="nl-btn__ar"><i>→</i></span></button>
    </div>
  </section>
  <div id="deepSec"></div>
  <div class="stats">
    ${stat('Type', String(kind).replace(/_/g, ' ') || catName(e.cat))}${stat('État', e.status)}
    ${stat('Construit', yr(t.start_date || t.construction_date) || e.start)}${stat('Fermé', yr(t.end_date || t['abandoned:date'] || t['disused:date']) || e.end)}
    ${stat('Exploitant', t.operator || t['abandoned:operator'] || t['disused:operator'])}${stat('Patrimoine', t.heritage ? 'Protégé' + (t['heritage:operator'] ? ' · ' + t['heritage:operator'] : '') : '')}
    ${stat('Étages', t['building:levels'])}${stat('Source', e.src)}
  </div>
  <div class="haz lab">${haz.map(h => `<span class="w">${esc(h)}</span>`).join('')}${t.access && t.access !== 'yes' ? `<span class="w">Accès ${esc(t.access)}</span>` : ''}<span>Propriété privée probable</span></div>
  <div class="acts" style="margin-top:16px"><div class="acts2">${btn('fTodo', '+', f?.status === 'todo' ? 'À faire · retirer' : 'À faire', !f)}${btn('fDone', '✓', f?.status === 'done' ? 'Fait · annuler' : 'Fait')}</div></div>
  ${e.gc ? `<div class="acts" style="margin-top:8px"><a class="nl-btn nl-btn--block" href="./?cave=${e.gc}"><span class="nl-btn__tx"></span><span class="nl-btn__n">GR</span><span class="nl-btn__t">Fiche complète de la grotte</span><span class="nl-btn__ar"><i>→</i></span></a></div>` : ''}
  <div class="links">${e.osm ? ext(`https://www.openstreetmap.org/${e.osm}`, 'OpenStreetMap') : ''}${e.qid ? ext(`https://www.wikidata.org/wiki/${e.qid}`, 'Wikidata') : ''}${e.brgm ? ext('https://www.georisques.gouv.fr/cartes-interactives#/', 'Carte Géorisques') : ''}${e.wp ? ext(wpUrl(e.wp), 'Wikipédia') : ''}
    ${ext(`https://www.google.com/search?q=${encodeURIComponent((e.name || catName(e.cat) + (MINES ? '' : ' abandonné')) + ' ' + (t['addr:city'] || '') + M.web)}`, 'Chercher sur le web')}</div>
  ${f ? `<div class="note"><label class="lab mut" for="note">Ma note</label><textarea id="note" placeholder="Accès, état, date prévue">${esc(f.note || '')}</textarea></div>` : ''}
  ${secs.map((s, i) => `<section class="sec" id="s-${s[0]}"><h2><span class="lab">${String(i + 2).padStart(2, '0')}</span>${s[1]}</h2>${s[2].join('')}</section>`).join('')}
  <div style="height:96px"></div>`;
  $('xDet').onclick = closeDet;
  $('heroImg')?.addEventListener('error', ev => ev.target.replaceWith(Object.assign(document.createElement('span'), {className:'nl-placeholder', textContent:'[ photo indisponible ]'})));
  $('fTodo').onclick = () => setFav(e, 'todo');
  $('fDone').onclick = () => setFav(e, 'done');
  $('cpy').onclick = ev => navigator.clipboard?.writeText(`${(+e.lat).toFixed(6)}, ${(+e.lng).toFixed(6)}`).then(() => ev.target.textContent = 'Copié', () => {});
  $('gpx1').onclick = () => download(`${slug(label(e))}.gpx`, gpx([{id:e.id, name:label(e), lat:e.lat, lng:e.lng, cat:e.cat, note:f?.note}]));
  $('note')?.addEventListener('input', ev => { favs[id].note = ev.target.value; store.set(M.k + 'fav', favs); });
  box.querySelector('.dnav').addEventListener('click', ev => { const a = ev.target.closest('a'); if (!a) return; ev.preventDefault(); box.querySelector(a.getAttribute('href'))?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); });
  if (!t['addr:city']) fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&lat=${e.lat}&lon=${e.lng}`).then(r => r.json()).then(r => { if (current === id && r.address) $('place').textContent = [r.address.village || r.address.town || r.address.city || r.address.municipality, r.address.county || r.address.state].filter(Boolean).join(' · '); }).catch(() => {});
  sheetInfo(e);
  $('aimBtn')?.addEventListener('click', () => aimCamera({name: label(e), lat: e.lat, lng: e.lng, alt: +t.ele || null}));
  $('deepBtn').onclick = () => deepSearch($('deepSec'), {name: label(e), place: $('place')?.textContent || '', kind: e.cat === 'cave' ? 'la grotte' : MINES || e.cat === 'mine' ? 'la mine' : SPOTS && !['urbex', 'hut'].includes(e.cat) ? 'le lieu' : 'le lieu abandonné', kw: e.cat === 'cave' ? 'spéléo' : MINES || e.cat === 'mine' ? 'mine' : SPOTS && !['urbex', 'hut'].includes(e.cat) ? 'randonnée' : 'urbex', lat: e.lat, lng: e.lng, caves: e.cat === 'cave'});
  approachUI({box: $('goStart'), driveA: $('goDrive'), svA: $('svBtn'), lat: e.lat, lng: e.lng, isCurrent: () => current === id, onFound: r => showApproach(e.lat, e.lng, r)});
}
const goLayer = L.layerGroup().addTo(map);
function showApproach(lat, lng, r){
  goLayer.clearLayers();
  const pts = [...(r.parks || []).slice(0, 1).map(p => [p, 'P']), ...(r.road && (!r.parks?.[0] || r.road.dist < r.parks[0].d) ? [[r.road, 'R']] : [])];
  for (const [p, t] of pts){
    L.polyline([[p.lat, p.lng], [lat, lng]], {color:'#ececee', weight:2, dashArray:'4 6', interactive:false}).addTo(goLayer);
    L.marker([p.lat, p.lng], {icon: L.divIcon({className:'pmk', html: t, iconSize:[22, 22]}), title: t === 'P' ? 'Parking' : 'Route'}).addTo(goLayer);
  }
}
function closeDet(){ $('det').classList.remove('on'); current = null; goLayer.clearLayers(); render(); }

// ---------- Photos ----------
const strip = s => s ? String(s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
const CM = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo|coordinates&iiprop=url|extmetadata&iiextmetadatafilter=Artist|LicenseShortName&iiurlwidth=1000&';
const cmCache = new Map();
async function commons(params){
  if (cmCache.has(params)) return cmCache.get(params);
  const r = await fetch(CM + params).then(r => r.json());
  const out = Object.values(r.query?.pages || {}).filter(p => p.imageinfo?.[0]?.thumburl && /\.(jpe?g|png|webp|tiff?)$/i.test(p.title)).map(p => {
    const i = p.imageinfo[0], m = i.extmetadata || {};
    return {src: i.thumburl, big: i.thumburl, page: i.descriptionurl, key: p.title.toLowerCase(), title: p.title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '),
      lat: p.coordinates?.[0]?.lat, lng: p.coordinates?.[0]?.lon, credit: ['Wikimedia Commons', strip(m.Artist?.value), m.LicenseShortName?.value].filter(Boolean).join(' · ')};
  });
  cmCache.set(params, out);
  return out;
}
const urbexKw = MINES ? /mine|mining|minière|puits|galerie|carri[eè]re|adit|shaft|quarry|houill|charbon|chevalement|terril|mineur|ardois/i : /abandon|derelict|ruin|ruine|d[ée]saffect|friche|bunker|blockhaus|sanatori|disused|decay|lost.?place|urbex|d[ée]labr|vestige|ancien|old |former|closed|fermé|d[ée]serted|ghost|fantôme|squat|graffiti|usine|factory|mine|fort/i;
function gal(el, list){
  el.innerHTML = list.map((p, i) => `<figure data-i="${i}"><img loading="lazy" src="${esc(p.src)}" alt="${esc(p.title)}"><figcaption>${esc(p.title)}<small>${esc(p.sub || '')}</small></figcaption></figure>`).join('');
  el.onclick = ev => { const f = ev.target.closest('figure'); if (f) lightbox(list, +f.dataset.i); };
}
// a photo belongs to a site only if its title carries a distinctive word of the site name
const GENERIC = new Set('grotte grottes gouffre gouffres scialet scialets aven avens trou trous puits abime abimes baume balme cave caves cavern cueva grotta hohle perte pertes resurgence source tanne creux igue glaciere reseau entree entrees galerie salle chateau ancien ancienne anciens gare usine eglise chapelle maison ferme batiment fort tour moulin hopital ecole centrale mine mines carriere hotel camp village ruine ruines abandonne abandonnee route chemin pont saint sainte mont col lac pic dent roche rocher les des del della with from near avec dans sous sur pour vers ouest nord est sud'.split(' '));
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nameWords = n => [...new Set(norm(n).replace(/\[.*?\]|\(|\)/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !GENERIC.has(w) && !/^\d+$/.test(w)))];
const sameName = (title, ...names) => { const t = norm(title); return names.some(n => nameWords(n).some(w => t.includes(w))); };
async function sheetInfo(e){
  const id = e.id, t = e.tags || {};
  // Wikidata details for OSM objects linked to an item (image, category, article)
  if (e.qid && (!e.file || !e.wp || !e.ccat) && !e.wdDone){
    try{
      const r = (await sparql(`SELECT ?image ?cat ?article ?start ?end WHERE { VALUES ?item {wd:${e.qid}} OPTIONAL{?item wdt:P18 ?image} OPTIONAL{?item wdt:P373 ?cat} OPTIONAL{?item wdt:P571 ?start} OPTIONAL{?item wdt:P576 ?end} OPTIONAL{?article schema:about ?item; schema:isPartOf <https://fr.wikipedia.org/>} } LIMIT 5`))[0] || {};
      Object.assign(e, {file: e.file || fileOf(r.image?.value), ccat: e.ccat || r.cat?.value, wp: e.wp || (r.article ? 'fr:' + decodeURIComponent(r.article.value.split('/wiki/')[1]).replace(/_/g, ' ') : ''), start: e.start || r.start?.value.slice(0, 4), end: e.end || r.end?.value.slice(0, 4), wdDone: true});
    }catch(err){}
  }
  if (current !== id) return;
  // Wikipedia summary
  let wpImg = null;
  if (e.wp){
    const m = e.wp.match(/^([a-z-]+):(.+)$/);
    try{
      const s = await fetch(`https://${m[1]}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(m[2].replace(/ /g, '_'))}`).then(r => r.json());
      if (current !== id) return;
      $('wpSec').innerHTML = s.extract ? `<div class="card"><h3>${esc(s.title)}</h3><div class="meta">Wikipédia</div><div class="body">${esc(s.extract)}</div><div class="links" style="margin:8px 0 0">${ext(s.content_urls?.mobile?.page || wpUrl(e.wp), 'Lire l’article')}</div></div>` : '<p class="lab mut">Article Wikipédia sans résumé.</p>';
      if (s.originalimage) wpImg = {key: 'file:' + decodeURIComponent(s.originalimage.source.split('/').pop()).toLowerCase(), src: s.thumbnail?.source || s.originalimage.source, big: s.originalimage.source, page: s.content_urls?.desktop?.page, title: s.title, sub: 'Wikipédia', credit: 'Wikipédia'};
    }catch(err){ $('wpSec').innerHTML = '<p class="lab mut">Wikipédia ne répond pas.</p>'; }
  } else if ($('wpSec')) $('wpSec').innerHTML = '<p class="lab mut">Aucun article Wikipédia lié. Essaie le lien Web plus haut.</p>';
  // photos, grouped and deduped
  const groups = [], seen = new Set();
  const push = (title, items) => { const fresh = items.filter(p => p && !seen.has(p.key) && (seen.add(p.key), true)); if (fresh.length) groups.push([title, fresh]); draw(); };
  const draw = () => {
    if (current !== id) return;
    const el = $('phSec'); if (!el) return;
    const list = groups.flatMap(g => g[1]);
    el.innerHTML = groups.map(([title, items]) => `<p class="lab mut" style="margin:12px 0 8px">${esc(title)} · ${items.length}</p><div class="gal">${items.map(p => `<figure data-i="${list.indexOf(p)}"><img loading="lazy" src="${esc(p.src)}" alt="${esc(p.title)}"><figcaption>${esc(p.title)}<small>${esc(p.sub || '')}</small></figcaption></figure>`).join('')}</div>`).join('')
      + (pending ? '<p class="lab mut">Recherche en cours</p>' : list.length ? '' : '<p class="empty">Aucune photo trouvée. Essaie Street View ou Vue satellite plus haut.</p>');
    el.onclick = ev => { const f = ev.target.closest('figure'); if (f) lightbox(list, +f.dataset.i); };
    if (list.length && !imgCache[id] && !e.file){ imgCache[id] = list[0].src; saveImg(); }
    const hero = $('det').querySelector('.hero');
    if (list.length && hero.querySelector('.nl-placeholder')) hero.innerHTML = `<img src="${esc(list[0].big || list[0].src)}" alt="" id="heroImg">`;
    const h = $('heroImg'); if (h) h.onclick = () => list.length && lightbox(list, 0);
  };
  let pending = 0;
  const step = async fn => { pending++; try{ await fn(); }catch(err){} pending--; draw(); };
  const own = [];
  if (e.file) own.push('File:' + e.file);
  if (/^File:/i.test(t.image || '')) own.push(t.image);
  const name = e.name;
  await Promise.all([
    step(async () => {
      const out = own.length ? await commons('titles=' + encodeURIComponent(own.join('|'))) : [];
      if (wpImg) out.push(wpImg);
      if (/^https:\/\/.+\.(jpe?g|png|webp)$/i.test(t.image || '')) out.push({key: t.image, src: t.image, big: t.image, page: t.image, title: label(e), sub: 'Image OpenStreetMap', credit: 'Contributeur OpenStreetMap'});
      push('Photos liées', out.map(p => ({...p, sub: p.sub || 'Wikidata / OSM'})));
      const cats = [e.ccat, /^Category:/i.test(t.wikimedia_commons || '') && t.wikimedia_commons.replace(/^Category:/i, '')].filter(Boolean);
      for (const c of [...new Set(cats)]) push('Catégorie Commons', (await commons(`generator=categorymembers&gcmtype=file&gcmlimit=80&gcmtitle=${encodeURIComponent('Category:' + c)}`)).map(p => ({...p, sub: 'Commons · ' + c})));
    }),
    step(async () => {
      if (!name) return;
      const [close, byName] = await Promise.all([
        commons(`generator=geosearch&ggsnamespace=6&ggscoord=${e.lat}|${e.lng}&ggsradius=300&ggslimit=100`),
        name.length > 5 ? commons(`generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch=${encodeURIComponent('"' + name + '"')}`) : []
      ]);
      const here = p => p.lat == null || km(e, {lat:p.lat, lng:p.lng}) < .6;
      push('Commons · ce site', [...close, ...byName].filter(p => sameName(p.title, name) && here(p)).map(p => ({...p, sub: 'Commons · nom du site'})));
    })
  ]);
  draw();
}
let lbList = [], lbI = 0;
function lightbox(list, i){ lbList = list; lbI = i; showLb(); $('lb').classList.add('on'); $('lbClose').focus(); }
function showLb(){
  const p = lbList[lbI];
  $('lbImg').src = p.big || p.src; $('lbImg').alt = p.title;
  $('lbN').textContent = `${String(lbI + 1).padStart(2, '0')} / ${String(lbList.length).padStart(2, '0')}`;
  $('lbCap').innerHTML = `<b>${esc(p.title)}</b>${esc(p.credit || '')}${p.page ? ` · <a href="${esc(p.page)}" target="_blank" rel="noopener">source</a>` : ''}${p.id && p.id !== current ? ` · <a href="#" id="lbOpen">ouvrir le site</a>` : ''}`;
  $('lbOpen')?.addEventListener('click', ev => { ev.preventDefault(); lbClose(); openDet(p.id, true); });
  $('lbPrev').disabled = $('lbNext').disabled = lbList.length < 2;
}
const lbMove = s => { lbI = (lbI + s + lbList.length) % lbList.length; showLb(); };
const lbClose = () => $('lb').classList.remove('on');
$('lbPrev').onclick = () => lbMove(-1); $('lbNext').onclick = () => lbMove(1); $('lbClose').onclick = lbClose;

function drawPhotos(){
  const rows = inView().filter(e => pic(e));
  $('gcInfo').textContent = `${rows.length} sites visibles avec photo`;
  gal($('gcGal'), rows.slice(0, 200).map(e => ({id:e.id, src:pic(e), big: e.file ? thumbUrl(e.file, 1280) : pic(e), page: e.file ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(e.file)}` : '', title:label(e), sub:[catName(e.cat), e.status].filter(Boolean).join(' · '), credit:'Wikimedia Commons'})));
}
function nearest(lat, lng, max){
  let best = null, bd = max;
  for (const e of all.values()){ const d = km({lat, lng}, e); if (d < bd){ bd = d; best = e; } }
  return best;
}
async function loadCmZone(){
  const c = map.getCenter(), r = Math.min(10000, Math.round(map.distance(c, map.getBounds().getNorthEast())));
  const b = $('cmLoad'); b.setAttribute('aria-busy', 'true');
  try{
    const geo = await commons(`generator=geosearch&ggsnamespace=6&ggscoord=${c.lat.toFixed(5)}|${c.lng.toFixed(5)}&ggsradius=${r}&ggslimit=500`);
    const out = geo.filter(p => urbexKw.test(p.title)).map(p => { const n = p.lat != null ? nearest(p.lat, p.lng, .08) : null; return {...p, id:n?.id, sub: n ? 'près de ' + label(n) : 'absent de la carte'}; });
    $('cmInfo').textContent = out.length ? `${out.length} photos de lieux abandonnés autour (sur ${geo.length} géolocalisées)` : 'Aucune photo correspondante ici. Essaie une autre zone.';
    gal($('cmGal'), out);
  }catch(err){ $('cmInfo').textContent = 'Wikimedia Commons ne répond pas. Réessaie plus tard.'; }
  b.removeAttribute('aria-busy');
}
$('cmLoad').onclick = loadCmZone;

// ---------- Saved ----------
let favF = 'all';
function setFav(e, status){
  const cur = favs[e.id];
  if (cur?.status === status) delete favs[e.id];
  else favs[e.id] = {id:e.id, name:label(e), lat:e.lat, lng:e.lng, cat:e.cat, status2:e.status, status, note:cur?.note || '', added:cur?.added || new Date().toISOString(), done: status === 'done' ? new Date().toLocaleDateString('fr-FR') : null};
  store.set(M.k + 'fav', favs);
  renderFav(); openDet(e.id);
}
function renderFav(){
  const l = Object.values(favs);
  $('favN').textContent = l.length ? `(${l.length})` : '';
  const shown = l.filter(f => favF === 'all' || f.status === favF).sort((a, b) => a.status.localeCompare(b.status) || a.name.localeCompare(b.name));
  $('favList').innerHTML = shown.length ? shown.map((f, i) => { const e = all.get(f.id) || {id:f.id, name:f.name, cat:f.cat, status:f.status2, lat:f.lat, lng:f.lng};
    return row({...e, start: f.done ? 'fait le ' + f.done : (f.note || '').slice(0, 40)}, i); }).join('')
    : '<p class="empty">Rien d’enregistré. Ouvre un site et appuie sur À faire.</p>';
}
$('favList').addEventListener('click', e => { const r = e.target.closest('.it'); if (r) openDet(r.dataset.id, true); });
$('favFilter').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; favF = c.dataset.f; document.querySelectorAll('#favFilter .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderFav(); });
const slug = s => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'site';
const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const gpx = pts => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="${M.name}" xmlns="http://www.topografix.com/GPX/1/1">\n` +
  pts.map(p => `<wpt lat="${p.lat}" lon="${p.lng}"><name>${xml(p.name)}</name><desc>${xml([catName(p.cat), p.note || ''].filter(Boolean).join(' · '))}</desc>${/^[nwr]\d/.test(p.id) ? `<link href="https://www.openstreetmap.org/${({n:'node',w:'way',r:'relation'})[p.id[0]]}/${p.id.slice(1)}"><text>OpenStreetMap</text></link>` : ''}</wpt>`).join('\n') + '\n</gpx>';
function download(name, text){ const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'application/gpx+xml'})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
$('gpxAll').onclick = () => { const l = Object.values(favs).filter(f => favF === 'all' || f.status === favF); if (l.length) download(M.gpx, gpx(l)); };
$('jsonCopy').onclick = e => navigator.clipboard?.writeText(JSON.stringify(favs)).then(() => e.target.textContent = 'Sauvegarde copiée', () => {});
$('jsonLoad').onclick = () => { const b = $('jsonBox');
  if (b.hidden){ b.hidden = false; b.focus(); return; }
  try{ const o = JSON.parse(b.value); if (!o || typeof o !== 'object') throw 0; Object.assign(favs, o); store.set(M.k + 'fav', favs); renderFav(); render(); b.value = ''; b.hidden = true; }
  catch(e){ b.value = ''; b.placeholder = 'Sauvegarde illisible. Recolle-la.'; } };

// ---------- Tabs, sheet, help ----------
document.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs [data-t]').forEach(x => x.setAttribute('aria-selected', x === b));
  ['list', 'photo', 'fav'].forEach(t => $('p-' + t).hidden = t !== b.dataset.t);
  if (b.dataset.t === 'photo') drawPhotos();
  if (mobile() && sheet === 0) setSheet(1);
});
const sheets = ['148px', '46vh', 'calc(100% - 24px)'];
let sheet = 1;
function setSheet(i){ sheet = i; document.documentElement.style.setProperty('--sheet', sheets[i]); $('handle').setAttribute('aria-label', ['Afficher la liste', 'Agrandir la liste', 'Réduire la liste'][i]); setTimeout(() => map.invalidateSize(), 320); }
$('handle').onclick = () => setSheet((sheet + 1) % 3);
let y0 = null;
$('handle').addEventListener('touchstart', e => y0 = e.touches[0].clientY, {passive:true});
$('handle').addEventListener('touchend', e => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; y0 = null; if (Math.abs(dy) > 30) setSheet(Math.max(0, Math.min(2, sheet + (dy < 0 ? 1 : -1)))); });
setSheet(1);
const help = on => { $('help').classList.toggle('on', on); if (on) $('helpGo').focus(); else store.set(M.k + 'help', 1); };
$('helpBtn').onclick = () => help(true);
$('helpX').onclick = $('helpGo').onclick = () => help(false);
if (!store.get(M.k + 'help', 0)) help(true);
addEventListener('keydown', e => {
  if ($('lb').classList.contains('on')){ if (e.key === 'Escape') lbClose(); if (e.key === 'ArrowLeft') lbMove(-1); if (e.key === 'ArrowRight') lbMove(1); return; }
  if (e.key === 'Escape'){ if ($('help').classList.contains('on')) help(false); else closeDet(); }
});

// ---------- Search ----------
let sT;
async function search(){
  const q = $('q').value.trim(), box = $('results');
  if (q.length < 2){ box.hidden = true; return; }
  box.hidden = false; box.innerHTML = '<button class="lab mut" disabled>Recherche</button>';
  const ql = q.toLowerCase();
  const local = [...all.values()].filter(e => e.name && e.name.toLowerCase().includes(ql)).slice(0, 8);
  const places = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`).then(r => r.json()).catch(() => []);
  if ($('q').value.trim() !== q) return;
  box.innerHTML = local.map(e => `<button data-id="${esc(e.id)}" data-ll="${e.lat},${e.lng}"><b>${esc(e.name)}</b><span class="lab">Site · ${esc(catName(e.cat))}${e.status ? ' · ' + esc(e.status) : ''}</span></button>`).join('')
    + places.map(p => `<button data-ll="${+p.lat},${+p.lon}"><b>${esc(p.display_name.split(',').slice(0, 2).join(','))}</b><span class="lab">Lieu · ${esc(p.display_name.split(',').slice(2, 4).join(','))}</span></button>`).join('')
    || '<button class="lab mut" disabled>Aucun résultat</button>';
}
$('q').addEventListener('input', () => { clearTimeout(sT); sT = setTimeout(search, 400); });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter'){ clearTimeout(sT); search(); } if (e.key === 'Escape') $('results').hidden = true; });
$('results').addEventListener('click', e => {
  const r = e.target.closest('[data-ll]'); if (!r) return;
  $('results').hidden = true; $('q').blur();
  const [la, lo] = r.dataset.ll.split(',').map(Number);
  if (r.dataset.id) openDet(r.dataset.id, true); else { closeDet(); map.flyTo([la, lo], 14, {duration:.6}); }
});
document.addEventListener('click', e => { if (!e.target.closest('.search')) $('results').hidden = true; });
$('rand').onclick = () => { const l = filtered().filter(e => e.name || pic(e)); if (l.length) openDet(l[Math.floor(Math.random() * l.length)].id, true); else $('hudCount').textContent = 'Aucun site visible'; };

// ---------- My position ----------
let me = null, meDot = null, meAcc = null, watch = null, follow = false;
function onPos(p){
  me = {lat: p.coords.latitude, lng: p.coords.longitude};
  const ll = [me.lat, me.lng];
  if (!meDot){
    meAcc = L.circle(ll, {radius: p.coords.accuracy, color:'#ececee', weight:1, fillColor:'#ececee', fillOpacity:.12, interactive:false}).addTo(map);
    meDot = L.circleMarker(ll, {radius:8, color:'#050506', weight:3, fillColor:'#ececee', fillOpacity:1, interactive:false, pane:'markerPane'}).addTo(map);
  } else { meDot.setLatLng(ll); meAcc.setLatLng(ll).setRadius(p.coords.accuracy); }
  if (follow){ follow = false; closeDet(); map.flyTo(ll, Math.max(map.getZoom(), 14), {duration:.6}); }
  $('meOpt').disabled = false;
  if ($('sort').value === 'me') render();
}
function locate(fly){
  if (!navigator.geolocation){ $('hudCount').textContent = 'Localisation non disponible'; return; }
  follow = fly;
  if (me && fly){ follow = false; closeDet(); map.flyTo([me.lat, me.lng], Math.max(map.getZoom(), 14), {duration:.6}); }
  if (watch == null) watch = navigator.geolocation.watchPosition(onPos, e => { $('hudCount').textContent = e.code === 1 ? 'Localisation bloquée. Autorise-la dans Réglages' : 'Position indisponible'; watch = null; }, {enableHighAccuracy:true, maximumAge:15000});
  store.set('gc-loc', 1);
}
$('me').onclick = () => locate(true);
locate(!window.sharedView); // center on me at start, unless coming from another tab

window.urbexIndex = {open: openDet, all, map};
renderFav();
load();
}

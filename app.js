/* Cave Index · live Grottocenter + Wikimedia Commons explorer */
{
const API = 'https://api.grottocenter.org/api/v1';
const GC = 'https://grottocenter.org';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => n == null ? '–' : Number(n).toLocaleString('fr-FR').replace(/,/g, ' ');
const store = {
  get(k, d){ try{ return JSON.parse(localStorage.getItem(k)) ?? d }catch(e){ return d } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }
};
const mobile = () => matchMedia('(max-width:820px)').matches;

// ---------- API ----------
async function api(path, opts){
  const r = await fetch(API + path, opts);
  const rem = r.headers.get('RateLimit-Remaining');
  if (rem != null && !path.startsWith('/geoloc')) $('rate').textContent = `${rem} requêtes restantes`;
  if (r.status === 429){ const w = r.headers.get('Retry-After'); throw new Error(`Limite Grottocenter atteinte. Réessaie dans ${w ? Math.ceil(w/60) + ' min' : 'quelques minutes'}.`); }
  if (!r.ok) throw new Error('Erreur API ' + r.status);
  return r.json();
}
const detCache = new Map();
async function getEntrance(id){
  if (!detCache.has(id)) detCache.set(id, await api('/entrances/' + id));
  return detCache.get(id);
}

// ---------- Map ----------
const ign = l => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${l}&STYLE=normal&FORMAT=${l.includes('ORTHO')?'image/jpeg':'image/png'}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
const topoUrl = 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png';
const base = {
  'Topo': L.tileLayer(topoUrl, {maxZoom:17, attribution:'© OpenStreetMap, SRTM, OpenTopoMap', mode:''}),
  'Carte IGN': L.tileLayer(ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), {maxZoom:19, attribution:'© IGN', mode:''}),
  'Photo aérienne IGN': L.tileLayer(ign('ORTHOIMAGERY.ORTHOPHOTOS'), {maxZoom:19, attribution:'© IGN', mode:''}),
  'Satellite': L.layerGroup([L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom:19, attribution:'© Esri'}), L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {maxZoom:19})]),
  'Topo nuit': L.tileLayer(topoUrl, {maxZoom:17, attribution:'© OpenStreetMap, SRTM, OpenTopoMap', mode:'night'}),
  'IGN nuit': L.tileLayer(ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), {maxZoom:19, attribution:'© IGN', mode:'night'}),
};
const view = window.sharedView || store.get('gc-view', {c:[45.38,5.82], z:11});
const layerName = store.get('gc-layer3', 'Satellite');
const coarse = matchMedia('(pointer:coarse)').matches;
const map = L.map('map', {renderer:L.canvas({padding:.5, tolerance: coarse ? 14 : 5}), center:view.c, zoom:view.z, zoomControl:!mobile(), tap:false, layers:[base[layerName] || base['Satellite']]});
const setMode = l => { const el = $('map'); el.classList.remove('night','mono'); if (l.options.mode) el.classList.add(l.options.mode); };
setMode(base[layerName] || base['Satellite']);
linkView(map);
map.on('baselayerchange', e => { setMode(e.layer); store.set('gc-layer3', e.name); });
L.control.layers(base, null, {position:'topright'}).addTo(map);
L.control.scale({imperial:false, position:'bottomright'}).addTo(map);
const layer = L.layerGroup().addTo(map);
let hl = null, current = null;

const all = new Map();
let favs = store.get('gc-fav', {});
const imgCache = store.get('gc-img', {});
const saveImg = () => store.set('gc-img', imgCache);

const km = (a, b) => { const t = Math.PI/180, dl = (b.lat-a.lat)*t, dn = (b.lng-a.lng)*t;
  const x = Math.sin(dl/2)**2 + Math.cos(a.lat*t)*Math.cos(b.lat*t)*Math.sin(dn/2)**2; return 12742*Math.asin(Math.sqrt(x)); };
const radius = d => !d ? 4 : d < 100 ? 5 : d < 300 ? 6 : d < 700 ? 8 : d < 1000 ? 10 : 12;
const alpha = d => !d ? .35 : d < 100 ? .55 : d < 300 ? .7 : d < 700 ? .85 : 1;

let timer, ctrl;
async function load(){
  const b = map.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast();
  const area = (ne.lat-sw.lat)*111 * (ne.lng-sw.lng)*111*Math.cos(map.getCenter().lat*Math.PI/180);
  store.set('gc-view', {c:[map.getCenter().lat, map.getCenter().lng], z:map.getZoom()});
  if (area > 34000){ $('zoomMsg').hidden = false; loader.hide(); render(); return; }
  $('zoomMsg').hidden = true;
  $('hudCount').textContent = 'Chargement';
  ctrl?.abort(); ctrl = new AbortController();
  try{
    const q = `sw_lat=${sw.lat.toFixed(5)}&sw_lng=${sw.lng.toFixed(5)}&ne_lat=${ne.lat.toFixed(5)}&ne_lng=${ne.lng.toFixed(5)}`;
    loader.start(['Grottocenter']);
    const got = await api('/geoloc/entrances?' + q, {signal: ctrl.signal});
    got.forEach(e => all.set(e.id, e));
    loader.done('Grottocenter', true, got.length + ' entrées');
    render();
  }catch(e){ if (e.name !== 'AbortError'){ $('hudCount').textContent = e.message; loader.done('Grottocenter', false, 'indisponible'); } }
}
map.on('moveend', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
refreshControl(map, () => { ctrl?.abort(); all.clear(); load(); });

// ---------- Filters ----------
const presets = {all:{}, deep:{fDepth:300}, long:{fLen:5000}, rated:{fAe:6}, net:{fNet:true}};
function applyPreset(p){
  ['fDepth','fLen','fAe','fDq','fTxt'].forEach(i => $(i).value = '');
  $('fNet').checked = false;
  Object.entries(presets[p]).forEach(([k, v]) => typeof v === 'boolean' ? $(k).checked = v : $(k).value = v);
  if (p === 'rated') $('sort').value = 'aestheticism';
  syncChips(); render();
}
function syncChips(){
  const n = ['fDepth','fLen','fAe','fDq','fTxt'].filter(i => $(i).value).length + ['fNet','fHide'].filter(i => $(i).checked).length;
  $('advN').textContent = n ? `(${n})` : '';
  const match = Object.entries(presets).find(([k, p]) => {
    const want = {fDepth:'', fLen:'', fAe:'', fDq:'', fTxt:'', ...Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v !== 'boolean').map(([a, v]) => [a, String(v)]))};
    return Object.entries(want).every(([i, v]) => $(i).value === v) && $('fNet').checked === !!p.fNet;
  });
  document.querySelectorAll('#presets .chip').forEach(c => c.setAttribute('aria-pressed', match && c.dataset.p === match[0] ? 'true' : 'false'));
}
$('presets').addEventListener('click', e => { const c = e.target.closest('.chip'); if (c) applyPreset(c.dataset.p); });
$('advBtn').onclick = () => { const a = $('adv'); a.hidden = !a.hidden; $('advBtn').setAttribute('aria-expanded', !a.hidden); };
$('reset').onclick = () => { $('fHide').checked = false; applyPreset('all'); };
['fDepth','fLen','fDq','fAe','fTxt','sort','fNet','fHide'].forEach(i => $(i).addEventListener('input', () => { syncChips(); render(); }));

function filtered(){
  const b = map.getBounds(), c = map.getCenter();
  const dmin = +$('fDepth').value||0, lmin = +$('fLen').value||0, qmin = +$('fDq').value||0, amin = +$('fAe').value||0;
  const txt = $('fTxt').value.trim().toLowerCase(), net = $('fNet').checked, hide = $('fHide').checked;
  let out = [];
  for (const e of all.values()){
    if (!b.contains([e.latitude, e.longitude])) continue;
    if ((e.depth||0) < dmin || (e.length||0) < lmin || (e.dataQuality||0) < qmin) continue;
    if (amin && (e.aestheticism||0) < amin) continue;
    if (hide && favs[e.id]?.status === 'done') continue;
    if (txt && !`${e.name} ${e.city} ${e.caveName}`.toLowerCase().includes(txt)) continue;
    e.dist = km(c, {lat:e.latitude, lng:e.longitude});
    out.push(e);
  }
  if (net){ const seen = new Map(); for (const e of out){ const k = e.caveId || ('e'+e.id), p = seen.get(k); if (!p || (e.dataQuality||0) > (p.dataQuality||0)) seen.set(k, e); } out = [...seen.values()]; }
  const s = $('sort').value;
  if (me) out.forEach(e => e.fromMe = km(me, {lat:e.latitude, lng:e.longitude}));
  out.sort((a, b) => s === 'name' ? a.name.localeCompare(b.name) : s === 'dist' ? a.dist-b.dist : s === 'me' ? (a.fromMe ?? 1e9) - (b.fromMe ?? 1e9) : (b[s]||0)-(a[s]||0));
  return out;
}

const thumb = (id, label) => imgCache[id] ? `<span class="th"><img src="${esc(imgCache[id].m)}" alt="" loading="lazy"></span>` : `<span class="th"><span>${label}</span></span>`;
const row = (e, i) => `<button class="it" data-id="${e.id}">
  ${thumb(e.id, '#' + String(i + 1).padStart(3, '0'))}
  <span><b>${favs[e.id] ? (favs[e.id].status === 'done' ? '✓ ' : '+ ') : ''}${esc(e.name)}</b>
  <span class="m">${esc(e.city || '')}${e.caveName && e.caveName !== e.name ? ' · ' + esc(e.caveName) : ''}${e.aestheticism ? ' · ' + e.aestheticism + '/10' : ''}</span></span>
  <span class="d">${e.depth ? '−' + fmt(e.depth) + ' m' : '–'}<small>${e.fromMe != null && me ? (e.fromMe < 10 ? e.fromMe.toFixed(1) : Math.round(e.fromMe)) + ' km' : e.length ? fmt(e.length) + ' m de long' : ''}</small></span></button>`;

const mk = new Map();
let listKey = '';
function render(){
  const rows = filtered();
  syncMarkers(layer, mk, [...rows].sort((a, b) => (a.depth || 0) - (b.depth || 0)).map(e => {
    const f = !!favs[e.id], sel = current === e.id, r = radius(e.depth);
    const opts = sel ? {radius: r + 4, color:'#050506', weight:3, fillColor:'#ff2a2a', fillOpacity:1}
      : f ? {radius: r + 1, color:'#050506', weight:2, fillColor:'#ececee', fillOpacity:1}
      : {radius: r, color:'#ececee', weight:1.5, fillColor:'#050506', fillOpacity:.55 + alpha(e.depth) * .4};
    return {id: e.id, key: sel ? 's' : f ? 'f' : '', top: sel || f, opts, e};
  }), it => {
    const e = it.e, m = L.circleMarker([e.latitude, e.longitude], it.opts);
    if (!coarse) m.bindTooltip(() => (imgCache[e.id] ? `<img src="${esc(imgCache[e.id].m)}" alt="">` : '') + `${esc(e.name)}<br><small>${e.depth ? '−' + fmt(e.depth) + ' M' : ''}${e.length ? ' · ' + fmt(e.length) + ' M DE LONG' : ''}</small>`, {direction:'top', offset:[0, -6]});
    m.on('click', () => openDet(e.id));
    return m;
  });
  const n = fmt(rows.length);
  $('stat').textContent = `${n} grottes`;
  $('hudCount').textContent = `${n} entrées visibles`;
  const top = rows.slice(0, 300), k = top.map(e => e.id + (favs[e.id]?.status || '') + (imgCache[e.id] ? 'p' : '') + (e.fromMe != null ? Math.round(e.fromMe * 10) : '')).join() + rows.length;
  if (k !== listKey){ listKey = k; $('list').innerHTML = rows.length ? top.map(row).join('') + (rows.length > 300 ? '<p class="empty lab">300 premières affichées. Zoome ou filtre.</p>' : '')
    : '<p class="empty">Aucune grotte ici. Déplace la carte ou assouplis les filtres.</p>'; }
}
$('list').addEventListener('click', e => { const r = e.target.closest('.it'); if (r) openDet(+r.dataset.id, true); });

// ---------- Detail ----------
function md(s){
  let h = esc(s);
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => { u = u.replace(/&amp;/g, '&'); if (u.startsWith('/')) u = GC + u; return /^https?:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>` : t; });
  h = h.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener">${u.length > 50 ? u.slice(0, 47) + '…' : u}</a>`);
  return h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
}
const who = a => a ? esc(a.nickname || a) : '';
const day = d => d ? new Date(d).toLocaleDateString('fr-FR') : '';
const time = t => t ? t.replace(/:00$/, '').replace(/^0?(\d+):/, '$1h') : '';
const btn = (id, n, t, main) => `<button class="nl-btn nl-btn--block${main ? ' nl-btn--main' : ''}" id="${id}"><span class="nl-btn__tx"></span><span class="nl-btn__n">${n}</span><span class="nl-btn__t">${t}</span><span class="nl-btn__ar"><i>→</i></span></button>`;
const abtn = (href, n, t) => `<a class="nl-btn nl-btn--block" href="${esc(href)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">${n}</span><span class="nl-btn__t">${t}</span><span class="nl-btn__ar"><i>→</i></span></a>`;

async function openDet(id, fly){
  const box = $('det');
  current = id; goLayer.clearLayers(); render();
  box.scrollTop = 0; // before any DOM change, so it doesn't force a layout
  box.classList.add('on');
  box.innerHTML = `<div class="dbar"><button class="lab" id="xDet">← Carte</button><span class="lab mut">Chargement de la fiche</span></div>`;
  $('xDet').onclick = closeDet;
  let d;
  try{ d = await getEntrance(id); }catch(e){ box.insertAdjacentHTML('beforeend', `<p class="empty">${esc(e.message)}</p>`); return; }
  if (current !== id) return;
  if (fly) map.flyTo([d.latitude, d.longitude], Math.max(map.getZoom(), 14), {duration:.6});
  if (!all.has(d.id)) all.set(d.id, {id:d.id, name:d.name, city:d.city, caveId:d.cave?.id, caveName:d.cave?.name, depth:d.cave?.depth, length:d.cave?.length, latitude:d.latitude, longitude:d.longitude});
  const c = d.cave || {}, f = favs[d.id];
  const ll = `${(+d.latitude).toFixed(5)}, ${(+d.longitude).toFixed(5)}`;
  const dangers = [['dangerFlooding','Risque de crue'],['dangerCo2','CO₂'],['dangerRockfall','Chutes de pierres'],['dangerPollution','Pollution'],['isSensitive','Site sensible'],['hasRules','Règles d’accès']].filter(([k]) => d[k]);
  const notes = [['hasBat','Chauves-souris'],['needCleanGear','Matériel propre'],['needStayOnTrail','Rester sur le sentier']].filter(([k]) => d[k]);
  const coms = (d.comments || []).filter(x => !x.isDeleted);
  const avg = k => { const v = coms.map(x => x[k]).filter(Boolean); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
  const trail = coms.map(x => x.eTTrail).find(Boolean), under = coms.map(x => x.eTUnderground).find(Boolean);
  const files = [...(d.documents || []), ...(d.caveDocuments || [])].flatMap(doc => (doc.files || []).filter(fl => fl.thumbnails).map(fl => ({...fl, doc})));
  imgCache[d.id] = gcPhoto(d.featuredFile); saveImg();
  const img = d.featuredFile?.thumbnails?.large || files.find(x => !/topo/i.test(x.doc.type || ''))?.thumbnails?.large;
  const q = d.dataQuality || {};
  const qn = {general:'Général', location:'Accès', description:'Description', document:'Documents', rigging:'Équipement', history:'Historique', comment:'Comptes rendus'};
  const live = a => a.filter(x => !x.isDeleted);
  const acc = live(d.locations || []);
  const hints = acc.length ? [] : accessHints([...live(d.descriptions || []), ...coms, ...live(d.histories || [])].map(x => x.body));
  const lat6 = (+d.latitude).toFixed(6), lng6 = (+d.longitude).toFixed(6);
  const goHtml = `
    <div class="gps">
      <span class="lab mut">Entrée · GPS WGS84${d.precision ? ' · précision ±' + esc(d.precision) + ' m' : ''}</span>
      <b>${lat6}, ${lng6}</b>
      <span class="lab soft">${geo.dms(d.latitude, d.longitude)}${d.altitude ? ' · alt. ' + fmt(d.altitude) + ' m' : ''}</span>
      ${d.isSensitive ? '<span class="lab w">Site sensible : la position peut être volontairement approximative</span>' : ''}
      <div class="links"><button id="cpy">Copier</button><a href="${geo.apple(d.latitude, d.longitude, d.name)}" target="_blank" rel="noopener">Plans</a><a href="${geo.gmaps(d.latitude, d.longitude)}" target="_blank" rel="noopener">Google Maps</a><a href="${geo.ign(d.latitude, d.longitude)}" target="_blank" rel="noopener">Carte IGN</a><button id="gpx1">GPX</button></div>
    </div>
    <div class="start" id="brgmSec"></div>
    <div class="start" id="goStart"></div>
    <div class="acts2 goacts">
      <a class="nl-btn nl-btn--block nl-btn--main" id="goDrive" href="${geo.drive(d.latitude, d.longitude)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">01</span><span class="nl-btn__t">Itinéraire</span><span class="nl-btn__ar"><i>→</i></span></a>
      ${coarse ? '<button class="nl-btn nl-btn--block" id="aimBtn"><span class="nl-btn__tx"></span><span class="nl-btn__n">02</span><span class="nl-btn__t">Viser avec la caméra</span><span class="nl-btn__ar"><i>→</i></span></button>' : ''}
      <a class="nl-btn nl-btn--block" id="svBtn" href="${geo.sv(d.latitude, d.longitude)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">${coarse ? '03' : '02'}</span><span class="nl-btn__t">Street View</span><span class="nl-btn__ar"><i>→</i></span></a>
      <button class="nl-btn nl-btn--block" id="deepBtn"><span class="nl-btn__tx"></span><span class="nl-btn__n">${coarse ? '04' : '03'}</span><span class="nl-btn__t">Recherche approfondie</span><span class="nl-btn__ar"><i>→</i></span></button>
    </div>
    ${trail ? `<p class="lab soft" style="margin:12px 0 0">Marche d’approche : ${esc(time(trail))} d’après les comptes rendus</p>` : ''}
    <h3 class="lab mut gh">Accès à pied</h3>
    ${acc.length ? acc.map(x => card(x.title, x, x.body)).join('')
      : hints.length ? `<div class="card"><h3>Indices tirés de la fiche</h3><div class="meta">Pas de rubrique accès sur Grottocenter</div><div class="body">${hints.map(h => '· ' + md(h)).join('<br>')}</div></div>`
      : `<p class="empty" style="padding:8px 0">Aucun accès décrit sur Grottocenter. Pars du parking ci-dessus avec la carte IGN, et pense à compléter la fiche.</p>`}`;
  const secs = [
    ['go', 'Y aller', [goHtml]],
    ['desc', 'Description', [...live(d.descriptions || []).map(x => card(x.title, x, x.body)), '<div id="wpCave"></div>']],
    ['rig', 'Équipement', live(d.riggings || []).map(x => `<div class="card"><h3>${esc(x.title || 'Équipement')}</h3><div class="meta">${who(x.author)} · ${day(x.dateInscription)}</div><div class="scroll"><table class="rig"><thead><tr><th>Obstacle</th><th>Corde</th><th>Amarrages</th><th>Remarques</th></tr></thead><tbody>${(x.obstacles || []).map(o => `<tr><td>${esc(o.obstacle)}</td><td>${esc(o.rope)}</td><td>${esc(o.anchor)}</td><td>${esc(o.observation)}</td></tr>`).join('')}</tbody></table></div></div>`)],
    ['photos', 'Photos', ['<div id="phSec"><p class="lab mut">Recherche de photos</p></div>']],
    ['logs', 'Comptes rendus', coms.map(x => card(x.title, x, x.body, [x.aestheticism && `note ${x.aestheticism}/10`, x.caving && `difficulté ${x.caving}/10`, x.eTTrail && `marche ${time(x.eTTrail)}`, x.eTUnderground && `sous terre ${time(x.eTUnderground)}`].filter(Boolean).join(' · ')))],
    ['history', 'Historique', live(d.histories || []).map(x => card(null, x, x.body))],
    ['docs', 'Documents', [...(d.documents || []), ...(d.caveDocuments || [])].map(doc => `<div class="card"><h3>${esc(doc.title)}</h3><div class="meta">${esc(doc.type || '')}${doc.datePublication ? ' · ' + esc(String(doc.datePublication).slice(0, 4)) : ''}</div>${doc.description ? `<div class="body">${md(doc.description)}</div>` : ''}<div class="links" style="margin:8px 0 0"><a href="${GC}/ui/documents/${doc.id}" target="_blank" rel="noopener">Ouvrir le document</a></div></div>`)],
    ['network', 'Réseau', c.entrances?.length > 1 ? ['<div id="netSec" class="list netl"></div>'] : []],
    ['data', 'Qualité de la fiche', [`${Object.entries(q.categories || {}).map(([k, v]) => `<div class="q"><span class="lab mut" style="background:none;height:auto">${qn[k] || esc(k)}</span><span><i style="width:${+v || 0}%"></i></span><b>${+v || 0}</b></div>`).join('')}<p class="lab mut" style="margin-top:16px">Créée par ${who(d.author)} ${day(d.dateInscription)}${d.reviewer ? ` · relue par ${who(d.reviewer)} ${day(d.dateReviewed)}` : ''}</p><div class="links" style="margin:8px 0 0"><a href="${GC}/ui/entrances/${d.id}" target="_blank" rel="noopener">Compléter cette fiche sur Grottocenter</a></div>`]]
  ].filter(s => s[2].length);
  const stat = (l, v) => v ? `<div><span class="lab mut">${l}</span><b>${v}</b></div>` : '';

  box.innerHTML = `
  <div class="dbar"><button class="lab" id="xDet">← Carte</button><span class="lab mut">GC #${d.id}</span><span class="lab ${f ? '' : 'mut'}">${f ? (f.status === 'done' ? '✓ Faite' : '+ À faire') : ''}</span></div>
  <nav class="dnav lab">${secs.map(s => `<a href="#s-${s[0]}">${s[1]}</a>`).join('')}</nav>
  <div class="hero">${img ? `<img src="${esc(img)}" alt="${esc(d.name)}" id="heroImg">` : '<span class="nl-placeholder">[ pas de photo ]</span>'}</div>
  <div class="dh">
    <div class="lab mut">${esc(d.country)} · ${(d.massifs || []).map(m => esc(m.name)).join(', ') || esc(d.region || '')}</div>
    <h1 style="${d.name.length > 28 ? 'font-size:clamp(32px,7vw,48px)' : ''}">${esc(d.name)}</h1>
    <div class="lab soft">${esc(d.city)}${d.county ? ' · ' + esc(d.county) : ''}${c.name && c.name !== d.name ? ' · réseau ' + esc(c.name) : ''}</div>
  </div>
  ${secs[0][0] === 'go' ? `<section class="sec go" id="s-go"><h2><span class="lab">01</span>Y aller</h2>${goHtml}</section>` : ''}
  <div id="deepSec"></div>
  <div class="stats">
    ${stat('Profondeur', c.depth ? '−' + fmt(c.depth) + ' m' : '–')}${stat('Développement', c.length ? fmt(c.length) + ' m' : '–')}
    ${stat('Altitude', d.altitude ? fmt(d.altitude) + ' m' : '–')}${stat('Entrées', c.nbEntrances || 1)}
    ${stat('Note', avg('aestheticism') && avg('aestheticism') + '/10')}${stat('Difficulté', avg('caving') && avg('caving') + '/10')}
    ${stat('Marche', time(trail))}${stat('Sous terre', time(under))}
    ${stat('Temp.', c.temperature && c.temperature + ' °C')}${stat('Découverte', d.discoveryYear)}
  </div>
  <div class="haz lab">${dangers.map(([, t]) => `<span class="w">${t}</span>`).join('')}${c.isDiving ? '<span class="w">Siphons (plongée)</span>' : ''}${notes.map(([, t]) => `<span>${t}</span>`).join('')}${d.isTouristic ? '<span>Grotte touristique</span>' : ''}${!dangers.length && !c.isDiving ? '<span class="mut">Aucun danger signalé</span>' : ''}</div>
  <div class="acts"><div class="acts2">${btn('fTodo', '+', f?.status === 'todo' ? 'À faire · retirer' : 'À faire', !f)}${btn('fDone', '✓', f?.status === 'done' ? 'Faite · annuler' : 'Faite')}</div></div>
  <div class="links"><a href="${GC}/ui/entrances/${d.id}" target="_blank" rel="noopener">Fiche Grottocenter</a><a href="https://www.google.com/search?q=${encodeURIComponent(d.name + ' ' + (d.city || '') + ' spéléo')}" target="_blank" rel="noopener">Chercher sur le web</a></div>
  ${f ? `<div class="note"><label class="lab mut" for="note">Ma note</label><textarea id="note" placeholder="Matériel, équipe, date prévue">${esc(f.note || '')}</textarea></div>` : ''}
  ${secs.slice(1).map((s, i) => `<section class="sec" id="s-${s[0]}"><h2><span class="lab">${String(i + 2).padStart(2, '0')}</span>${s[1]}</h2>${s[2].join('')}</section>`).join('')}
  <div style="height:96px"></div>`;
  $('xDet').onclick = closeDet;
  $('heroImg')?.addEventListener('error', e => e.target.replaceWith(Object.assign(document.createElement('span'), {className:'nl-placeholder', textContent:'[ photo indisponible ]'})));
  $('fTodo').onclick = () => setFav(d, 'todo');
  $('fDone').onclick = () => setFav(d, 'done');
  $('cpy').onclick = e => navigator.clipboard?.writeText(`${lat6}, ${lng6}`).then(() => e.target.textContent = 'Copié', () => {});
  $('gpx1').onclick = () => download(`${slug(d.name)}.gpx`, gpx([{id:d.id, name:d.name, lat:d.latitude, lng:d.longitude, depth:c.depth, length:c.length, note:f?.note}]));
  $('note')?.addEventListener('input', e => { favs[d.id].note = e.target.value; store.set('gc-fav', favs); });
  box.querySelector('.dnav').addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); box.querySelector(a.getAttribute('href'))?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); });
  network(d);
  approachUI({box: $('goStart'), driveA: $('goDrive'), svA: $('svBtn'), lat: d.latitude, lng: d.longitude, isCurrent: () => current === id, onFound: r => showApproach(d.latitude, d.longitude, r)});
  brgmCheck(d, () => current === id);
  $('aimBtn')?.addEventListener('click', () => aimCamera({name: niceName(d.name), lat: d.latitude, lng: d.longitude, alt: d.altitude}));
  $('deepBtn').onclick = () => deepSearch($('deepSec'), {name: niceName(d.name), place: [d.city, d.county].filter(Boolean).join(', '), kind: 'la grotte', kw: 'spéléo', lat: d.latitude, lng: d.longitude, caves: true});
  caveWiki(d, () => current === id);
  sheetPhotos(d, files);
}
const card = (title, x, body, extra) => `<div class="card">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="meta">${who(x.author)}${x.dateInscription ? ' · ' + day(x.dateInscription) : ''}${extra ? ' · ' + esc(extra) : ''}${x.language && x.language !== 'fra' ? ' · ' + esc(x.language) : ''}</div><div class="body">${md(body)}</div></div>`;
function network(d){
  const el = $('netSec'); if (!el) return;
  const ids = d.cave.entrances.filter(i => i !== d.id);
  el.innerHTML = ids.map((i, n) => { const e = all.get(i);
    return e ? row({...e, caveName: km({lat:d.latitude, lng:d.longitude}, {lat:e.latitude, lng:e.longitude}).toFixed(1) + ' km'}, n)
      : `<button class="it" data-id="${i}"><span class="th"><span>#${String(n + 1).padStart(3, '0')}</span></span><span><b>Entrée ${i}</b><span class="m">Hors de la zone chargée</span></span><span class="d"></span></button>`; }).join('');
  el.onclick = e => { const r = e.target.closest('.it'); if (r) openDet(+r.dataset.id, true); };
}
// access hints from free text when the sheet has no "access" entry
const ACC = /(acc[eè]s|parking|se garer|garer|sentier|chemin|piste|route|depuis (le|la|l')|prendre|suivre|monter|descendre|remonter|travers|GR ?\d|balis|cairn|marque|à (droite|gauche)|minutes? de marche|\d+ ?min)/i;
function accessHints(bodies){
  const out = [];
  for (const b of bodies) for (const sent of String(b || '').replace(/\n+/g, ' ').split(/(?<=[.!?])\s+/)){
    if (ACC.test(sent) && sent.length > 25 && sent.length < 400 && !out.includes(sent)) out.push(sent.trim());
    if (out.length >= 8) return out;
  }
  return out;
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
const gcPhoto = f => f && f.thumbnails ? {m: f.thumbnails.medium || f.thumbnails.small || f.completePath, l: f.thumbnails.large || f.completePath, full: f.completePath} : 0;
async function featured(id){
  if (id in imgCache) return imgCache[id];
  const r = await api(`/entrances/${id}/featured-image`);
  imgCache[id] = gcPhoto(r.featuredFile); saveImg();
  return imgCache[id];
}
const strip = s => s ? String(s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
const CM = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo|coordinates&iiprop=url|extmetadata&iiextmetadatafilter=Artist|LicenseShortName&iiurlwidth=1000&';
const cmCache = new Map();
async function commons(params){
  if (cmCache.has(params)) return cmCache.get(params);
  const r = await fetch(CM + params).then(r => r.json());
  const out = Object.values(r.query?.pages || {}).filter(p => p.imageinfo?.[0]?.thumburl && /\.(jpe?g|png|webp|tiff?)$/i.test(p.title)).map(p => {
    const i = p.imageinfo[0], m = i.extmetadata || {};
    return {src: i.thumburl, big: i.thumburl, page: i.descriptionurl, title: p.title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '),
      lat: p.coordinates?.[0]?.lat, lng: p.coordinates?.[0]?.lon, credit: ['Wikimedia Commons', strip(m.Artist?.value), m.LicenseShortName?.value].filter(Boolean).join(' · ')};
  });
  cmCache.set(params, out);
  return out;
}
const caveKw = /grott|gouffre|scialet|aven|cave|cavern|caving|sp[ée]l[ée]o|trou d|puits|baume|balme|perte|r[ée]surgence|ab[iî]me|glaci[èe]re|tanne|creux|igue|stalag|concr[ée]tion|souterrain|karst|cueva|grotta|h[öo]hle/i;
function niceName(n){
  n = n.replace(/\[.*?\]/g, '').trim();
  const m = n.match(/^(.+?)\s*\((.+?)\)\s*$/);
  return (m ? m[2].split(/\s+ou\s+/)[0] + ' ' + m[1] : n).replace(/\s+/g, ' ').trim();
}
function nearest(lat, lng, max){
  let best = null, bd = max;
  for (const e of all.values()){ const d = km({lat, lng}, {lat:e.latitude, lng:e.longitude}); if (d < bd){ bd = d; best = e; } }
  return best;
}
function gal(el, list){
  el.innerHTML = list.map((p, i) => `<figure data-i="${i}"><img loading="lazy" src="${esc(p.src)}" alt="${esc(p.title)}"><figcaption>${esc(p.title)}<small>${esc(p.sub || '')}</small></figcaption></figure>`).join('');
  el.onclick = e => { const f = e.target.closest('figure'); if (f) lightbox(list, +f.dataset.i); };
}
let lbList = [], lbI = 0;
function lightbox(list, i){ lbList = list; lbI = i; showLb(); $('lb').classList.add('on'); $('lbClose').focus(); }
function showLb(){
  const p = lbList[lbI];
  $('lbImg').src = p.big || p.src; $('lbImg').alt = p.title;
  $('lbN').textContent = `${String(lbI + 1).padStart(2, '0')} / ${String(lbList.length).padStart(2, '0')}`;
  $('lbCap').innerHTML = `<b>${esc(p.title)}</b>${esc(p.credit || '')}${p.page ? ` · <a href="${esc(p.page)}" target="_blank" rel="noopener">source</a>` : ''}${p.id && p.id !== current ? ` · <a href="#" id="lbOpen">ouvrir la grotte</a>` : ''}`;
  $('lbOpen')?.addEventListener('click', e => { e.preventDefault(); lbClose(); openDet(p.id, true); });
  $('lbPrev').disabled = $('lbNext').disabled = lbList.length < 2;
}
const lbMove = s => { lbI = (lbI + s + lbList.length) % lbList.length; showLb(); };
const lbClose = () => $('lb').classList.remove('on');
$('lbPrev').onclick = () => lbMove(-1); $('lbNext').onclick = () => lbMove(1); $('lbClose').onclick = lbClose;

// Wikidata: caves (and subclasses) near a point or in a box, with their image and Commons category
const WD = 'https://query.wikidata.org/sparql?format=json&query=';
const wdCache = new Map();
async function wikidata(where, limit){
  const q = `SELECT ?item ?itemLabel ?image ?cat ?coord ?article WHERE { ${where} ?item wdt:P31/wdt:P279* wd:Q35509. OPTIONAL{?item wdt:P18 ?image} OPTIONAL{?item wdt:P373 ?cat} OPTIONAL{?article schema:about ?item; schema:isPartOf <https://fr.wikipedia.org/>} SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". } } LIMIT ${limit}`;
  if (wdCache.has(q)) return wdCache.get(q);
  const r = await fetch(WD + encodeURIComponent(q)).then(r => r.json());
  const out = (r.results?.bindings || []).map(b => {
    const pt = b.coord?.value.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    return {article: b.article?.value, label: b.itemLabel?.value, image: b.image ? decodeURIComponent(b.image.value.split('/FilePath/')[1]) : null, cat: b.cat?.value, lng: pt ? +pt[1] : null, lat: pt ? +pt[2] : null};
  });
  wdCache.set(q, out);
  return out;
}
const near = (lat, lng, r) => `SERVICE wikibase:around { ?item wdt:P625 ?coord. bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral; wikibase:radius "${r}". }`;
const fileKey = p => decodeURIComponent((p.page || p.src || '').split('/').pop()).replace(/^File:/, '').replace(/_/g, ' ').toLowerCase();

// cross-check with the French national cavity inventory (BRGM): a second, independent GPS point
async function brgmCheck(d, isCur){
  try{
    const l = (await geo.cavites(d.latitude, d.longitude, 600)).filter(x => x.type === 'naturelle' && x.latitude);
    if (!isCur() || !l.length) return;
    const o = {lat:+d.latitude, lng:+d.longitude};
    l.forEach(x => { x.d = km(o, {lat:+x.latitude, lng:+x.longitude}) * 1000; x.same = sameName(x.nom, d.name, d.cave?.name || ''); });
    l.sort((a, b) => (b.same - a.same) || a.d - b.d);
    const x = l[0];
    if (!x.same && x.d > 150) return;
    $('brgmSec').innerHTML = `<div class="st"><span class="lab mut">Inventaire national BRGM${x.same ? '' : ' · nom différent'}</span><b>${esc(geo.nice(x.nom))} · ${(+x.latitude).toFixed(6)}, ${(+x.longitude).toFixed(6)}</b><span class="lab soft">${Math.round(x.d)} m du point Grottocenter · repérage : ${esc(x.reperage_geo || 'non précisé')} · <a href="${geo.gmaps(x.latitude, x.longitude)}" target="_blank" rel="noopener">voir ce point</a></span></div>`;
  }catch(e){}
}
// French Wikipedia article of the matching Wikidata item
async function caveWiki(d, isCur){
  try{
    const it = (await wikidata(near(d.latitude, d.longitude, .3), 10)).find(i => i.article && sameName(i.label, d.name, d.cave?.name || ''));
    if (!it || !isCur()) return;
    const t = decodeURIComponent(it.article.split('/wiki/')[1]);
    const s = await fetch(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`).then(r => r.json());
    if (!isCur() || !s.extract || !$('wpCave')) return;
    $('wpCave').innerHTML = `<div class="card"><h3>${esc(s.title)}</h3><div class="meta">Wikipédia</div><div class="body">${esc(s.extract)}</div><div class="links" style="margin:8px 0 0"><a href="${esc(it.article)}" target="_blank" rel="noopener">Lire l’article</a></div></div>`;
  }catch(e){}
}
// a photo belongs to a site only if its title carries a distinctive word of the site name
const GENERIC = new Set('grotte grottes gouffre gouffres scialet scialets aven avens trou trous puits abime abimes baume balme cave caves cavern cueva grotta hohle perte pertes resurgence source tanne creux igue glaciere reseau entree entrees galerie salle chateau ancien ancienne anciens gare usine eglise chapelle maison ferme batiment fort tour moulin hopital ecole centrale mine mines carriere hotel camp village ruine ruines abandonne abandonnee route chemin pont saint sainte mont col lac pic dent roche rocher les des del della with from near avec dans sous sur pour vers ouest nord est sud'.split(' '));
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const nameWords = n => [...new Set(norm(n).replace(/\[.*?\]|\(|\)/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !GENERIC.has(w) && !/^\d+$/.test(w)))];
const sameName = (title, ...names) => { const t = norm(title); return names.some(n => nameWords(n).some(w => t.includes(w))); };
async function sheetPhotos(d, files){
  const el = $('phSec'); if (!el) return;
  const groups = [], seen = new Set();
  const push = (label, items, rank) => { const fresh = items.filter(p => { const k = p.key || fileKey(p); if (seen.has(k)) return false; seen.add(k); return true; }); if (fresh.length){ groups.push([label, fresh, rank]); groups.sort((x, y) => x[2] - y[2]); } };
  const gcItem = (f, title, sub, id) => { const p = gcPhoto(f); return p && {key: p.full, src: p.m, big: p.l, page: p.full, title, sub, credit: 'Grottocenter', id}; };
  let pending = 0;
  const draw = () => {
    if ($('phSec') !== el) return;
    const list = groups.flatMap(g => g[1]);
    el.innerHTML = groups.map(([label, items]) => `<p class="lab mut" style="margin:16px 0 8px">${esc(label)} · ${items.length}</p><div class="gal" data-g="${esc(label)}"></div>`).join('')
      + `<p class="lab mut" style="margin-top:12px">${pending ? 'Recherche d’autres photos' : list.length ? `${list.length} images de cette grotte` : 'Aucune photo trouvée pour cette grotte'}</p>`;
    let off = 0;
    el.querySelectorAll('.gal').forEach((g, i) => { const items = groups[i][1], o = off; off += items.length;
      g.innerHTML = items.map((p, j) => `<figure data-i="${o + j}"><img loading="lazy" src="${esc(p.src)}" alt="${esc(p.title)}"><figcaption>${esc(p.title)}<small>${esc(p.sub || '')}</small></figcaption></figure>`).join('');
      g.onclick = e => { const f = e.target.closest('figure'); if (f) lightbox(list, +f.dataset.i); }; });
    const h = $('heroImg'); if (h) h.onclick = () => list.length && lightbox(list, 0);
    else if (list.length && $('det').querySelector('.hero .nl-placeholder')){
      const hero = $('det').querySelector('.hero');
      hero.innerHTML = `<img src="${esc(list[0].big || list[0].src)}" alt="${esc(list[0].title)}" id="heroImg">`;
      $('heroImg').onclick = () => lightbox(list, 0);
    }
  };
  const step = async (fn) => { pending++; try{ await fn(); }catch(e){} pending--; draw(); };

  // 1. Grottocenter: this entrance
  push('Grottocenter', [d.featuredFile && gcItem(d.featuredFile, d.name, 'photo principale'), ...files.map(f => gcItem(f, f.doc.title || d.name, f.doc.type || ''))].filter(Boolean), 0);
  draw();
  const name = niceName(d.name);
  await Promise.all([
    // 2. Wikidata item for this very cave: close by AND same name, then its image and Commons category
    step(async () => {
      const items = (await wikidata(near(d.latitude, d.longitude, .3), 10)).filter(i => sameName(i.label, d.name, d.cave?.name || ''));
      const imgs = items.filter(i => i.image).map(i => 'File:' + i.image);
      const out = imgs.length ? await commons('titles=' + encodeURIComponent(imgs.join('|'))) : [];
      const cats = [...new Set(items.map(i => i.cat).filter(Boolean))].slice(0, 2);
      for (const c of cats) out.push(...(await commons(`generator=categorymembers&gcmtype=file&gcmlimit=80&gcmtitle=${encodeURIComponent('Category:' + c)}`)).filter(p => sameName(p.title, d.name)));
      push('Wikidata / catégorie Commons', out.map(p => ({...p, sub: 'Commons · ' + (items[0]?.label || 'Wikidata')})), 1);
    }),
    // 3. Commons: only photos naming this cave, and geotagged close to it when they carry a position
    step(async () => {
      const [close, byName] = await Promise.all([
        commons(`generator=geosearch&ggsnamespace=6&ggscoord=${d.latitude}|${d.longitude}&ggsradius=500&ggslimit=100`),
        commons(`generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch=${encodeURIComponent('"' + name + '"')}`)
      ]);
      const here = p => p.lat == null || km({lat:d.latitude, lng:d.longitude}, {lat:p.lat, lng:p.lng}) < 1;
      push('Commons · cette grotte', [...close, ...byName].filter(p => sameName(p.title, d.name) && here(p)).map(p => ({...p, sub: 'Commons · nom de la grotte'})), 3);
    })
  ]);
  draw();
}
async function loadGcPhotos(){
  const todo = filtered().filter(e => !(e.id in imgCache)).sort((a, b) => (b.dataQuality||0) - (a.dataQuality||0)).slice(0, 30);
  const b = $('gcMore'), t = b.querySelector('.nl-btn__t');
  b.setAttribute('aria-busy', 'true'); let n = 0;
  const work = async () => { while (todo.length){ const e = todo.shift(); try{ await featured(e.id); }catch(err){ $('gcInfo').textContent = err.message; todo.length = 0; } t.textContent = `Chargement ${++n}/30`; } };
  await Promise.all([work(), work(), work()]);
  b.removeAttribute('aria-busy'); t.textContent = 'Charger plus de photos';
  drawGc(); render();
}
function drawGc(){
  const rows = filtered(), checked = rows.filter(e => e.id in imgCache), withP = checked.filter(e => imgCache[e.id]);
  $('gcInfo').textContent = `${withP.length} avec photo · ${checked.length} vérifiées · ${rows.length} visibles`;
  gal($('gcGal'), withP.slice(0, 200).map(e => ({id:e.id, src:imgCache[e.id].m, big:imgCache[e.id].l, page:imgCache[e.id].full, title:e.name, sub:[e.city, e.depth ? '−' + fmt(e.depth) + ' m' : ''].filter(Boolean).join(' · '), credit:'Grottocenter'})));
}
async function loadCmZone(){
  const c = map.getCenter(), r = Math.min(10000, Math.round(map.distance(c, map.getBounds().getNorthEast())));
  const b = $('cmLoad'); b.setAttribute('aria-busy', 'true');
  try{
    const bb = map.getBounds();
    const [geo, wd] = await Promise.all([
      commons(`generator=geosearch&ggsnamespace=6&ggscoord=${c.lat.toFixed(5)}|${c.lng.toFixed(5)}&ggsradius=${r}&ggslimit=500`),
      wikidata(`SERVICE wikibase:box { ?item wdt:P625 ?coord. bd:serviceParam wikibase:cornerWest "Point(${bb.getWest().toFixed(4)} ${bb.getSouth().toFixed(4)})"^^geo:wktLiteral. bd:serviceParam wikibase:cornerEast "Point(${bb.getEast().toFixed(4)} ${bb.getNorth().toFixed(4)})"^^geo:wktLiteral. }`, 400).catch(() => [])
    ]);
    const withImg = wd.filter(i => i.image);
    const wdImgs = [];
    for (let i = 0; i < withImg.length && i < 150; i += 50){
      const chunk = withImg.slice(i, i + 50);
      const res = await commons('titles=' + encodeURIComponent(chunk.map(x => 'File:' + x.image).join('|')));
      res.forEach(p => { const src = chunk.find(x => x.image.replace(/_/g, ' ').toLowerCase() === p.title.toLowerCase() + p.page.slice(p.page.lastIndexOf('.')).toLowerCase()) || {}; wdImgs.push({...p, lat: p.lat ?? src.lat, lng: p.lng ?? src.lng, title: src.label || p.title}); });
    }
    const seenK = new Set();
    const out = [...wdImgs, ...geo.filter(p => caveKw.test(p.title))].filter(p => { const k = fileKey(p); if (seenK.has(k)) return false; seenK.add(k); return true; })
      .map(p => { const n = p.lat != null ? nearest(p.lat, p.lng, .15) : null; return {...p, id:n?.id, sub: n ? 'près de ' + n.name : 'grotte absente de la carte'}; });
    $('cmInfo').textContent = out.length ? `${out.length} photos de grottes dans cette zone (Wikidata + Commons)` : 'Aucune photo géolocalisée ici. Essaie une autre zone.';
    gal($('cmGal'), out);
  }catch(e){ $('cmInfo').textContent = 'Wikimedia Commons ne répond pas. Réessaie plus tard.'; }
  b.removeAttribute('aria-busy');
}
$('gcMore').onclick = loadGcPhotos;
$('cmLoad').onclick = loadCmZone;

// ---------- Saved ----------
let favF = 'all';
function setFav(d, status){
  const cur = favs[d.id];
  if (cur?.status === status) delete favs[d.id];
  else favs[d.id] = {id:d.id, name:d.name, lat:d.latitude, lng:d.longitude, depth:d.cave?.depth, length:d.cave?.length, city:d.city, status, note:cur?.note || '', added:cur?.added || new Date().toISOString(), done: status === 'done' ? new Date().toLocaleDateString('fr-FR') : null};
  store.set('gc-fav', favs);
  renderFav(); openDet(d.id);
}
function renderFav(){
  const l = Object.values(favs);
  $('favN').textContent = l.length ? `(${l.length})` : '';
  const shown = l.filter(f => favF === 'all' || f.status === favF).sort((a, b) => a.status.localeCompare(b.status) || a.name.localeCompare(b.name));
  $('favList').innerHTML = shown.length ? shown.map((f, i) => row({id:f.id, name:f.name, city:f.city, depth:f.depth, length:f.length, caveName: f.done ? 'faite le ' + f.done : (f.note || '').slice(0, 40)}, i)).join('')
    : '<p class="empty">Rien d’enregistré. Ouvre une grotte et appuie sur À faire.</p>';
}
$('favList').addEventListener('click', e => { const r = e.target.closest('.it'); if (r) openDet(+r.dataset.id, true); });
$('favFilter').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; favF = c.dataset.f; document.querySelectorAll('#favFilter .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderFav(); });
const slug = s => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'cave';
const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const gpx = pts => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Cave Index" xmlns="http://www.topografix.com/GPX/1/1">\n` +
  pts.map(p => `<wpt lat="${p.lat}" lon="${p.lng}"><name>${xml(p.name)}</name><desc>${xml([p.depth ? 'Profondeur ' + p.depth + ' m' : '', p.length ? 'Développement ' + p.length + ' m' : '', p.note || ''].filter(Boolean).join(' · '))}</desc><link href="${GC}/ui/entrances/${p.id}"><text>Grottocenter</text></link><sym>Cave</sym></wpt>`).join('\n') + '\n</gpx>';
function download(name, text){ const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'application/gpx+xml'})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
$('gpxAll').onclick = () => { const l = Object.values(favs).filter(f => favF === 'all' || f.status === favF); if (l.length) download('saved-caves.gpx', gpx(l)); };
$('jsonCopy').onclick = e => navigator.clipboard?.writeText(JSON.stringify(favs)).then(() => e.target.textContent = 'Sauvegarde copiée', () => {});
$('jsonLoad').onclick = () => { const b = $('jsonBox');
  if (b.hidden){ b.hidden = false; b.focus(); return; }
  try{ const o = JSON.parse(b.value); if (!o || typeof o !== 'object') throw 0; Object.assign(favs, o); store.set('gc-fav', favs); renderFav(); render(); b.value = ''; b.hidden = true; }
  catch(e){ b.value = ''; b.placeholder = 'Sauvegarde illisible. Recolle-la.'; } };

// ---------- Tabs, sheet, help ----------
document.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs [data-t]').forEach(x => x.setAttribute('aria-selected', x === b));
  ['list', 'photo', 'fav'].forEach(t => $('p-' + t).hidden = t !== b.dataset.t);
  if (b.dataset.t === 'photo') drawGc();
  if (mobile() && sheet === 0) setSheet(1);
});
const sheets = ['148px', '46vh', 'calc(100% - 24px)'];
let sheet = 1;
function setSheet(i){ sheet = i; document.documentElement.style.setProperty('--sheet', sheets[i]); $('handle').setAttribute('aria-label', ['Afficher la liste', 'Agrandir la liste', 'Réduire la liste'][i]); setTimeout(() => map.invalidateSize(), 320); }
$('handle').onclick = () => setSheet((sheet + 1) % 3);
let y0 = null;
$('handle').addEventListener('touchstart', e => y0 = e.touches[0].clientY, {passive:true});
$('handle').addEventListener('touchend', e => { if (y0 == null) return; const dy = e.changedTouches[0].clientY - y0; y0 = null; if (Math.abs(dy) > 30){ setSheet(Math.max(0, Math.min(2, sheet + (dy < 0 ? 1 : -1)))); } });
setSheet(1);
const help = on => { $('help').classList.toggle('on', on); if (on) $('helpGo').focus(); else store.set('gc-help', 1); };
$('helpBtn').onclick = () => help(true);
$('helpX').onclick = $('helpGo').onclick = () => help(false);
if (!store.get('gc-help', 0)) help(true);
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
  const [caves, places] = await Promise.all([
    api('/advanced-search', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({query:q, entity:'entrances', size:12})}).then(r => r.results || []).catch(() => []),
    fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=4&q=${encodeURIComponent(q)}`).then(r => r.json()).catch(() => [])
  ]);
  if ($('q').value.trim() !== q) return;
  box.innerHTML = caves.map(c => `<button data-id="${esc(c.id)}" data-ll="${+c.latitude},${+c.longitude}"><b>${esc(c.name)}</b><span class="lab">Grotte · ${esc(c.city || '')}${c.cave?.depth ? ' · −' + fmt(c.cave.depth) + ' m' : ''}${c.cave?.length ? ' · ' + fmt(c.cave.length) + ' m de long' : ''}</span></button>`).join('')
    + places.map(p => `<button data-ll="${+p.lat},${+p.lon}"><b>${esc(p.display_name.split(',').slice(0, 2).join(','))}</b><span class="lab">Lieu · ${esc(p.display_name.split(',').slice(2, 4).join(','))}</span></button>`).join('')
    || '<button class="lab mut" disabled>Aucun résultat</button>';
}
$('q').addEventListener('input', () => { clearTimeout(sT); sT = setTimeout(search, 400); });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter'){ clearTimeout(sT); search(); } if (e.key === 'Escape') $('results').hidden = true; });
$('results').addEventListener('click', e => {
  const r = e.target.closest('[data-ll]'); if (!r) return;
  $('results').hidden = true; $('q').blur();
  const [la, lo] = r.dataset.ll.split(',').map(Number);
  if (r.dataset.id) openDet(+r.dataset.id, true); else { closeDet(); map.flyTo([la, lo], 13, {duration:.6}); }
});
document.addEventListener('click', e => { if (!e.target.closest('.search')) $('results').hidden = true; });
$('rand').onclick = async () => { try{ const r = await api('/entrances/findRandom'); openDet(+r.id, true); }catch(e){ $('hudCount').textContent = e.message; } };
// my position: live dot + accuracy, distance in list, "closest to me" sort
let me = null, meDot = null, meAcc = null, watch = null, follow = false;
function onPos(p){
  me = {lat: p.coords.latitude, lng: p.coords.longitude};
  const ll = [me.lat, me.lng];
  if (!meDot){
    meAcc = L.circle(ll, {radius: p.coords.accuracy, color:'#ececee', weight:1, fillColor:'#ececee', fillOpacity:.12, interactive:false}).addTo(map);
    meDot = L.circleMarker(ll, {radius:8, color:'#050506', weight:3, fillColor:'#ececee', fillOpacity:1, interactive:false, pane:'markerPane'}).addTo(map);
  } else { meDot.setLatLng(ll); meAcc.setLatLng(ll).setRadius(p.coords.accuracy); }
  if (follow){ follow = false; closeDet(); map.flyTo(ll, Math.max(map.getZoom(), 12), {duration:.6}); }
  $('meOpt').disabled = false;
  if ($('sort').value === 'me') render();
}
function locate(fly){
  if (!navigator.geolocation){ $('hudCount').textContent = 'Localisation non disponible'; return; }
  follow = fly;
  if (me && fly){ follow = false; closeDet(); map.flyTo([me.lat, me.lng], Math.max(map.getZoom(), 12), {duration:.6}); }
  if (watch == null) watch = navigator.geolocation.watchPosition(onPos, e => { $('hudCount').textContent = e.code === 1 ? 'Localisation bloquée. Autorise-la dans Réglages' : 'Position indisponible'; watch = null; }, {enableHighAccuracy:true, maximumAge:15000});
  store.set('gc-loc', 1);
}
$('me').onclick = () => locate(true);
locate(!window.sharedView && !new URLSearchParams(location.search).get('cave')); // center on me at start, unless coming from another tab or a deep link

window.caveIndex = {open: openDet};
const deep = +new URLSearchParams(location.search).get('cave'); if (deep) setTimeout(() => openDet(deep, true), 300);
renderFav();
load();
}

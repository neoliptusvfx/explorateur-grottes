/* Cave Index · live Grottocenter + Wikimedia Commons explorer */
{
const API = 'https://api.grottocenter.org/api/v1';
const GC = 'https://grottocenter.org';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => n == null ? '–' : Number(n).toLocaleString('en-GB').replace(/,/g, ' ');
const store = {
  get(k, d){ try{ return JSON.parse(localStorage.getItem(k)) ?? d }catch(e){ return d } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)) }catch(e){} }
};
const mobile = () => matchMedia('(max-width:820px)').matches;

// ---------- API ----------
async function api(path, opts){
  const r = await fetch(API + path, opts);
  const rem = r.headers.get('RateLimit-Remaining');
  if (rem != null && !path.startsWith('/geoloc')) $('rate').textContent = `${rem} req left`;
  if (r.status === 429){ const w = r.headers.get('Retry-After'); throw new Error(`Grottocenter limit reached. Retry in ${w ? Math.ceil(w/60) + ' min' : 'a few minutes'}.`); }
  if (!r.ok) throw new Error('API error ' + r.status);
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
  'Night topo': L.tileLayer(topoUrl, {maxZoom:17, attribution:'© OpenStreetMap, SRTM, OpenTopoMap', mode:'night'}),
  'Night IGN': L.tileLayer(ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), {maxZoom:19, attribution:'© IGN', mode:'night'}),
  'Aerial (mono)': L.tileLayer(ign('ORTHOIMAGERY.ORTHOPHOTOS'), {maxZoom:19, attribution:'© IGN', mode:'mono'}),
  'Satellite (mono)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom:19, attribution:'© Esri', mode:'mono'}),
  'Topo (colour)': L.tileLayer(topoUrl, {maxZoom:17, attribution:'© OpenStreetMap, SRTM, OpenTopoMap', mode:''})
};
const view = store.get('gc-view', {c:[45.38,5.82], z:11});
const layerName = store.get('gc-layer', 'Night topo');
const map = L.map('map', {preferCanvas:true, center:view.c, zoom:view.z, zoomControl:!mobile(), layers:[base[layerName] || base['Night topo']]});
const setMode = l => { const el = $('map'); el.classList.remove('night','mono'); if (l.options.mode) el.classList.add(l.options.mode); };
setMode(base[layerName] || base['Night topo']);
map.on('baselayerchange', e => { setMode(e.layer); store.set('gc-layer', e.name); });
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
const radius = d => !d ? 3 : d < 100 ? 4 : d < 300 ? 6 : d < 700 ? 8 : d < 1000 ? 10 : 12;
const alpha = d => !d ? .35 : d < 100 ? .55 : d < 300 ? .7 : d < 700 ? .85 : 1;

let timer, ctrl;
async function load(){
  const b = map.getBounds(), sw = b.getSouthWest(), ne = b.getNorthEast();
  const area = (ne.lat-sw.lat)*111 * (ne.lng-sw.lng)*111*Math.cos(map.getCenter().lat*Math.PI/180);
  store.set('gc-view', {c:[map.getCenter().lat, map.getCenter().lng], z:map.getZoom()});
  if (area > 34000){ $('zoomMsg').hidden = false; render(); return; }
  $('zoomMsg').hidden = true;
  $('hudCount').textContent = 'Loading';
  ctrl?.abort(); ctrl = new AbortController();
  try{
    const q = `sw_lat=${sw.lat.toFixed(5)}&sw_lng=${sw.lng.toFixed(5)}&ne_lat=${ne.lat.toFixed(5)}&ne_lng=${ne.lng.toFixed(5)}`;
    (await api('/geoloc/entrances?' + q, {signal: ctrl.signal})).forEach(e => all.set(e.id, e));
    render();
  }catch(e){ if (e.name !== 'AbortError') $('hudCount').textContent = e.message; }
}
map.on('moveend', () => { clearTimeout(timer); timer = setTimeout(load, 300); });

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
  out.sort((a, b) => s === 'name' ? a.name.localeCompare(b.name) : s === 'dist' ? a.dist-b.dist : (b[s]||0)-(a[s]||0));
  return out;
}

const thumb = (id, label) => imgCache[id] ? `<span class="th"><img src="${esc(imgCache[id].m)}" alt="" loading="lazy"></span>` : `<span class="th"><span>${label}</span></span>`;
const row = (e, i) => `<button class="it" data-id="${e.id}">
  ${thumb(e.id, '#' + String(i + 1).padStart(3, '0'))}
  <span><b>${favs[e.id] ? (favs[e.id].status === 'done' ? '✓ ' : '+ ') : ''}${esc(e.name)}</b>
  <span class="m">${esc(e.city || '')}${e.caveName && e.caveName !== e.name ? ' · ' + esc(e.caveName) : ''}${e.aestheticism ? ' · ' + e.aestheticism + '/10' : ''}</span></span>
  <span class="d">${e.depth ? '−' + fmt(e.depth) + ' m' : '–'}<small>${e.length ? fmt(e.length) + ' m long' : ''}</small></span></button>`;

function render(){
  const rows = filtered();
  layer.clearLayers();
  rows.forEach(e => {
    const f = favs[e.id], sel = current === e.id;
    const m = L.circleMarker([e.latitude, e.longitude], {radius: radius(e.depth), stroke: !!f || sel, color: sel ? '#ff2a2a' : '#ececee', weight: 2, fillColor: sel ? '#ff2a2a' : '#ececee', fillOpacity: sel ? 1 : alpha(e.depth)});
    m.bindTooltip(() => (imgCache[e.id] ? `<img src="${esc(imgCache[e.id].m)}" alt="">` : '') + `${esc(e.name)}<br><small>${e.depth ? '−' + fmt(e.depth) + ' M' : ''}${e.length ? ' · ' + fmt(e.length) + ' M LONG' : ''}</small>`, {direction:'top', offset:[0, -6]});
    m.on('click', () => openDet(e.id));
    m.addTo(layer);
  });
  const n = fmt(rows.length);
  $('stat').textContent = `${n} caves`;
  $('hudCount').textContent = `${n} entrances in view`;
  $('list').innerHTML = rows.length ? rows.slice(0, 300).map(row).join('') + (rows.length > 300 ? '<p class="empty lab">First 300 shown. Zoom in or filter.</p>' : '')
    : '<p class="empty">No cave matches here. Move the map or loosen the filters.</p>';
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
const day = d => d ? new Date(d).toLocaleDateString('en-GB') : '';
const time = t => t ? t.replace(/:00$/, '').replace(/^0?(\d+):/, '$1h') : '';
const btn = (id, n, t, main) => `<button class="nl-btn nl-btn--block${main ? ' nl-btn--main' : ''}" id="${id}"><span class="nl-btn__tx"></span><span class="nl-btn__n">${n}</span><span class="nl-btn__t">${t}</span><span class="nl-btn__ar"><i>→</i></span></button>`;
const abtn = (href, n, t) => `<a class="nl-btn nl-btn--block" href="${esc(href)}" target="_blank" rel="noopener"><span class="nl-btn__tx"></span><span class="nl-btn__n">${n}</span><span class="nl-btn__t">${t}</span><span class="nl-btn__ar"><i>→</i></span></a>`;

async function openDet(id, fly){
  const box = $('det');
  current = id; render();
  box.classList.add('on');
  box.innerHTML = `<div class="dbar"><button class="lab" id="xDet">← Map</button><span class="lab mut">Loading sheet</span></div>`;
  $('xDet').onclick = closeDet;
  let d;
  try{ d = await getEntrance(id); }catch(e){ box.insertAdjacentHTML('beforeend', `<p class="empty">${esc(e.message)}</p>`); return; }
  if (current !== id) return;
  if (fly) map.flyTo([d.latitude, d.longitude], Math.max(map.getZoom(), 14), {duration:.6});
  if (!all.has(d.id)) all.set(d.id, {id:d.id, name:d.name, city:d.city, caveId:d.cave?.id, caveName:d.cave?.name, depth:d.cave?.depth, length:d.cave?.length, latitude:d.latitude, longitude:d.longitude});
  const c = d.cave || {}, f = favs[d.id];
  const ll = `${(+d.latitude).toFixed(5)}, ${(+d.longitude).toFixed(5)}`;
  const dangers = [['dangerFlooding','Flood risk'],['dangerCo2','CO₂'],['dangerRockfall','Rockfall'],['dangerPollution','Pollution'],['isSensitive','Sensitive site'],['hasRules','Access rules']].filter(([k]) => d[k]);
  const notes = [['hasBat','Bats'],['needCleanGear','Clean gear'],['needStayOnTrail','Stay on trail']].filter(([k]) => d[k]);
  const coms = (d.comments || []).filter(x => !x.isDeleted);
  const avg = k => { const v = coms.map(x => x[k]).filter(Boolean); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
  const trail = coms.map(x => x.eTTrail).find(Boolean), under = coms.map(x => x.eTUnderground).find(Boolean);
  const files = [...(d.documents || []), ...(d.caveDocuments || [])].flatMap(doc => (doc.files || []).filter(fl => fl.thumbnails).map(fl => ({...fl, doc})));
  imgCache[d.id] = gcPhoto(d.featuredFile); saveImg();
  const img = d.featuredFile?.thumbnails?.large || files.find(x => !/topo/i.test(x.doc.type || ''))?.thumbnails?.large;
  const q = d.dataQuality || {};
  const qn = {general:'General', location:'Access', description:'Description', document:'Documents', rigging:'Rigging', history:'History', comment:'Logs'};
  const live = a => a.filter(x => !x.isDeleted);
  const secs = [
    ['access', 'Access', live(d.locations || []).map(x => card(x.title, x, x.body))],
    ['desc', 'Description', live(d.descriptions || []).map(x => card(x.title, x, x.body))],
    ['rig', 'Rigging', live(d.riggings || []).map(x => `<div class="card"><h3>${esc(x.title || 'Rigging')}</h3><div class="meta">${who(x.author)} · ${day(x.dateInscription)}</div><div class="scroll"><table class="rig"><thead><tr><th>Obstacle</th><th>Rope</th><th>Anchors</th><th>Notes</th></tr></thead><tbody>${(x.obstacles || []).map(o => `<tr><td>${esc(o.obstacle)}</td><td>${esc(o.rope)}</td><td>${esc(o.anchor)}</td><td>${esc(o.observation)}</td></tr>`).join('')}</tbody></table></div></div>`)],
    ['photos', 'Photos', ['<div id="phSec"><p class="lab mut">Searching photos</p></div>']],
    ['logs', 'Logs', coms.map(x => card(x.title, x, x.body, [x.aestheticism && `rating ${x.aestheticism}/10`, x.caving && `difficulty ${x.caving}/10`, x.eTTrail && `walk ${time(x.eTTrail)}`, x.eTUnderground && `inside ${time(x.eTUnderground)}`].filter(Boolean).join(' · ')))],
    ['history', 'History', live(d.histories || []).map(x => card(null, x, x.body))],
    ['docs', 'Documents', [...(d.documents || []), ...(d.caveDocuments || [])].map(doc => `<div class="card"><h3>${esc(doc.title)}</h3><div class="meta">${esc(doc.type || '')}${doc.datePublication ? ' · ' + esc(String(doc.datePublication).slice(0, 4)) : ''}</div>${doc.description ? `<div class="body">${md(doc.description)}</div>` : ''}<div class="links" style="margin:8px 0 0"><a href="${GC}/ui/documents/${doc.id}" target="_blank" rel="noopener">Open document</a></div></div>`)],
    ['network', 'Network', c.entrances?.length > 1 ? ['<div id="netSec" class="list netl"></div>'] : []],
    ['data', 'Sheet quality', [`${Object.entries(q.categories || {}).map(([k, v]) => `<div class="q"><span class="lab mut" style="background:none;height:auto">${qn[k] || esc(k)}</span><span><i style="width:${+v || 0}%"></i></span><b>${+v || 0}</b></div>`).join('')}<p class="lab mut" style="margin-top:16px">Created by ${who(d.author)} ${day(d.dateInscription)}${d.reviewer ? ` · reviewed by ${who(d.reviewer)} ${day(d.dateReviewed)}` : ''}</p><div class="links" style="margin:8px 0 0"><a href="${GC}/ui/entrances/${d.id}" target="_blank" rel="noopener">Complete this sheet on Grottocenter</a></div>`]]
  ].filter(s => s[2].length);
  const stat = (l, v) => v ? `<div><span class="lab mut">${l}</span><b>${v}</b></div>` : '';

  box.innerHTML = `
  <div class="dbar"><button class="lab" id="xDet">← Map</button><span class="lab mut">GC #${d.id}</span><span class="lab ${f ? '' : 'mut'}">${f ? (f.status === 'done' ? '✓ Done' : '+ To do') : ''}</span></div>
  <nav class="dnav lab">${secs.map(s => `<a href="#s-${s[0]}">${s[1]}</a>`).join('')}</nav>
  <div class="hero">${img ? `<img src="${esc(img)}" alt="${esc(d.name)}" id="heroImg">` : '<span class="nl-placeholder">[ no photo ]</span>'}</div>
  <div class="dh">
    <div class="lab mut">${esc(d.country)} · ${(d.massifs || []).map(m => esc(m.name)).join(', ') || esc(d.region || '')}</div>
    <h1 style="${d.name.length > 28 ? 'font-size:clamp(32px,7vw,48px)' : ''}">${esc(d.name)}</h1>
    <div class="lab soft">${esc(d.city)}${d.county ? ' · ' + esc(d.county) : ''}${c.name && c.name !== d.name ? ' · network ' + esc(c.name) : ''}</div>
  </div>
  <div class="stats">
    ${stat('Depth', c.depth ? '−' + fmt(c.depth) + ' m' : '–')}${stat('Length', c.length ? fmt(c.length) + ' m' : '–')}
    ${stat('Altitude', d.altitude ? fmt(d.altitude) + ' m' : '–')}${stat('Entrances', c.nbEntrances || 1)}
    ${stat('Rating', avg('aestheticism') && avg('aestheticism') + '/10')}${stat('Difficulty', avg('caving') && avg('caving') + '/10')}
    ${stat('Walk in', time(trail))}${stat('Inside', time(under))}
    ${stat('Temp', c.temperature && c.temperature + ' °C')}${stat('Found', d.discoveryYear)}
  </div>
  <div class="haz lab">${dangers.map(([, t]) => `<span class="w">${t}</span>`).join('')}${c.isDiving ? '<span class="w">Sumps (diving)</span>' : ''}${notes.map(([, t]) => `<span>${t}</span>`).join('')}${d.isTouristic ? '<span>Show cave</span>' : ''}${!dangers.length && !c.isDiving ? '<span class="mut">No hazard listed</span>' : ''}</div>
  <div class="acts">
    ${btn('fTodo', '01', f?.status === 'todo' ? 'Saved · remove' : 'Save to do', !f)}
    <div class="acts2">${abtn(`https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}`, '02', 'Route')}${btn('fDone', '03', f?.status === 'done' ? 'Undo' : 'Done')}</div>
  </div>
  <div class="links"><button id="cpy">Copy GPS ${esc(ll)}</button><button id="gpx1">GPX</button><a href="https://www.geoportail.gouv.fr/carte?c=${d.longitude},${d.latitude}&z=16&l0=GEOGRAPHICALGRIDSYSTEMS.MAPS.SCAN25TOUR::GEOPORTAIL:OGC:WMTS(1)&permalink=yes" target="_blank" rel="noopener">IGN map</a><a href="${GC}/ui/entrances/${d.id}" target="_blank" rel="noopener">Grottocenter</a><a href="https://www.google.com/search?q=${encodeURIComponent(d.name + ' ' + (d.city || '') + ' spéléo')}" target="_blank" rel="noopener">Web</a></div>
  ${f ? `<div class="note"><label class="lab mut" for="note">My note</label><textarea id="note" placeholder="Gear, team, planned date">${esc(f.note || '')}</textarea></div>` : ''}
  ${secs.map((s, i) => `<section class="sec" id="s-${s[0]}"><h2><span class="lab">${String(i + 1).padStart(2, '0')}</span>${s[1]}</h2>${s[2].join('')}</section>`).join('')}
  <div style="height:96px"></div>`;
  box.scrollTop = 0;
  $('xDet').onclick = closeDet;
  $('heroImg')?.addEventListener('error', e => e.target.replaceWith(Object.assign(document.createElement('span'), {className:'nl-placeholder', textContent:'[ photo unavailable ]'})));
  $('fTodo').onclick = () => setFav(d, 'todo');
  $('fDone').onclick = () => setFav(d, 'done');
  $('cpy').onclick = e => navigator.clipboard?.writeText(ll).then(() => e.target.textContent = 'Copied', () => {});
  $('gpx1').onclick = () => download(`${slug(d.name)}.gpx`, gpx([{id:d.id, name:d.name, lat:d.latitude, lng:d.longitude, depth:c.depth, length:c.length, note:f?.note}]));
  $('note')?.addEventListener('input', e => { favs[d.id].note = e.target.value; store.set('gc-fav', favs); });
  box.querySelector('.dnav').addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); box.querySelector(a.getAttribute('href'))?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); });
  network(d);
  sheetPhotos(d, files);
}
const card = (title, x, body, extra) => `<div class="card">${title ? `<h3>${esc(title)}</h3>` : ''}<div class="meta">${who(x.author)}${x.dateInscription ? ' · ' + day(x.dateInscription) : ''}${extra ? ' · ' + esc(extra) : ''}${x.language && x.language !== 'fra' ? ' · ' + esc(x.language) : ''}</div><div class="body">${md(body)}</div></div>`;
function network(d){
  const el = $('netSec'); if (!el) return;
  const ids = d.cave.entrances.filter(i => i !== d.id);
  el.innerHTML = ids.map((i, n) => { const e = all.get(i);
    return e ? row({...e, caveName: km({lat:d.latitude, lng:d.longitude}, {lat:e.latitude, lng:e.longitude}).toFixed(1) + ' km away'}, n)
      : `<button class="it" data-id="${i}"><span class="th"><span>#${String(n + 1).padStart(3, '0')}</span></span><span><b>Entrance ${i}</b><span class="m">Outside loaded area</span></span><span class="d"></span></button>`; }).join('');
  el.onclick = e => { const r = e.target.closest('.it'); if (r) openDet(+r.dataset.id, true); };
}
function closeDet(){ $('det').classList.remove('on'); current = null; render(); }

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
  $('lbCap').innerHTML = `<b>${esc(p.title)}</b>${esc(p.credit || '')}${p.page ? ` · <a href="${esc(p.page)}" target="_blank" rel="noopener">source</a>` : ''}${p.id && p.id !== current ? ` · <a href="#" id="lbOpen">open cave</a>` : ''}`;
  $('lbOpen')?.addEventListener('click', e => { e.preventDefault(); lbClose(); openDet(p.id, true); });
  $('lbPrev').disabled = $('lbNext').disabled = lbList.length < 2;
}
const lbMove = s => { lbI = (lbI + s + lbList.length) % lbList.length; showLb(); };
const lbClose = () => $('lb').classList.remove('on');
$('lbPrev').onclick = () => lbMove(-1); $('lbNext').onclick = () => lbMove(1); $('lbClose').onclick = lbClose;

async function sheetPhotos(d, files){
  const el = $('phSec'); if (!el) return;
  const seen = new Set(), gc = [];
  const add = (f, title, sub) => { const p = gcPhoto(f); if (!p || seen.has(p.full)) return; seen.add(p.full); gc.push({src:p.m, big:p.l, page:p.full, title, sub:'Grottocenter' + (sub ? ' · ' + sub : ''), credit:'Grottocenter'}); };
  if (d.featuredFile) add(d.featuredFile, d.name, 'main photo');
  files.forEach(f => add(f, f.doc.title || d.name, f.doc.type || ''));
  const draw = (cm, busy) => {
    const list = [...gc, ...cm];
    el.innerHTML = (list.length ? '<div class="gal"></div>' : '') + `<p class="lab mut">${busy ? 'Searching Wikimedia Commons' : list.length ? `${list.length} images · Commons results may show nearby caves` : 'No photo for this cave yet'}</p>`;
    if (list.length) gal(el.querySelector('.gal'), list);
    $('heroImg') && ($('heroImg').onclick = () => list.length && lightbox(list, 0));
  };
  draw([], true);
  const cm = [];
  try{
    const [near, named] = await Promise.all([
      commons(`generator=geosearch&ggsnamespace=6&ggscoord=${d.latitude}|${d.longitude}&ggsradius=300&ggslimit=40`),
      commons(`generator=search&gsrnamespace=6&gsrlimit=15&gsrsearch=${encodeURIComponent('"' + niceName(d.name) + '"')}`)
    ]);
    const s2 = new Set();
    for (const p of [...near.map(p => ({...p, sub:'Commons · within 300 m'})), ...named.map(p => ({...p, sub:'Commons · name match'}))]){ if (!s2.has(p.page)){ s2.add(p.page); cm.push(p); } }
  }catch(e){}
  if ($('phSec') === el) draw(cm, false);
}
async function loadGcPhotos(){
  const todo = filtered().filter(e => !(e.id in imgCache)).sort((a, b) => (b.dataQuality||0) - (a.dataQuality||0)).slice(0, 30);
  const b = $('gcMore'), t = b.querySelector('.nl-btn__t');
  b.setAttribute('aria-busy', 'true'); let n = 0;
  const work = async () => { while (todo.length){ const e = todo.shift(); try{ await featured(e.id); }catch(err){ $('gcInfo').textContent = err.message; todo.length = 0; } t.textContent = `Loading ${++n}/30`; } };
  await Promise.all([work(), work(), work()]);
  b.removeAttribute('aria-busy'); t.textContent = 'Load more photos';
  drawGc(); render();
}
function drawGc(){
  const rows = filtered(), checked = rows.filter(e => e.id in imgCache), withP = checked.filter(e => imgCache[e.id]);
  $('gcInfo').textContent = `${withP.length} with photo · ${checked.length} checked · ${rows.length} in view`;
  gal($('gcGal'), withP.slice(0, 200).map(e => ({id:e.id, src:imgCache[e.id].m, big:imgCache[e.id].l, page:imgCache[e.id].full, title:e.name, sub:[e.city, e.depth ? '−' + fmt(e.depth) + ' m' : ''].filter(Boolean).join(' · '), credit:'Grottocenter'})));
}
async function loadCmZone(){
  const c = map.getCenter(), r = Math.min(10000, Math.round(map.distance(c, map.getBounds().getNorthEast())));
  const b = $('cmLoad'); b.setAttribute('aria-busy', 'true');
  try{
    const out = (await commons(`generator=geosearch&ggsnamespace=6&ggscoord=${c.lat.toFixed(5)}|${c.lng.toFixed(5)}&ggsradius=${r}&ggslimit=500`)).filter(p => caveKw.test(p.title))
      .map(p => { const n = p.lat != null ? nearest(p.lat, p.lng, .5) : null; return {...p, id:n?.id, sub: n ? 'near ' + n.name : 'unidentified cave'}; });
    $('cmInfo').textContent = out.length ? `${out.length} cave photos within ${(r/1000).toFixed(1)} km` : 'No geotagged cave photo here. Try another area.';
    gal($('cmGal'), out);
  }catch(e){ $('cmInfo').textContent = 'Wikimedia Commons is not answering. Retry later.'; }
  b.removeAttribute('aria-busy');
}
$('gcMore').onclick = loadGcPhotos;
$('cmLoad').onclick = loadCmZone;

// ---------- Saved ----------
let favF = 'all';
function setFav(d, status){
  const cur = favs[d.id];
  if (cur?.status === status) delete favs[d.id];
  else favs[d.id] = {id:d.id, name:d.name, lat:d.latitude, lng:d.longitude, depth:d.cave?.depth, length:d.cave?.length, city:d.city, status, note:cur?.note || '', added:cur?.added || new Date().toISOString(), done: status === 'done' ? new Date().toLocaleDateString('en-GB') : null};
  store.set('gc-fav', favs);
  renderFav(); openDet(d.id);
}
function renderFav(){
  const l = Object.values(favs);
  $('favN').textContent = l.length ? `(${l.length})` : '';
  const shown = l.filter(f => favF === 'all' || f.status === favF).sort((a, b) => a.status.localeCompare(b.status) || a.name.localeCompare(b.name));
  $('favList').innerHTML = shown.length ? shown.map((f, i) => row({id:f.id, name:f.name, city:f.city, depth:f.depth, length:f.length, caveName: f.done ? 'done ' + f.done : (f.note || '').slice(0, 40)}, i)).join('')
    : '<p class="empty">Nothing saved yet. Open a cave and press Save.</p>';
}
$('favList').addEventListener('click', e => { const r = e.target.closest('.it'); if (r) openDet(+r.dataset.id, true); });
$('favFilter').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; favF = c.dataset.f; document.querySelectorAll('#favFilter .chip').forEach(x => x.setAttribute('aria-pressed', x === c)); renderFav(); });
const slug = s => s.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'cave';
const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const gpx = pts => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Cave Index" xmlns="http://www.topografix.com/GPX/1/1">\n` +
  pts.map(p => `<wpt lat="${p.lat}" lon="${p.lng}"><name>${xml(p.name)}</name><desc>${xml([p.depth ? 'Depth ' + p.depth + ' m' : '', p.length ? 'Length ' + p.length + ' m' : '', p.note || ''].filter(Boolean).join(' · '))}</desc><link href="${GC}/ui/entrances/${p.id}"><text>Grottocenter</text></link><sym>Cave</sym></wpt>`).join('\n') + '\n</gpx>';
function download(name, text){ const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:'application/gpx+xml'})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
$('gpxAll').onclick = () => { const l = Object.values(favs).filter(f => favF === 'all' || f.status === favF); if (l.length) download('saved-caves.gpx', gpx(l)); };
$('jsonCopy').onclick = e => navigator.clipboard?.writeText(JSON.stringify(favs)).then(() => e.target.textContent = 'Backup copied', () => {});
$('jsonLoad').onclick = () => { const b = $('jsonBox');
  if (b.hidden){ b.hidden = false; b.focus(); return; }
  try{ const o = JSON.parse(b.value); if (!o || typeof o !== 'object') throw 0; Object.assign(favs, o); store.set('gc-fav', favs); renderFav(); render(); b.value = ''; b.hidden = true; }
  catch(e){ b.value = ''; b.placeholder = 'Unreadable backup. Paste it again.'; } };

// ---------- Tabs, sheet, help ----------
document.querySelectorAll('.tabs [data-t]').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs [data-t]').forEach(x => x.setAttribute('aria-selected', x === b));
  ['list', 'photo', 'fav'].forEach(t => $('p-' + t).hidden = t !== b.dataset.t);
  if (b.dataset.t === 'photo') drawGc();
  if (mobile() && sheet === 0) setSheet(1);
});
const sheets = ['148px', '46vh', 'calc(100% - 24px)'];
let sheet = 1;
function setSheet(i){ sheet = i; document.documentElement.style.setProperty('--sheet', sheets[i]); $('handle').setAttribute('aria-label', ['Show the list', 'Expand the list', 'Collapse the list'][i]); setTimeout(() => map.invalidateSize(), 320); }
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
  box.hidden = false; box.innerHTML = '<button class="lab mut" disabled>Searching</button>';
  const [caves, places] = await Promise.all([
    api('/advanced-search', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({query:q, entity:'entrances', size:12})}).then(r => r.results || []).catch(() => []),
    fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=4&q=${encodeURIComponent(q)}`).then(r => r.json()).catch(() => [])
  ]);
  if ($('q').value.trim() !== q) return;
  box.innerHTML = caves.map(c => `<button data-id="${esc(c.id)}" data-ll="${+c.latitude},${+c.longitude}"><b>${esc(c.name)}</b><span class="lab">Cave · ${esc(c.city || '')}${c.cave?.depth ? ' · −' + fmt(c.cave.depth) + ' m' : ''}${c.cave?.length ? ' · ' + fmt(c.cave.length) + ' m long' : ''}</span></button>`).join('')
    + places.map(p => `<button data-ll="${+p.lat},${+p.lon}"><b>${esc(p.display_name.split(',').slice(0, 2).join(','))}</b><span class="lab">Place · ${esc(p.display_name.split(',').slice(2, 4).join(','))}</span></button>`).join('')
    || '<button class="lab mut" disabled>Nothing found</button>';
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
$('me').onclick = () => navigator.geolocation?.getCurrentPosition(p => { closeDet(); map.flyTo([p.coords.latitude, p.coords.longitude], 12, {duration:.6}); }, () => $('hudCount').textContent = 'Position unavailable');

renderFav();
load();
}

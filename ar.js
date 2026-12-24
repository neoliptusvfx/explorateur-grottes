/* Viser un point avec la caméra : GPS lissé + boussole corrigée au nord géographique + gyroscope, repère posé sur l'image */
{
// Magnetic declination in tenths of a degree, WMM2025 for mid-2027, every 10° (lat -80..80, lng -180..170)
const DECL = [[1283,1161,1051,950,856,769,685,604,526,448,372,297,222,148,73,-3,-80,-159,-240,-323,-409,-498,-589,-682,-778,-877,-979,-1087,-1202,-1324,-1455,-1595,-1742,1707,1558,1415],[859,779,713,658,607,559,510,458,403,345,283,221,160,100,42,-16,-76,-139,-209,-285,-365,-448,-532,-615,-697,-779,-861,-947,-1042,-1154,-1303,-1527,1732,1369,1121,965],[490,474,457,440,424,408,389,364,327,279,222,158,95,38,-11,-53,-95,-144,-203,-274,-353,-433,-509,-579,-640,-691,-731,-759,-768,-741,-615,-169,309,455,494,499],[320,321,317,311,306,303,300,292,271,231,172,99,23,-41,-88,-117,-138,-165,-209,-273,-348,-423,-488,-539,-571,-582,-568,-521,-431,-293,-126,31,150,231,281,308],[230,235,235,232,228,226,226,224,213,180,119,35,-53,-125,-169,-190,-198,-202,-218,-260,-322,-385,-434,-461,-463,-437,-382,-301,-202,-106,-25,44,103,153,191,216],[173,178,179,178,175,170,166,164,155,125,62,-27,-117,-185,-222,-237,-238,-225,-204,-203,-233,-277,-313,-328,-315,-277,-219,-150,-83,-31,6,39,75,110,140,161],[136,138,139,139,136,130,124,120,110,78,13,-74,-157,-213,-237,-240,-225,-192,-145,-107,-99,-123,-158,-180,-177,-152,-114,-68,-26,0,13,29,54,83,108,126],[113,112,110,110,108,103,97,92,79,44,-20,-101,-171,-213,-223,-205,-170,-126,-79,-40,-18,-24,-51,-78,-86,-78,-59,-30,-4,8,9,16,38,64,88,106],[100,98,94,93,92,89,83,76,60,21,-42,-113,-170,-198,-192,-160,-115,-72,-37,-9,13,17,-1,-24,-36,-38,-30,-15,0,3,-2,1,21,48,73,93],[92,91,88,89,90,88,81,70,47,4,-57,-118,-162,-177,-160,-123,-78,-40,-12,8,25,32,21,3,-9,-14,-14,-9,-4,-8,-18,-18,-1,27,56,80],[80,88,91,96,101,100,91,74,42,-9,-69,-122,-153,-156,-133,-97,-57,-21,3,19,33,40,33,19,9,3,-2,-5,-10,-22,-38,-42,-29,-2,30,60],[61,81,96,108,118,119,108,84,42,-17,-80,-128,-149,-142,-118,-84,-46,-12,12,28,41,48,45,37,29,22,13,1,-15,-38,-60,-70,-61,-36,-3,32],[39,71,99,122,136,139,128,98,46,-23,-92,-138,-154,-144,-117,-83,-46,-11,17,36,50,60,65,64,60,51,35,11,-20,-55,-86,-100,-93,-69,-36,2],[19,61,100,132,153,160,148,112,49,-34,-111,-161,-176,-164,-135,-98,-58,-19,15,42,65,84,99,108,108,97,70,28,-24,-75,-113,-129,-122,-98,-63,-23],[4,52,97,137,167,180,169,126,45,-60,-153,-206,-220,-206,-173,-131,-85,-38,7,49,88,122,152,174,182,169,130,63,-18,-93,-141,-158,-149,-123,-86,-43],[-17,35,85,130,166,183,172,115,2,-136,-241,-289,-292,-267,-225,-173,-116,-56,4,64,122,176,225,264,288,288,249,159,29,-92,-166,-191,-184,-156,-115,-68],[-86,-35,12,50,72,66,14,-95,-233,-339,-388,-390,-362,-315,-257,-192,-122,-49,26,101,176,249,319,385,443,489,510,485,363,104,-132,-231,-248,-227,-187,-138]];
const RAD = Math.PI / 180, R_EARTH = 6371008.8;
const wrap = a => ((a + 540) % 360 + 360) % 360 - 180;
const lerpA = (a, b, t) => a + wrap(b - a) * t;
function declination(lat, lng){
  const y = Math.min(159.999, Math.max(0, lat + 80)) / 10, x = ((lng + 180) % 360 + 360) % 360 / 10, i = Math.floor(y), j = Math.floor(x);
  const g = (r, c) => DECL[r][c % 36] / 10;
  return lerpA(lerpA(g(i, j), g(i, j + 1), x - j), lerpA(g(i + 1, j), g(i + 1, j + 1), x - j), y - i);
}
function distance(a, b){
  const p = (b.lat - a.lat) * RAD, l = (b.lng - a.lng) * RAD, h = Math.sin(p / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(l / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}
function bearing(a, b){
  const l = (b.lng - a.lng) * RAD, p1 = a.lat * RAD, p2 = b.lat * RAD;
  return (Math.atan2(Math.sin(l) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l)) / RAD + 360) % 360;
}
// Phone axes (x right, y top, z out of the screen) in the world frame [east, north, up]
function axes(alpha, beta, gamma){
  const cA = Math.cos(alpha * RAD), sA = Math.sin(alpha * RAD), cB = Math.cos(beta * RAD), sB = Math.sin(beta * RAD), cG = Math.cos(gamma * RAD), sG = Math.sin(gamma * RAD);
  return {x: [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG, -cB * sG], y: [-cB * sA, cA * cB, sB], z: [cG * sA * sB + cA * sG, sA * sG - cA * cG * sB, cB * cG]};
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, ka, b, kb) => a.map((v, i) => v * ka + b[i] * kb);
const azimuth = v => Math.atan2(v[0], v[1]) / RAD;
const metres = d => d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(d < 10000 ? 2 : 1).replace('.', ',') + ' km';
const screenAngle = () => (screen.orientation?.angle ?? window.orientation ?? 0) * RAD;
const LONG_FOV = 66 * RAD; // field of view of a phone's main camera along the long side of the video

let stop = null;
// Must be called straight from a tap: iOS only grants the compass from a user gesture
window.aimCamera = async ({name, lat, lng, alt}) => {
  stop?.();
  const target = {lat: +lat, lng: +lng}, opener = document.activeElement;
  const asked = typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission ? DeviceOrientationEvent.requestPermission().catch(() => 'denied') : Promise.resolve('granted');

  const el = document.createElement('div');
  el.id = 'ar'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Viser le point avec la caméra');
  el.innerHTML = `<video playsinline muted autoplay></video>
    <div class="ar-mark" hidden><i></i><span class="lab"></span></div>
    <div class="ar-edge" hidden><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 6 36 24 12 42Z"/></svg></div>
    <div class="ar-top"><b></b><button class="tbtn" type="button">Fermer</button></div>
    <div class="ar-bot">
      <p class="ar-msg" role="status" hidden></p>
      <div class="ar-row"><svg class="ar-arrow" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 54 58 32 46 10 58Z"/></svg><div><strong class="ar-dist">–</strong><span class="ar-turn">Recherche de ta position</span></div></div>
      <p class="lab soft ar-acc"></p>
      <p class="lab mut">À vol d’oiseau. Regarde où tu marches.</p>
    </div>`;
  document.body.append(el);
  const q = s => el.querySelector(s), video = q('video'), mark = q('.ar-mark'), edge = q('.ar-edge'), arrow = q('.ar-arrow');
  q('.ar-top b').textContent = name;
  q('.ar-top button').focus();

  let me = null, varM = 0, tFix = 0, ori = null, offset = null, tOff = 0, compassAcc = null, raf = 0, watch = null, stream = null, lock = null, closed = false;
  let myAlt = null, targetAlt = null, altAt = null, altBusy = false, gpsAlt = null;
  const errs = {}; // blocking problems, by sensor

  // ---------- Position: accuracy-weighted filter, so the point doesn't jump around ----------
  function onFix(p){
    if (p.timestamp <= tFix) return;
    const c = p.coords, acc = Math.max(3, c.accuracy), fix = {lat: c.latitude, lng: c.longitude}, dt = Math.min(60, Math.max(0, (p.timestamp - tFix) / 1000));
    delete errs.gps;
    gpsAlt = c.altitude != null && c.altitudeAccuracy != null && c.altitudeAccuracy < 30 ? c.altitude : null;
    if (me) varM += dt * (c.speed > .5 ? 4 : 1);
    const k = me && distance(me, fix) < 4 * (acc + Math.sqrt(varM)) ? varM / (varM + acc * acc) : 1;
    me = {lat: me ? me.lat + (fix.lat - me.lat) * k : fix.lat, lng: me ? me.lng + (fix.lng - me.lng) * k : fix.lng, acc};
    varM = k === 1 ? acc * acc : (1 - k) * varM;
    tFix = p.timestamp;
    elevations();
  }
  // Ground altitude of both ends from IGN (France), to put the marker at the right height on the slope
  async function elevations(){
    if (altBusy || (altAt && distance(altAt, me) < 25)) return;
    altBusy = true; const at = {...me};
    try{
      const r = await fetch(`https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?lon=${at.lng.toFixed(6)}|${target.lng}&lat=${at.lat.toFixed(6)}|${target.lat}&resource=ign_rge_alti_wld&zonly=true&delimiter=|`);
      const [a, b] = (await r.json()).elevations;
      if (a > -1000 && b > -1000){ myAlt = a; targetAlt = b; }
      altAt = at;
    }catch{ altAt = at; }
    altBusy = false;
  }

  // ---------- Orientation: gyroscope for smoothness, compass averaged over time for the north ----------
  function onOri(e){
    if (e.alpha == null || e.beta == null) return;
    const a = ori = axes(e.alpha, e.beta, e.gamma || 0), now = performance.now();
    if (e.webkitCompassHeading == null){ if (e.absolute || e.type === 'deviceorientationabsolute') offset = 0; return; }
    if (e.webkitCompassAccuracy < 0) return;
    compassAcc = e.webkitCompassAccuracy;
    // The compass is ambiguous when the phone is upright or twisted: only learn from it while the top edge and the camera agree
    // on where "ahead" is. The gyroscope carries the heading the rest of the time.
    const ahead = azimuth(a.y);
    if (a.y[2] > .985 || a.z[2] < 0 || (a.y[2] > .7 && Math.abs(wrap(ahead - azimuth(mix(a.y, 1, a.z, -1)))) > 5)) return;
    const o = e.webkitCompassHeading - ahead;
    if (offset == null) offset = wrap(o);
    else {
      const d = wrap(o - offset); if (Math.abs(d) > 120) return;
      const tau = 2.5 * Math.max(1, compassAcc / 15) ** 2;
      offset = wrap(offset + d * (1 - Math.exp(-(now - tOff) / 1000 / tau)));
    }
    tOff = now;
  }

  // ---------- Drawing ----------
  const setT = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  function draw(){
    raf = requestAnimationFrame(draw);
    const dist = me && distance(me, target), brg = me && bearing(me, target), ready = me && ori && offset != null;
    const near = me && dist <= Math.max(10, me.acc);
    const msg = errs.gps || errs.ori || (me && ori && offset == null ? 'Baisse un peu la caméra vers le sol pour caler la boussole.' : compassAcc > 25 ? 'Boussole perturbée : éloigne-toi du métal et fais des 8 avec le téléphone.' : errs.cam || '');
    setT(q('.ar-msg'), msg); q('.ar-msg').hidden = !msg;
    mark.hidden = edge.hidden = true; arrow.style.visibility = ready && !near ? 'visible' : 'hidden';
    if (!me) return;
    const dAlt = targetAlt != null ? targetAlt - myAlt : alt && gpsAlt != null ? alt - gpsAlt : null;
    setT(q('.ar-dist'), metres(dist));
    const dir = compassAcc == null ? null : Math.round(compassAcc + Math.atan2(me.acc, dist) / RAD);
    setT(q('.ar-acc'), [`GPS ± ${Math.round(me.acc)} m`, ready && dir != null && !near && `direction ± ${dir}°`, dAlt != null && `dénivelé ${dAlt < 0 ? '−' : '+'}${Math.abs(Math.round(dAlt))} m`].filter(Boolean).join(' · '));
    if (near){ setT(q('.ar-turn'), 'Tu es dans la zone. Cherche autour de toi.'); return; }
    if (!ready){ setT(q('.ar-turn'), `Cap ${Math.round(brg)}° ${['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(brg / 45) % 8]}`); return; }

    const north = offset + declination(me.lat, me.lng); // sensor frame -> true north
    const s = screenAngle(), right = mix(ori.x, Math.cos(s), ori.y, -Math.sin(s)), up = mix(ori.x, Math.sin(s), ori.y, Math.cos(s));
    const rel = wrap(brg - azimuth(mix(up, 1, ori.z, -1)) - north), n = Math.abs(Math.round(rel));
    arrow.style.transform = `rotate(${rel.toFixed(1)}deg)`;
    setT(q('.ar-turn'), n <= 4 ? 'Tout droit' : n > 150 ? 'Derrière toi' : `${n}° à ${rel > 0 ? 'droite' : 'gauche'}`);

    const elev = dAlt == null ? 0 : Math.atan2(dAlt - 1.6 - dist * dist * .87 / (2 * R_EARTH), dist), az = (brg - north) * RAD;
    const v = [Math.sin(az) * Math.cos(elev), Math.cos(az) * Math.cos(elev), Math.sin(elev)];
    const x = dot(v, right), y = dot(v, up), depth = -dot(v, ori.z), W = el.clientWidth, H = el.clientHeight;
    const vw = video.videoWidth || W, vh = video.videoHeight || H, f = Math.max(vw, vh) * Math.max(W / vw, H / vh) / 2 / Math.tan(LONG_FOV / 2);
    const px = W / 2 + x / depth * f, py = H / 2 - y / depth * f, panel = q('.ar-bot'), side = panel.offsetWidth < W ? panel.offsetWidth : 0, top = 72, bot = side ? H - 8 : H - panel.offsetHeight - 8;
    if (depth > .05 && px > side + 24 && px < W - 24 && py > top + 24 && py < bot - 24){
      mark.hidden = false; mark.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px)`; setT(q('.ar-mark span'), metres(dist));
    } else {
      const cx = (W + side) / 2, cy = (top + bot) / 2, dx = depth > .05 ? px - cx : x, dy = depth > .05 ? py - cy : -y;
      const k = Math.min(((W - side) / 2 - 36) / Math.max(1e-6, Math.abs(dx)), ((bot - top) / 2 - 36) / Math.max(1e-6, Math.abs(dy)));
      edge.hidden = false; edge.style.transform = `translate(${(cx + dx * k).toFixed(1)}px,${(cy + dy * k).toFixed(1)}px) rotate(${(Math.atan2(dy, dx) / RAD).toFixed(1)}deg)`;
    }
  }

  // ---------- Start / stop ----------
  const oriEvent = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  const keepAwake = () => { if (!document.hidden){ video.play().catch(() => {}); navigator.wakeLock?.request('screen').then(l => { if (closed) l.release(); else lock = l; }, () => {}); } };
  const onKey = e => { if (e.key === 'Escape') stop?.(); };
  stop = () => {
    closed = true; stop = null; cancelAnimationFrame(raf);
    if (watch != null) navigator.geolocation.clearWatch(watch);
    removeEventListener(oriEvent, onOri); removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', keepAwake);
    stream?.getTracks().forEach(t => t.stop()); lock?.release().catch(() => {});
    el.remove(); opener?.focus?.({preventScroll: true});
  };
  q('.ar-top button').onclick = () => stop?.();
  addEventListener('keydown', onKey); document.addEventListener('visibilitychange', keepAwake);
  navigator.geolocation?.getCurrentPosition(onFix, () => {}, {maximumAge: 60000}); // last known position right away, then live
  if (navigator.geolocation) watch = navigator.geolocation.watchPosition(onFix, e => { errs.gps = e.code === 1 ? 'Localisation bloquée. Autorise-la dans Réglages, puis réessaie.' : me ? '' : 'Pas de signal GPS. Va à ciel ouvert.'; }, {enableHighAccuracy: true, maximumAge: 0});
  else errs.gps = 'Localisation non disponible sur cet appareil.';
  draw();

  if (await asked !== 'granted') errs.ori = 'Boussole refusée. Ferme complètement l’app, rouvre-la, puis choisis Autoriser.';
  if (closed) return;
  addEventListener(oriEvent, onOri);
  setTimeout(() => { if (!ori && !errs.ori) errs.ori = 'Pas de boussole sur cet appareil. Suis le cap indiqué.'; }, 4000);
  try{
    const st = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
    if (closed) return st.getTracks().forEach(t => t.stop());
    stream = st; video.srcObject = st;
  }catch{ errs.cam = 'Caméra bloquée. La flèche fonctionne quand même.'; }
  keepAwake();
};
}

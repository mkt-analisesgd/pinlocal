const STATUS = {
  a_solicitar: {label: 'A solicitar', color: '#64748b'},
  aguardando:  {label: 'Aguardando código', color: '#d97706'},
  revisao:     {label: 'Em revisão', color: '#2563eb'},
  verificado:  {label: 'Verificado', color: '#16a34a'},
};
const PRECISAO = {
  endereco: 'Endereço exato', rua: 'Aproximado pela rua',
  bairro: 'Aproximado pelo bairro', manual: 'Marcado manualmente',
};
function esc(s){return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function fmtData(iso, comHora){
  if(!iso) return '—';
  const d = new Date(iso); if(isNaN(d)) return '—';
  return d.toLocaleString('pt-BR', comHora ? {dateStyle:'short', timeStyle:'short'} : {dateStyle:'short'});
}
function statusDe(p){ return STATUS[p.status] || STATUS.a_solicitar; }
function temCoord(p){ return typeof p.lat === 'number' && typeof p.lng === 'number'; }
function enderecoLinha(p){
  const rua = [p.endereco, p.numero && p.numero.toUpperCase() !== 'SN' ? p.numero : (p.numero ? 's/n' : '')].filter(Boolean).join(', ');
  return [rua, p.bairro, [p.cidade, p.estado].filter(Boolean).join(' - '), p.cep].filter(Boolean).join(' · ');
}
function linkGoogleMaps(p){
  const q = temCoord(p) ? `${p.lat},${p.lng}` : encodeURIComponent(enderecoLinha(p));
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
function iconePin(cor, selecionado){
  return L.divIcon({className:'pin-wrap', html:`<span class="pin-dot${selecionado?' sel':''}" style="background:${cor}"></span>`,
    iconSize:[20,20], iconAnchor:[10,10], popupAnchor:[0,-10]});
}
function criarMapa(el){
  const map = L.map(el).setView([-3.78, -38.5], 10);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  return map;
}
async function carregarPins(){
  const r = await fetch('pins.json?v=' + Date.now(), {cache: 'no-store'});
  if(!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if(!j || !Array.isArray(j.pins)) throw new Error('pins.json inválido');
  return j;
}

/* ---------- Geocodificação (Nominatim / OpenStreetMap, gratuito e sem chave) ---------- */
const ABREV = [[/\bR\.\s*/gi,'Rua '],[/\bAv\.\s*/gi,'Avenida '],[/\bDes\.\s*/gi,'Desembargador '],
  [/\bProf\.\s*/gi,'Professor '],[/\bCel\.\s*/gi,'Coronel '],[/\bDr\.\s*/gi,'Doutor '],[/\bLot\.\s*/gi,'Loteamento ']];
function expandir(s){ let t = String(s||''); for(const [re,r] of ABREV) t = t.replace(re, r); return t.replace(/\s+/g,' ').trim(); }
function montarConsultas(p){
  const rua = expandir(p.endereco), bairro = expandir(p.bairro), cidade = p.cidade || '', uf = p.estado || '';
  const m = String(p.numero||'').match(/\d+/); const num = m ? m[0] : '';
  const fim = [cidade, uf, 'Brasil'].filter(Boolean).join(', ');
  const q = [];
  if(rua && num) q.push([rua, num].join(' ') + ', ' + [bairro, fim].filter(Boolean).join(', '));
  if(rua) q.push([rua, bairro, fim].filter(Boolean).join(', '));
  if(rua) q.push([rua, fim].join(', '));
  if(bairro) q.push([bairro, fim].join(', '));
  return q;
}
let _ultimaReq = 0;
async function nominatim(q){
  const espera = _ultimaReq + 1100 - Date.now();
  if(espera > 0) await new Promise(r => setTimeout(r, espera));
  _ultimaReq = Date.now();
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&countrycodes=br&accept-language=pt-BR&q=' + encodeURIComponent(q);
  const r = await fetch(url);
  if(!r.ok) throw new Error('Nominatim HTTP ' + r.status);
  return r.json();
}
function dentroDaRegiao(p, lat, lng){
  if(String(p.estado).toUpperCase() === 'CE') return lat <= -2.7 && lat >= -7.9 && lng >= -41.7 && lng <= -37.1;
  return true;
}
async function geocodificar(p){
  for(const q of montarConsultas(p)){
    const res = await nominatim(q);
    if(!res.length) continue;
    const lat = parseFloat(res[0].lat), lng = parseFloat(res[0].lon);
    if(!dentroDaRegiao(p, lat, lng)) continue;
    const a = res[0].address || {};
    const precisao = a.house_number ? 'endereco' : (a.road ? 'rua' : 'bairro');
    return {lat, lng, precisao, nome: res[0].display_name};
  }
  return null;
}

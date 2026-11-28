// Significados desde Wikcionario en español. Cada palabra se busca una vez y queda en la caché de Cloudflare.
const API = 'https://es.wiktionary.org/w/api.php';
const UA = 'PalabrasCruzadas/1.0 (juego de palabras; Cloudflare Worker)';
const AGUDA = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' };
const SALTEAR = /Etimolog|Pronunciaci|Locuci|Véase|Traducci|Referencia|Informaci|Conjugaci|Derivad|Relacionad|Compuest|Refranes|Descendient/i;

// Las fichas no tienen tildes: probamos la palabra tal cual y con tilde en cada vocal.
function variantes(w) {
  const out = [w];
  for (let i = 0; i < w.length; i++) if (AGUDA[w[i]]) out.push(w.slice(0, i) + AGUDA[w[i]] + w.slice(i + 1));
  const dieresis = w.replace(/gu([ei])/g, 'gü$1');
  if (dieresis !== w) out.push(dieresis);
  out.push(w[0].toUpperCase() + w.slice(1)); // nombres propios, como Ra
  return out;
}

async function api(params) {
  const u = new URL(API);
  for (const [k, v] of Object.entries({ ...params, format: 'json', formatversion: '2' })) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { 'user-agent': UA, 'api-user-agent': UA } });
  if (!r.ok) throw new Error('Wikcionario respondió ' + r.status);
  return r.json();
}

export function parsear(texto) {
  const defs = [];
  let idioma = '', cat = '', esperando = false, actual = null;
  for (const raw of texto.split('\n')) {
    const l = raw.trim();
    let m;
    if ((m = l.match(/^==\s*([^=].*?)\s*==$/))) { idioma = m[1]; cat = ''; esperando = false; continue; }
    if (idioma !== 'Español') continue;
    if ((m = l.match(/^={3,}\s*(.+?)\s*={3,}$/))) { cat = m[1].replace(/\s*\d+$/, ''); esperando = false; continue; }
    if (!cat || SALTEAR.test(cat) || !l) continue;
    if (/^\d+(\s.*)?$/.test(l)) { esperando = true; continue; }
    if (esperando) {
      actual = { cat, txt: l };
      defs.push(actual);
      esperando = false;
      continue;
    }
    if (actual && (m = l.match(/^Ámbito:\s*(.+)$/))) actual.ambito = m[1].replace(/\.$/, '');
    else if (actual && (m = l.match(/^Uso:\s*(.+)$/))) actual.uso = m[1].replace(/\.$/, '');
  }
  return defs.slice(0, 6);
}

const esFlexion = (d) => /^(Forma|Primera|Segunda|Tercera|Participio|Gerundio|Infinitivo)\b/.test(d.txt) || /^Forma/.test(d.cat);
const lemaDe = (d) => { const m = d.txt.match(/\bde ([a-záéíóúüñ]+)\.?$/i); return m ? m[1].toLowerCase() : null; };

async function definiciones(titulo) {
  const d = await api({ action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', titles: titulo });
  const p = d.query && d.query.pages && d.query.pages[0];
  return p && p.extract ? parsear(p.extract) : [];
}

export async function buscarSignificado(palabra) {
  const w = palabra.toLowerCase();
  const vs = variantes(w);
  const info = await api({ action: 'query', prop: 'info', redirects: '1', titles: vs.join('|') });
  const existen = new Set((info.query?.pages || []).filter((p) => !p.missing && !p.invalid).map((p) => p.title));
  const entradas = [];
  for (const t of vs.filter((v) => existen.has(v)).slice(0, 3)) {
    const defs = await definiciones(t);
    if (defs.length) entradas.push({ palabra: t, defs });
  }
  // Si es un plural o una conjugación, traemos también la palabra base.
  for (const e of entradas) {
    const flex = e.defs.find(esFlexion);
    const lema = flex && lemaDe(flex);
    if (!lema || lema === e.palabra) continue;
    const defs = await definiciones(lema).catch(() => []);
    if (defs.length) e.base = { palabra: lema, defs };
    break;
  }
  // Verbo con pronombres pegados (decime, dámelo): mostramos el verbo.
  if (!entradas.length) {
    const m = w.match(/(me|te|se|nos)(lo|la|los|las|le|les)$/) || w.match(/(me|te|se|le|les|lo|la|los|las|nos)$/);
    const r = m && w.slice(0, -m[0].length);
    if (r && r.length >= 2) {
      const cands = /(ar|er|ir|ndo)$/.test(r) ? [r] : /[aei]$/.test(r) ? [r + 'r', r] : [r];
      for (const c of cands) {
        const defs = await definiciones(c).catch(() => []);
        if (!defs.length) continue;
        const e = { palabra: c, defs };
        const flex = defs.find(esFlexion), lema = flex && lemaDe(flex);
        if (lema && lema !== c) { const d2 = await definiciones(lema).catch(() => []); if (d2.length) e.base = { palabra: lema, defs: d2 }; }
        entradas.push(e);
        break;
      }
    }
  }
  return { palabra: w, entradas };
}

export async function significadoHTTP(req, ctx) {
  const url = new URL(req.url);
  const w = (url.searchParams.get('w') || '').toLowerCase().replace(/[^a-zñ]/g, '').slice(0, 15);
  if (w.length < 2) return Response.json({ error: 'Palabra inválida' }, { status: 400 });
  const clave = new Request('https://cache.local/significado/v3/' + encodeURIComponent(w));
  const cache = caches.default;
  const guardado = await cache.match(clave);
  if (guardado) return guardado;
  try {
    const datos = await buscarSignificado(w);
    const r = Response.json(datos, { headers: { 'cache-control': 'public, max-age=2592000' } });
    ctx.waitUntil(cache.put(clave, r.clone()));
    return r;
  } catch (e) {
    return Response.json({ palabra: w, entradas: [], error: 'No pude consultar Wikcionario ahora. Probá en un rato.' }, { headers: { 'cache-control': 'no-store' } });
  }
}

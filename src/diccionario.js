// Diccionario para validar jugadas: public/dic/palabras.txt (ordenado, una por línea, sin tildes).
// Se carga una vez por instancia y se busca con búsqueda binaria, sin armar un Set gigante en memoria.
let carga = null;

export function cargarDiccionario(env) {
  if (!carga) {
    carga = (async () => {
      const r = await env.ASSETS.fetch(new Request('https://assets.local/dic/palabras.txt'));
      if (!r.ok) throw new Error('No se pudo cargar el diccionario');
      const txt = await r.text();
      let n = 1;
      for (let i = 0; i < txt.length; i++) if (txt.charCodeAt(i) === 10) n++;
      const ini = new Uint32Array(n + 1);
      let k = 1;
      for (let i = 0; i < txt.length; i++) if (txt.charCodeAt(i) === 10) ini[k++] = i + 1;
      ini[n] = txt.length + 1;
      return { txt, ini, n };
    })().catch((e) => { carga = null; throw e; });
  }
  return carga;
}

function exacta(dic, w) {
  let lo = 0, hi = dic.n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const x = dic.txt.slice(dic.ini[mid], dic.ini[mid + 1] - 1);
    if (x === w) return true;
    if (x < w) lo = mid + 1; else hi = mid - 1;
  }
  return false;
}

// Verbos con pronombres pegados (dale, dámelo, decime, fijate, cuéntame, vámonos, hacerlo, diciéndole).
// La lista base no los trae, así que los reconocemos sacando los pronombres y buscando el verbo.
const DOBLES = /(me|te|se|nos)(lo|la|los|las|le|les)$/;
const SIMPLES = /(me|te|se|le|les|lo|la|los|las|nos)$/;
const IRREG = new Set(['di', 'haz', 've', 'pon', 'sal', 'ten', 'ven', 'se', 'sea', 'diga', 'haga', 'ponga', 'tenga', 'venga', 'salga', 'vaya', 'oiga', 'traiga', 'valga', 'caiga', 'sepa', 'de', 'este', 'oi', 'oye', 'anda', 'id']);

function esVerbo(dic, r, pron) {
  if (r.length < 2) return false;
  if (/(ar|er|ir)$/.test(r) && exacta(dic, r)) return true;                 // infinitivo: darle, hacerlo
  if (/ndo$/.test(r) && exacta(dic, r)) return true;                         // gerundio: diciéndole
  if (IRREG.has(r)) return true;                                             // dime, hazlo, dígame
  if (pron.startsWith('nos') && /mo$/.test(r) && exacta(dic, r + 's')) return true; // vámonos
  if (/[aei]$/.test(r) && exacta(dic, r + 'r')) return true;                 // vos: decime, contame, fijate, dale
  if (/[ae]$/.test(r) && exacta(dic, r)) {                                   // tú / usted: cuéntame, cánteme, pídele
    const raiz = r.slice(0, -1);
    const raices = [raiz, raiz.replace(/ue(?=[^aeiou]*$)/, 'o'), raiz.replace(/ie(?=[^aeiou]*$)/, 'e'), raiz.replace(/i(?=[^aeiou]*$)/, 'e')];
    for (const x of raices) for (const t of ['ar', 'er', 'ir']) if (exacta(dic, x + t)) return true;
  }
  return false;
}

export function existe(dic, palabra) {
  const w = palabra.toLowerCase();
  if (exacta(dic, w)) return true;
  for (const re of [DOBLES, SIMPLES]) {
    const m = w.match(re);
    if (m && esVerbo(dic, w.slice(0, -m[0].length), m[0])) return true;
  }
  return false;
}

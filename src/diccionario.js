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

export function existe(dic, palabra) {
  const w = palabra.toLowerCase();
  let lo = 0, hi = dic.n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const x = dic.txt.slice(dic.ini[mid], dic.ini[mid + 1] - 1);
    if (x === w) return true;
    if (x < w) lo = mid + 1; else hi = mid - 1;
  }
  return false;
}

// Reglas de Palabras cruzadas: tablero, fichas y cálculo de puntos.
// Lo usan el servidor (para validar y anotar) y el celu (para mostrar los puntos antes de jugar).

export const N = 15;
export const CENTRO = 7;
export const ATRIL = 7;
export const BONUS_TODAS = 50;

// letra: [cantidad, valor]. '?' es la ficha comodín (vale 0).
export const FICHAS = {
  A: [13, 1], E: [13, 1], O: [10, 1], I: [6, 1], S: [6, 1], N: [5, 1], R: [5, 1], U: [5, 1], L: [4, 1], T: [4, 1],
  D: [5, 2], G: [2, 2],
  C: [4, 3], B: [2, 3], M: [2, 3], P: [2, 3],
  H: [2, 4], F: [1, 4], V: [1, 4], Y: [1, 4],
  Q: [1, 5],
  J: [1, 8], Ñ: [1, 8], X: [1, 8],
  Z: [1, 10],
  '?': [2, 0],
};
export const VALOR = Object.fromEntries(Object.entries(FICHAS).map(([l, [, v]]) => [l, v]));

// Casillas especiales: se definen en un octavo del tablero y se espejan.
const OCTAVO = {
  TP: [[0, 3]],
  DP: [[1, 1], [4, 4], [3, 7]],
  TL: [[0, 0], [1, 5], [5, 6]],
  DL: [[0, 7], [2, 2], [3, 5], [6, 7]],
};
export const PREMIOS = (() => {
  const t = Array(N * N).fill('');
  for (const [tipo, lista] of Object.entries(OCTAVO)) {
    for (const [r, c] of lista) {
      for (const [a, b] of [[r, c], [c, r]]) {
        for (const [x, y] of [[a, b], [N - 1 - a, b], [a, N - 1 - b], [N - 1 - a, N - 1 - b]]) t[x * N + y] = tipo;
      }
    }
  }
  t[CENTRO * N + CENTRO] = 'C';
  return t;
})();

export function armarBolsa(rand = Math.random) {
  const bolsa = [];
  let id = 1;
  for (const [l, [n]] of Object.entries(FICHAS)) for (let i = 0; i < n; i++) bolsa.push({ id: id++, l, v: VALOR[l] });
  for (let i = bolsa.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [bolsa[i], bolsa[j]] = [bolsa[j], bolsa[i]]; }
  return bolsa;
}

// tablero: array N*N con null o { l, v }. nuevas: [{ r, c, l, v }].
// Devuelve { error } o { palabras: [{ w, pts, celdas }], puntos }.
export function analizar(tablero, nuevas) {
  if (!nuevas.length) return { error: 'Poné alguna ficha en el tablero' };
  const nuevaEn = new Map();
  for (const f of nuevas) {
    if (!(f.r >= 0 && f.r < N && f.c >= 0 && f.c < N)) return { error: 'Fuera del tablero' };
    const k = f.r * N + f.c;
    if (tablero[k] || nuevaEn.has(k)) return { error: 'Esa casilla ya está ocupada' };
    nuevaEn.set(k, f);
  }
  const get = (r, c) => (r < 0 || c < 0 || r >= N || c >= N ? null : nuevaEn.get(r * N + c) || tablero[r * N + c]);
  const filas = new Set(nuevas.map((f) => f.r)), cols = new Set(nuevas.map((f) => f.c));
  if (filas.size > 1 && cols.size > 1) return { error: 'Las fichas tienen que ir en una sola fila o columna' };

  let d;
  if (nuevas.length > 1) d = filas.size === 1 ? 'A' : 'D';
  else { const f = nuevas[0]; d = get(f.r, f.c - 1) || get(f.r, f.c + 1) ? 'A' : 'D'; }
  const [dr, dc] = d === 'A' ? [0, 1] : [1, 0];

  const ord = [...nuevas].sort((a, b) => a.r - b.r || a.c - b.c);
  const ini = ord[0], fin = ord[ord.length - 1];
  for (let r = ini.r, c = ini.c; r <= fin.r && c <= fin.c; r += dr, c += dc) {
    if (!get(r, c)) return { error: 'No puede quedar un hueco entre las fichas' };
  }

  const vacio = tablero.every((x) => !x);
  if (vacio) {
    if (!nuevaEn.has(CENTRO * N + CENTRO)) return { error: 'La primera palabra tiene que pasar por la estrella del centro' };
    if (nuevas.length < 2) return { error: 'La primera palabra tiene que tener al menos 2 letras' };
  } else {
    const toca = nuevas.some((f) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const r = f.r + a, c = f.c + b; return r >= 0 && c >= 0 && r < N && c < N && tablero[r * N + c]; }));
    if (!toca) return { error: 'La palabra tiene que tocar alguna ficha del tablero' };
  }

  function palabraDesde(r, c, pr, pc) {
    while (get(r - pr, c - pc)) { r -= pr; c -= pc; }
    const celdas = [];
    while (get(r, c)) { celdas.push([r, c]); r += pr; c += pc; }
    if (celdas.length < 2) return null;
    let suma = 0, mult = 1, w = '';
    for (const [rr, cc] of celdas) {
      const k = rr * N + cc, f = get(rr, cc);
      w += f.l;
      let v = f.v;
      if (nuevaEn.has(k)) {
        const p = PREMIOS[k];
        if (p === 'DL') v *= 2; else if (p === 'TL') v *= 3; else if (p === 'DP') mult *= 2; else if (p === 'TP') mult *= 3;
      }
      suma += v;
    }
    return { w, pts: suma * mult, celdas };
  }

  const palabras = [];
  const principal = palabraDesde(ini.r, ini.c, dr, dc);
  if (principal) palabras.push(principal);
  for (const f of nuevas) {
    const cruz = palabraDesde(f.r, f.c, dc, dr);
    if (cruz) palabras.push(cruz);
  }
  if (!palabras.length) return { error: 'Tiene que formarse una palabra de 2 letras o más' };
  let puntos = palabras.reduce((s, p) => s + p.pts, 0);
  const todas = nuevas.length === ATRIL;
  if (todas) puntos += BONUS_TODAS;
  return { palabras, puntos, todas };
}

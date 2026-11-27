// Arma una grilla de palabras cruzadas cruzando palabras del banco.
// Devuelve la parte pública (forma de la grilla, números y pistas) y la solución, que queda en el servidor.

export function normalizar(s) {
  return String(s).toUpperCase().replace(/Ñ/g, '\u0001').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\u0001/g, 'Ñ').replace(/[^A-ZÑ]/g, '');
}

function mezclar(a, rand) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const DELTA = { A: [0, 1], D: [1, 0] };

function intento(lista, max, objetivo, rand) {
  const celdas = new Map(); // "r,c" -> { l, A, D }
  const porLetra = new Map(); // letra -> [[r,c], ...]
  const puestas = [];
  let b = { r0: 0, r1: 0, c0: 0, c1: 0 };
  let cruces = 0;
  const get = (r, c) => celdas.get(r + ',' + c);

  function poner(p, r, c, d) {
    const [dr, dc] = DELTA[d];
    for (let i = 0; i < p.w.length; i++) {
      const rr = r + dr * i, cc = c + dc * i, k = rr + ',' + cc;
      let cel = celdas.get(k);
      if (!cel) {
        cel = { l: p.w[i], A: false, D: false };
        celdas.set(k, cel);
        if (!porLetra.has(cel.l)) porLetra.set(cel.l, []);
        porLetra.get(cel.l).push([rr, cc]);
      }
      cel[d] = true;
    }
    const r1 = r + dr * (p.w.length - 1), c1 = c + dc * (p.w.length - 1);
    b = puestas.length ? { r0: Math.min(b.r0, r), r1: Math.max(b.r1, r1), c0: Math.min(b.c0, c), c1: Math.max(b.c1, c1) } : { r0: r, r1, c0: c, c1 };
    puestas.push({ ...p, r, c, d });
  }

  function evaluar(w, r, c, d) {
    const [dr, dc] = DELTA[d];
    const n = w.length;
    const r1 = r + dr * (n - 1), c1 = c + dc * (n - 1);
    const nb = { r0: Math.min(b.r0, r), r1: Math.max(b.r1, r1), c0: Math.min(b.c0, c), c1: Math.max(b.c1, c1) };
    if (nb.r1 - nb.r0 + 1 > max || nb.c1 - nb.c0 + 1 > max) return null;
    if (get(r - dr, c - dc) || get(r1 + dr, c1 + dc)) return null;
    let inter = 0;
    for (let i = 0; i < n; i++) {
      const rr = r + dr * i, cc = c + dc * i;
      const cel = get(rr, cc);
      if (cel) {
        if (cel.l !== w[i] || cel[d]) return null;
        inter++;
      } else if (get(rr + dc, cc + dr) || get(rr - dc, cc - dr)) {
        return null;
      }
    }
    if (!inter) return null;
    const area = (nb.r1 - nb.r0 + 1) * (nb.c1 - nb.c0 + 1) - (b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1);
    const alto = nb.r1 - nb.r0 + 1, ancho = nb.c1 - nb.c0 + 1;
    return { inter, score: inter * 12 - area * 0.15 - Math.abs(alto - ancho) * 0.6 + rand() * 2 };
  }

  // Empieza con una palabra mediana para que tenga de dónde colgar las demás.
  const iniIdx = lista.findIndex((p) => p.w.length >= 6 && p.w.length <= 9);
  const [ini] = lista.splice(iniIdx < 0 ? 0 : iniIdx, 1);
  poner(ini, 0, 0, rand() < 0.5 ? 'A' : 'D');

  let pendientes = lista;
  for (let vuelta = 0; vuelta < 3 && puestas.length < objetivo; vuelta++) {
    const quedan = [];
    for (const p of pendientes) {
      if (puestas.length >= objetivo) break;
      let mejor = null;
      for (let i = 0; i < p.w.length; i++) {
        for (const [rr, cc] of porLetra.get(p.w[i]) || []) {
          for (const d of ['A', 'D']) {
            const [dr, dc] = DELTA[d];
            const r = rr - dr * i, c = cc - dc * i;
            const e = evaluar(p.w, r, c, d);
            if (e && (!mejor || e.score > mejor.score)) mejor = { ...e, r, c, d };
          }
        }
      }
      if (mejor) { poner(p, mejor.r, mejor.c, mejor.d); cruces += mejor.inter; }
      else quedan.push(p);
    }
    pendientes = quedan;
  }
  const area = (b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1);
  return { puestas, b, puntaje: puestas.length * 100 + cruces * 8 - area * 0.4 };
}

export function generar(banco, { max = 12, objetivo = 15, intentos = 70, rand = Math.random } = {}) {
  const base = banco.map(([w, pista]) => ({ w: normalizar(w), pista })).filter((p) => p.w.length >= 3 && p.w.length <= max);
  let mejor = null;
  for (let t = 0; t < intentos; t++) {
    const r = intento(mezclar([...base], rand).slice(0, 60), max, objetivo, rand);
    if (!mejor || r.puntaje > mejor.puntaje) mejor = r;
  }
  return armar(mejor);
}

function armar({ puestas, b }) {
  const h = b.r1 - b.r0 + 1, w = b.c1 - b.c0 + 1;
  const sol = Array.from({ length: h }, () => Array(w).fill('#'));
  const inicios = new Map();
  for (const p of puestas) {
    const [dr, dc] = DELTA[p.d];
    const r = p.r - b.r0, c = p.c - b.c0;
    for (let i = 0; i < p.w.length; i++) sol[r + dr * i][c + dc * i] = p.w[i];
    const k = r + ',' + c;
    if (!inicios.has(k)) inicios.set(k, []);
    inicios.get(k).push({ ...p, r, c });
  }
  const nums = {};
  const palabras = [];
  let n = 0;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const lista = inicios.get(r + ',' + c);
    if (!lista) continue;
    n++;
    nums[r + ',' + c] = n;
    for (const p of lista) palabras.push({ id: n + p.d, n, d: p.d, r, c, len: p.w.length, pista: p.pista });
  }
  palabras.sort((x, y) => (x.d === y.d ? x.n - y.n : x.d === 'A' ? -1 : 1));
  return {
    publico: { w, h, grilla: sol.map((fila) => fila.map((x) => (x === '#' ? '#' : '.')).join('')), nums, palabras },
    sol: sol.map((fila) => fila.join('')),
  };
}

// Palabras cruzadas por turnos: un Durable Object por sala guarda tablero, bolsa y atriles.
// Cada celu recibe solo sus propias fichas; el servidor valida cada jugada contra el diccionario y anota los puntos.
import { DurableObject } from 'cloudflare:workers';
import { N, ATRIL, armarBolsa, analizar } from '../public/cruzadas/reglas.js';
import { cargarDiccionario, existe } from './diccionario.js';

const COLOR_FIJO = { lore: '#e0195f', juji: '#1f6fd6', ceci: '#c25f00' };
const PALETA = ['#7b3fd1', '#0f8a5f', '#00838f', '#8d6e00', '#3949ab', '#d84315'];
const MAX_JUG = 6;
const LETRA = /^[A-ZÑ]$/;

export class Crucigrama extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.g = (await ctx.storage.get('juego')) || this.vacio([], 0);
      this.sala = (await ctx.storage.get('sala')) || null;
      await ctx.storage.delete('s'); // restos de la versión crucigrama
      // El historial ahora vive en el registro general (src/salas.js): pasamos el que hubiera quedado acá.
      const viejo = await ctx.storage.get('historial');
      if (viejo) {
        try {
          const r = await this.registro('/resultados', viejo.map((p) => ({ ...p, sala: this.sala || 'viaje' })));
          if (r.ok) await ctx.storage.delete('historial');
        } catch (e) {}
      }
    });
  }

  vacio(jugadores, gen, arranco = null) {
    return { arranco, fase: 'sala', jugadores, turno: 0, tablero: Array(N * N).fill(null), bolsa: [], atriles: {}, ultima: null, pases: 0, log: [], gen: gen + 1, sig: Math.max(0, ...jugadores.map((j) => Number(j.id.slice(1)))) + 1 };
  }

  proxima() {
    const g = this.g, i = g.jugadores.findIndex((j) => j.id === g.arranco);
    return i < 0 ? null : g.jugadores[(i + 1) % g.jugadores.length].id;
  }

  registro(ruta, datos) {
    const stub = this.env.SALAS.get(this.env.SALAS.idFromName('registro'));
    return stub.fetch('https://registro' + ruta, { method: 'POST', body: JSON.stringify(datos) });
  }

  async guardar() {
    await this.ctx.storage.put('juego', this.g);
    this.reportar();
  }

  // Avisamos al registro solo si cambió algo de lo que se ve en la lista de partidas.
  reportar() {
    if (!this.sala) return;
    const g = this.g;
    const resumen = { sala: this.sala, fase: g.fase, jugadoras: g.jugadores.map((j) => ({ nombre: j.nombre, color: j.color, puntos: j.puntos })), turno: g.fase === 'jugando' && g.jugadores[g.turno] ? g.jugadores[g.turno].nombre : null, bolsa: g.bolsa.length };
    const clave = JSON.stringify(resumen);
    if (clave === this.ultimoReporte && Date.now() - (this.ultimoReporteT || 0) < 6e5) return;
    this.ultimoReporte = clave; this.ultimoReporteT = Date.now();
    this.ctx.waitUntil(this.registro('/reportar', resumen).catch(() => {}));
  }

  jugadorDe(pid) { return this.g.jugadores.find((j) => j.pid === pid); }

  agregar(pid, nombre) {
    const g = this.g, usados = g.jugadores.map((x) => x.color), fijo = COLOR_FIJO[nombre.toLowerCase()];
    const color = (fijo && !usados.includes(fijo) && fijo) || PALETA.find((x) => !usados.includes(x)) || PALETA[0];
    const j = { pid, id: 'j' + g.sig++, nombre, color, puntos: 0 };
    g.jugadores.push(j);
    return j;
  }

  vista(pid) {
    const g = this.g, yo = this.jugadorDe(pid);
    return {
      t: 'estado',
      fase: g.fase, gen: g.gen, proxima: this.proxima(), turno: g.turno, tablero: g.tablero, bolsa: g.bolsa.length, pases: g.pases,
      jugadores: g.jugadores.map((j) => ({ id: j.id, nombre: j.nombre, color: j.color, puntos: j.puntos, fichas: (g.atriles[j.pid] || []).length })),
      yo: yo ? yo.id : null,
      atril: yo ? g.atriles[pid] || [] : [],
      ultima: g.ultima ? { id: g.ultima.id, celdas: g.ultima.celdas, palabras: g.ultima.palabras, puntos: g.ultima.puntos } : null,
      log: g.log.slice(-6),
      sala: this.sala,
    };
  }

  difundir() {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() || {};
      try { ws.send(JSON.stringify(this.vista(a.pid))); } catch (e) {}
    }
  }

  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Esperaba WebSocket', { status: 426 });
    const sala = req.headers.get('x-sala');
    if (sala && sala !== this.sala) { this.sala = sala; await this.ctx.storage.put('sala', sala); }
    this.reportar();
    const [cliente, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({});
    server.send(JSON.stringify(this.vista(null)));
    return new Response(null, { status: 101, webSocket: cliente });
  }

  anotar(txt) { this.g.log.push(txt); if (this.g.log.length > 30) this.g.log.shift(); }

  robar(pid, n) {
    const atril = this.g.atriles[pid];
    while (n-- > 0 && this.g.bolsa.length) atril.push(this.g.bolsa.pop());
  }

  pasarTurno() { this.g.turno = (this.g.turno + 1) % this.g.jugadores.length; }

  terminar(ganadora) {
    const g = this.g;
    let resto = 0;
    for (const j of g.jugadores) {
      const s = (g.atriles[j.pid] || []).reduce((a, f) => a + f.v, 0);
      j.puntos -= s; resto += s;
    }
    if (ganadora) { ganadora.puntos += resto; this.anotar(`${ganadora.nombre} se quedó sin fichas y suma ${resto} de las demás.`); }
    else this.anotar('Todas pasaron: se terminó la partida.');
    g.fase = 'fin';
    // Mandamos el resultado al registro general para el ranking.
    const max = Math.max(...g.jugadores.map((j) => j.puntos));
    const res = { fecha: Date.now(), sala: this.sala, jugadoras: g.jugadores.map((j) => ({ nombre: j.nombre, color: j.color, puntos: j.puntos, gano: j.puntos === max })) };
    this.ctx.waitUntil(this.registro('/resultados', [res]).catch(() => {}));
  }

  error(ws, txt) { try { ws.send(JSON.stringify({ t: 'error', txt })); } catch (e) {} }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const g = this.g;

    if (m.t === 'hola') {
      const pid = String(m.pid || '');
      const nombre = String(m.nombre || '').trim().slice(0, 14);
      if (!/^[a-z0-9-]{4,40}$/i.test(pid) || !nombre) return;
      ws.serializeAttachment({ pid, nombre });
      let j = this.jugadorDe(pid);
      if (j) j.nombre = nombre;
      else if (g.fase === 'sala' && g.jugadores.length < MAX_JUG) this.agregar(pid, nombre);
      await this.guardar();
      this.difundir();
      return;
    }

    if (m.t === 'consulta') {
      const pals = (Array.isArray(m.palabras) ? m.palabras : []).slice(0, 10).map((w) => String(w).toUpperCase().slice(0, 15)).filter((w) => /^[A-ZÑ]{2,}$/.test(w));
      let dic;
      try { dic = await cargarDiccionario(this.env); } catch (e) { return; }
      const res = Object.fromEntries(pals.map((w) => [w, existe(dic, w)]));
      try { ws.send(JSON.stringify({ t: 'consulta', res })); } catch (e) {}
      return;
    }

    // El diccionario se carga antes de tocar el estado, así la validación de abajo no se corta a la mitad.
    let dic = null;
    if (m.t === 'jugar') {
      try { dic = await cargarDiccionario(this.env); } catch (e) { return this.error(ws, 'No pude cargar el diccionario. Probá de nuevo.'); }
    }

    const att = ws.deserializeAttachment() || {};
    const pid = att.pid;
    let yo = pid && this.jugadorDe(pid);

    // Sumarse a una partida que ya empezó: entra al final de la ronda con 7 fichas.
    if (m.t === 'sumarme' && !yo && pid && att.nombre && g.fase === 'jugando') {
      if (g.jugadores.length >= MAX_JUG) return this.error(ws, `Ya son ${MAX_JUG}: es el máximo.`);
      if (g.bolsa.length < ATRIL) return this.error(ws, 'Quedan muy pocas fichas en la bolsa para sumarse.');
      yo = this.agregar(pid, att.nombre);
      g.atriles[pid] = [];
      this.robar(pid, ATRIL);
      this.anotar(`${yo.nombre} se sumó a la partida.`);
      await this.guardar();
      this.difundir();
      return;
    }
    if (!yo) return this.error(ws, 'Estás mirando la partida. Tocá “Sumarme” para jugar.');
    const miTurno = g.fase === 'jugando' && g.jugadores[g.turno] === yo;

    if (m.t === 'salir' && g.fase === 'sala') {
      g.jugadores = g.jugadores.filter((j) => j !== yo);
    } else if (m.t === 'empezar' && g.fase === 'sala') {
      if (g.jugadores.length < 2) return this.error(ws, 'Hacen falta por lo menos dos jugadoras.');
      // Primera partida: orden al azar. Después rota: arranca la que seguía a la que arrancó la vez anterior.
      const prev = g.jugadores.findIndex((j) => j.id === g.arranco);
      if (prev < 0) {
        for (let i = g.jugadores.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [g.jugadores[i], g.jugadores[k]] = [g.jugadores[k], g.jugadores[i]]; }
      } else {
        const corte = (prev + 1) % g.jugadores.length;
        g.jugadores = [...g.jugadores.slice(corte), ...g.jugadores.slice(0, corte)];
      }
      g.arranco = g.jugadores[0].id;
      g.bolsa = armarBolsa();
      g.atriles = {};
      for (const j of g.jugadores) { j.puntos = 0; g.atriles[j.pid] = []; this.robar(j.pid, ATRIL); }
      g.fase = 'jugando'; g.turno = 0; g.pases = 0; g.ultima = null; g.log = [];
      this.anotar(`Arranca ${g.jugadores[0].nombre}.`);
    } else if (m.t === 'jugar') {
      if (!miTurno) return this.error(ws, 'No es tu turno.');
      const fichas = Array.isArray(m.fichas) ? m.fichas : [];
      const atril = g.atriles[pid];
      const ids = new Set();
      const nuevas = [];
      for (const f of fichas.slice(0, ATRIL)) {
        const ficha = atril.find((x) => x.id === f.id);
        if (!ficha || ids.has(f.id)) return this.error(ws, 'Esa ficha no está en tu atril.');
        ids.add(f.id);
        let l = ficha.l;
        if (l === '?') { l = String(f.l || ''); if (!LETRA.test(l)) return this.error(ws, 'Elegí la letra del comodín.'); }
        nuevas.push({ r: f.r, c: f.c, l, v: ficha.v, comodin: ficha.l === '?', id: ficha.id });
      }
      if (!nuevas.length) return this.error(ws, 'Poné alguna ficha en el tablero.');
      const res = analizar(g.tablero, nuevas);
      if (res.error) return this.error(ws, res.error);
      const malas = [...new Set(res.palabras.map((p) => p.w).filter((w) => !existe(dic, w)))];
      if (malas.length) return this.error(ws, `${malas.join(', ')} no ${malas.length === 1 ? 'está' : 'están'} en el diccionario.`);
      for (const f of nuevas) g.tablero[f.r * N + f.c] = { l: f.l, v: f.v, comodin: f.comodin, by: yo.id };
      g.atriles[pid] = atril.filter((x) => !ids.has(x.id));
      yo.puntos += res.puntos;
      this.robar(pid, nuevas.length);
      const palabras = res.palabras.map((p) => ({ w: p.w, pts: p.pts }));
      g.ultima = { id: yo.id, celdas: nuevas.map((f) => [f.r, f.c]), palabras, puntos: res.puntos };
      g.pases = 0;
      this.anotar(`${yo.nombre}: ${palabras.map((p) => p.w).join(', ')} (+${res.puntos}${res.todas ? ', ¡usó las 7!' : ''})`);
      if (!g.bolsa.length && !g.atriles[pid].length) this.terminar(yo);
      else this.pasarTurno();
    } else if (m.t === 'cambiar') {
      if (!miTurno) return this.error(ws, 'No es tu turno.');
      const ids = new Set((Array.isArray(m.ids) ? m.ids : []).slice(0, ATRIL));
      const atril = g.atriles[pid];
      const fuera = atril.filter((x) => ids.has(x.id));
      if (!fuera.length) return this.error(ws, 'Elegí qué fichas cambiar.');
      if (g.bolsa.length < ATRIL) return this.error(ws, 'Quedan menos de 7 fichas en la bolsa: ya no se puede cambiar.');
      g.atriles[pid] = atril.filter((x) => !ids.has(x.id));
      this.robar(pid, fuera.length);
      g.bolsa.push(...fuera);
      for (let i = g.bolsa.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [g.bolsa[i], g.bolsa[k]] = [g.bolsa[k], g.bolsa[i]]; }
      g.ultima = null; g.pases++;
      this.anotar(`${yo.nombre} cambió ${fuera.length} ${fuera.length === 1 ? 'ficha' : 'fichas'}.`);
      if (g.pases >= g.jugadores.length * 2) this.terminar(null); else this.pasarTurno();
    } else if (m.t === 'pasar') {
      if (!miTurno) return this.error(ws, 'No es tu turno.');
      g.ultima = null; g.pases++;
      this.anotar(`${yo.nombre} pasó.`);
      if (g.pases >= g.jugadores.length * 2) this.terminar(null); else this.pasarTurno();
    } else if (m.t === 'nueva') {
      if (g.fase === 'jugando' && m.seguro !== true) return;
      this.g = this.vacio(g.jugadores.map((j) => ({ ...j, puntos: 0 })), g.gen, g.arranco);
    } else return;

    await this.guardar();
    this.difundir();
  }

  webSocketClose(ws, code) { try { ws.close(code, 'chau'); } catch (e) {} }
}


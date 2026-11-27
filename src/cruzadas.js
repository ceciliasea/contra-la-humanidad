// Palabras cruzadas compartidas: un Durable Object por sala guarda la grilla y lo que escribió cada una.
// La solución nunca sale del servidor: los celus mandan letras y el servidor avisa qué palabras quedaron bien.
import { DurableObject } from 'cloudflare:workers';
import { PALABRAS } from './palabras.js';
import { generar } from './generador.js';

const COLOR_FIJO = { lore: '#e0195f', juji: '#1f6fd6', ceci: '#c25f00' };
const PALETA = ['#7b3fd1', '#0f8a5f', '#c2185b', '#00838f', '#8d6e00', '#5d4037', '#3949ab', '#d84315'];
const LETRA = /^[A-ZÑ]$/;

export class Crucigrama extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get('s')) || this.nuevo({});
    });
  }

  nuevo(jugadores) {
    const { publico, sol } = generar(PALABRAS);
    return { puzzle: publico, sol, fills: {}, resueltas: {}, jugadores, inicio: Date.now(), fin: null, gen: (this.s?.gen || 0) + 1 };
  }

  guardar() { return this.ctx.storage.put('s', this.s); }

  publico() {
    const { sol, ...resto } = this.s;
    const cursores = {};
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment();
      if (a?.pid && a.cur) cursores[a.pid] = a.cur;
    }
    return { t: 'todo', ...resto, cursores };
  }

  enviar(msg, excepto) {
    const txt = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) if (ws !== excepto) { try { ws.send(txt); } catch (e) {} }
  }

  async fetch(req) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Esperaba WebSocket', { status: 426 });
    const [cliente, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({});
    server.send(JSON.stringify(this.publico()));
    return new Response(null, { status: 101, webSocket: cliente });
  }

  celdasDe(p) {
    const out = [];
    for (let i = 0; i < p.len; i++) out.push(p.d === 'A' ? [p.r, p.c + i] : [p.r + i, p.c]);
    return out;
  }

  bloqueada(r, c) {
    const k = r + ',' + c;
    if (this.s.fills[k]?.pista) return true;
    return this.s.puzzle.palabras.some((p) => this.s.resueltas[p.id] && this.celdasDe(p).some(([rr, cc]) => rr === r && cc === c));
  }

  // Revisa las palabras que pasan por (r,c) y marca como resueltas las que están completas y bien.
  chequear(r, c, pid) {
    const nuevas = {};
    for (const p of this.s.puzzle.palabras) {
      if (this.s.resueltas[p.id]) continue;
      const cs = this.celdasDe(p);
      if (!cs.some(([rr, cc]) => rr === r && cc === c)) continue;
      if (cs.every(([rr, cc]) => this.s.fills[rr + ',' + cc]?.l === this.s.sol[rr][cc])) {
        nuevas[p.id] = pid;
        this.s.resueltas[p.id] = pid;
      }
    }
    if (!this.s.fin && this.s.puzzle.palabras.every((p) => this.s.resueltas[p.id])) this.s.fin = Date.now();
    return nuevas;
  }

  celdaValida(r, c) {
    return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && c >= 0 && r < this.s.puzzle.h && c < this.s.puzzle.w && this.s.sol[r][c] !== '#';
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 500) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const att = ws.deserializeAttachment() || {};

    if (m.t === 'hola') {
      const pid = String(m.pid || '');
      const nombre = String(m.nombre || '').trim().slice(0, 14);
      if (!/^[a-z0-9-]{4,40}$/i.test(pid) || !nombre) return;
      const usados = Object.values(this.s.jugadores).map((j) => j.color);
      const previo = this.s.jugadores[pid];
      const color = COLOR_FIJO[nombre.toLowerCase()] || (previo && !COLOR_FIJO[previo.nombre.toLowerCase()] ? previo.color : null) || PALETA.find((x) => !usados.includes(x)) || PALETA[Object.keys(this.s.jugadores).length % PALETA.length];
      this.s.jugadores[pid] = { nombre, color };
      ws.serializeAttachment({ pid, cur: null });
      await this.guardar();
      this.enviar({ t: 'jugadores', jugadores: this.s.jugadores });
      return;
    }

    const pid = att.pid;
    if (!pid) return;

    if (m.t === 'cursor') {
      const cur = this.celdaValida(m.r, m.c) ? { r: m.r, c: m.c, d: m.d === 'D' ? 'D' : 'A' } : null;
      ws.serializeAttachment({ pid, cur });
      this.enviar({ t: 'cursor', pid, cur }, ws);
      return;
    }

    if (m.t === 'letra' || m.t === 'pista') {
      const { r, c } = m;
      if (!this.celdaValida(r, c)) return;
      const k = r + ',' + c;
      if (this.bloqueada(r, c)) { ws.send(JSON.stringify({ t: 'delta', fills: { [k]: this.s.fills[k] || null } })); return; }
      let f = null;
      if (m.t === 'pista') f = { l: this.s.sol[r][c], by: pid, pista: true };
      else {
        const l = String(m.l || '');
        if (l && !LETRA.test(l)) return;
        f = l ? { l, by: pid } : null;
      }
      if (f) this.s.fills[k] = f; else delete this.s.fills[k];
      const resueltas = f ? this.chequear(r, c, pid) : {};
      await this.guardar();
      this.enviar({ t: 'delta', fills: { [k]: f }, resueltas, fin: this.s.fin });
      return;
    }

    if (m.t === 'revisar') {
      const mal = [];
      for (const [k, f] of Object.entries(this.s.fills)) {
        const [r, c] = k.split(',').map(Number);
        if (f.l !== this.s.sol[r][c]) mal.push(k);
      }
      this.enviar({ t: 'mal', mal, by: pid });
      return;
    }

    if (m.t === 'nueva') {
      this.s = this.nuevo(this.s.jugadores);
      await this.guardar();
      this.enviar(this.publico());
    }
  }

  webSocketClose(ws, code) {
    const a = ws.deserializeAttachment();
    if (a?.pid) this.enviar({ t: 'cursor', pid: a.pid, cur: null }, ws);
    try { ws.close(code, 'chau'); } catch (e) {}
  }
}

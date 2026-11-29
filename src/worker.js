// Contra la Humanidad: sirve la página (public/) y guarda la partida en un Durable Object.
// La API es mínima: GET /api/state, POST /api/set {path, data} y un WebSocket en /api/ws que avisa cada cambio.
import { DurableObject } from 'cloudflare:workers';
export { Crucigrama } from './cruzadas.js';
export { Salas } from './salas.js';
import { significadoHTTP } from './significados.js';

const PATH_OK = /^partidas\/viaje(\/(manos|jugadas)\/(Lore|Juji|Ceci))?$/;
const MAX_BODY = 20000;

export class Mesa extends DurableObject {
  async docs() {
    const all = await this.ctx.storage.list();
    return Object.fromEntries(all);
  }

  broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(text); } catch (e) {} }
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Esperaba WebSocket', { status: 426 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({ docs: await this.docs() }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/api/state') return Response.json({ docs: await this.docs() }, { headers: { 'cache-control': 'no-store' } });
    if (url.pathname === '/api/set' && req.method === 'POST') {
      const raw = await req.text();
      if (raw.length > MAX_BODY) return new Response('Muy grande', { status: 413 });
      let body; try { body = JSON.parse(raw); } catch (e) { return new Response('JSON inválido', { status: 400 }); }
      const { path, data } = body || {};
      if (typeof path !== 'string' || !PATH_OK.test(path)) return new Response('Ruta inválida', { status: 400 });
      if (data === null) await this.ctx.storage.delete(path);
      else if (typeof data === 'object' && !Array.isArray(data)) await this.ctx.storage.put(path, data);
      else return new Response('Datos inválidos', { status: 400 });
      this.broadcast({ path, data });
      return Response.json({ ok: true });
    }
    return new Response('No encontrado', { status: 404 });
  }

  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code, 'chau'); } catch (e) {} }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/api/cruzadas/significado') return significadoHTTP(req, ctx);
    if (url.pathname === '/api/cruzadas/ws') {
      const sala = (url.searchParams.get('sala') || 'viaje').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'viaje';
      const r = new Request(req);
      r.headers.set('x-sala', sala);
      return env.CRUCIGRAMA.get(env.CRUCIGRAMA.idFromName(sala)).fetch(r);
    }
    if ((url.pathname === '/api/cruzadas/salas' || url.pathname === '/api/cruzadas/ranking') && req.method === 'GET') {
      const registro = env.SALAS.get(env.SALAS.idFromName('registro'));
      return registro.fetch('https://registro' + (url.pathname.endsWith('salas') ? '/lista' : '/ranking'));
    }
    if (url.pathname.startsWith('/api/')) {
      const stub = env.MESA.get(env.MESA.idFromName('viaje'));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

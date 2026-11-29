// Registro de Palabras cruzadas: qué partidas hay abiertas y el historial de todas las terminadas (para el ranking).
// Cada partida (un Durable Object Crucigrama) le avisa acá cuando cambia algo que se ve en la lista.
import { DurableObject } from 'cloudflare:workers';

const DIAS_VISIBLE = 7;
const MAX_HIST = 1000;

export class Salas extends DurableObject {
  async fetch(req) {
    const url = new URL(req.url);
    const st = this.ctx.storage;

    if (req.method === 'POST' && url.pathname === '/reportar') {
      const d = await req.json();
      await st.put('s:' + d.sala, { ...d, t: Date.now() });
      return new Response('ok');
    }
    if (req.method === 'POST' && url.pathname === '/resultados') {
      const nuevos = await req.json();
      const hist = (await st.get('historial')) || [];
      hist.push(...nuevos);
      hist.sort((a, b) => a.fecha - b.fecha);
      while (hist.length > MAX_HIST) hist.shift();
      await st.put('historial', hist);
      return new Response('ok');
    }
    if (url.pathname === '/lista') {
      const todas = await st.list({ prefix: 's:' });
      const limite = Date.now() - DIAS_VISIBLE * 864e5;
      const salas = [], viejas = [];
      for (const [k, v] of todas) (v.t < limite ? viejas.push(k) : salas.push(v));
      if (viejas.length) await st.delete(viejas);
      salas.sort((a, b) => b.t - a.t);
      return Response.json({ salas: salas.slice(0, 40) }, { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/ranking') {
      const hist = (await st.get('historial')) || [];
      return Response.json({ ranking: ranking(hist), ultimas: hist.slice(-10).reverse() }, { headers: { 'cache-control': 'no-store' } });
    }
    return new Response('No encontrado', { status: 404 });
  }
}

function ranking(hist) {
  const t = {};
  for (const p of hist) for (const j of p.jugadoras) {
    const k = j.nombre.toLowerCase();
    const r = (t[k] ||= { nombre: j.nombre, color: j.color, ganadas: 0, jugadas: 0, record: -Infinity });
    r.nombre = j.nombre; r.color = j.color; r.jugadas++;
    if (j.gano) r.ganadas++;
    r.record = Math.max(r.record, j.puntos);
  }
  return Object.values(t).sort((a, b) => b.ganadas - a.ganadas || b.ganadas / b.jugadas - a.ganadas / a.jugadas || b.record - a.record);
}

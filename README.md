# Contra la Humanidad: edición viaje

Juego de cartas zarpado para Lore, Juji y Ceci, para jugar con 3 celus y, si quieren, un iPad en el medio.

**Link:** https://contra-la-humanidad.ceciliamar.workers.dev

## Cómo se juega

1. Abran el link en los tres celus. Cada una toca su nombre.
2. **iPad opcional:** si lo tienen, ábranlo con el mismo link y toquen *Soy la mesa*. Muestra la carta negra en grande, los puntos y las respuestas para leer entre todas. Sin iPad se juega igual: todo aparece también en los celus.
3. Una toca *Empezar partida*. A cada una le tocan 7 cartas blancas que solo ve en su celu.
4. Cada ronda hay una **jueza** (resaltada en amarillo) que lee la carta negra en voz alta y no juega. Le toca a una distinta cada ronda.
5. Las otras dos eligen su carta blanca y tocan *Jugar*. Si la carta dice *Elegí 2*, se tocan dos cartas en orden.
6. **La Tía Chuchi** (la tía del grupo de WhatsApp) tira una carta al azar.
7. La jueza lee las tres respuestas mezcladas, elige la que más la hizo reír y confirma. La ganadora suma un punto. Si gana la Tía, todas al rincón de la vergüenza.
8. Cualquiera toca *Siguiente ronda*.

En el **Menú**: saltear la carta negra, cambiar de jugadora (o pasar a mesa) y empezar una partida nueva. Las instrucciones también están adentro del juego, en *Cómo se juega*.

Si se corta la señal, recarguen: la partida queda guardada.

## Para desarrollar

- `public/index.html`: el juego (cartas, pantallas y lógica).
- `src/worker.js`: Worker de Cloudflare con un Durable Object que guarda la partida y avisa los cambios por WebSocket.
- `npm install`, después `npm run dev` para probar local y `npm run deploy` para publicar.

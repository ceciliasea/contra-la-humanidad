// Genera public/dic/palabras.txt: una palabra por línea, sin tildes (la ñ se respeta), ordenada.
// Base: an-array-of-spanish-words (~636 mil palabras con conjugaciones y plurales) + lunfardo y apócopes que le faltan.
// Los verbos con pronombres pegados (dale, decime) no van acá: los reconoce src/diccionario.js.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const base = require('an-array-of-spanish-words');

const EXTRA = `
fernet fernets birra birras bondi bondis pochoclo pochoclos chabon chabona chabones chabonas
bardear bardea bardean bardeo bardeas bardeaste bardeo yeta yetas chusmear chusmea chusmean chusmeo chusmeas chusmeando
morfi chupi wifi selfie selfies chat chats chatear chatea chatean email emails mail mails blog blogs wasap wasaps
tuit tuits tuitear celu celus compu compus finde findes depto deptos facu facus tablet tablets zoom ok
ra
ma pa mami papi mamis papis abu abus abue abues peli pelis seño seños porfa porfi compa compas tranqui tranquis
dire dires depre depres info infos promo promos expo expos ofi ofis bro bros mija mijas mijo mijos cuqui
milanga milangas cel cels kilo kilos poli polis kinder ña ño eñe ka biblio biblios dino dinos ñeri ñeris
fulbo fulbito chori choris cumpa cumpas mina profe tele cole bici celu
`.trim().split(/\s+/);

const norm = (w) => w.toLowerCase().replace(/ñ/g, '\u0001').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\u0001/g, 'ñ');
const set = new Set();
for (const w of [...base, ...EXTRA]) {
  const n = norm(w);
  if (n.length >= 2 && /^[a-zñ]+$/.test(n)) set.add(n);
}
const lista = [...set].sort();
mkdirSync(new URL('../public/dic/', import.meta.url), { recursive: true });
writeFileSync(new URL('../public/dic/palabras.txt', import.meta.url), lista.join('\n'));
console.log(`diccionario: ${lista.length} palabras`);

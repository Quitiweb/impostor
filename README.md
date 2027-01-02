# El Impostor

El juego del impostor para jugar en casa, cada uno con su móvil. El anfitrión crea una sala, comparte el enlace o el QR y empieza la partida. Las palabras se dicen en voz alta: no hay chat ni nada que escribir.

## Arrancar

Con Node 18 o superior. No hay que instalar dependencias.

```bash
npm start
```

La consola muestra dos direcciones. Abre cualquiera, crea la sala y pasa el enlace. Los móviles tienen que estar en la misma wifi que el ordenador. Si macOS pregunta si permites conexiones entrantes, acepta.

Con Docker hay que indicar la dirección del ordenador, porque desde dentro del contenedor no se puede averiguar:

```bash
docker build -t impostor .
docker run --rm -p 3000:3000 -e PUBLIC_URL=http://$(ipconfig getifaddr en0):3000 impostor
```

## Actualizar con una partida a medias

Las salas se guardan en `data/rooms.json`. Para con `Ctrl + C`, aplica el cambio y vuelve a lanzar `npm start`: los móviles se reconectan solos, cargan la versión nueva y siguen donde estaban, con sus puntos. Con `npm run dev` el servidor se reinicia solo al guardar cualquier cambio en `src` o `public`.

La dirección tiene que ser la misma. Si cambia la IP del ordenador, hay que volver a invitar. En un servidor que no conserve los archivos, como Render gratuito, define las variables de Upstash: las salas se guardan allí, y sobreviven a las pausas y a cada versión nueva.

## Enlaces de invitación en casa

WhatsApp no deja tocar direcciones como `http://192.168.1.20:3000`. Por eso la invitación se manda como `https://quitiweb.github.io/impostor/#…`, y el `index.html` de la raíz, publicado con GitHub Pages, lleva a la sala en la wifi. El QR apunta directo. Si el juego se abre desde un dominio o un túnel, se usa esa dirección.

## Jugar desde fuera de casa

Publícalo en cualquier servidor que ejecute Node o Docker, detrás de https, y define `PUBLIC_URL=https://tu-dominio`. Con https, además, la pantalla del móvil no se apaga durante la partida.

Para un rato, sirve un túnel: `cloudflared tunnel --url http://localhost:3000`. Abre tú también la dirección que te dé, y el enlace de invitación saldrá bien.

Debe haber un solo proceso. Las salas se borran tras 48 horas sin uso.

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `PORT` | Puerto | `3000` |
| `PUBLIC_URL` | Dirección que llevan los enlaces y el QR | La que se use en el navegador |
| `ROOMS_FILE` | Dónde se guardan las salas | `data/rooms.json` |
| `LINK_URL` | Web que convierte las invitaciones de casa en enlaces que se pueden tocar. Vacía, se manda la IP | `https://quitiweb.github.io/impostor` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Guardar las salas en Upstash en lugar de en un archivo | |

## Reglas

- De 3 a 20 jugadores. Impostores: 1 hasta 6 jugadores, 2 de 7 a 10, 3 de 11 a 15 y 4 desde 16. El anfitrión puede cambiarlo.
- El grupo solo ve la palabra. Los impostores solo ven la categoría, y no saben quiénes son los otros impostores.
- Los impostores se sortean en cada partida. Quien acaba de serlo lleva la mitad de papeletas en la siguiente, y la mitad de la mitad si repite, pero nunca cero.
- Modo adulto (por defecto) o infantil, con palabras que conocen los peques.
- Las palabras no se repiten hasta que han salido todas, aunque se cree otra sala.
- Por turnos, cada uno dice una palabra relacionada y pasa el turno. Después se vota.
- La votación es a ciegas: se ve cuántos votos tiene cada uno, no de quién son. El anfitrión puede hacerla pública.
- El más votado queda fuera. Si hay empate, no sale nadie y se juega otra ronda.
- Con 3 empates seguidos ganan los impostores. El anfitrión puede subirlo a 4 o 5. Si sale alguien, la cuenta vuelve a cero.
- El último impostor pillado puede ganar si adivina la palabra en voz alta. Alguien del grupo marca si ha acertado.
- Los impostores ganan si quedan tantos como los demás.
- Puntos: 1 para cada jugador del grupo si gana, 2 para cada impostor si ganan ellos.

## Código

- `src/words.js`: las palabras, por categorías. Añade las vuestras aquí.
- `src/game.js`: las reglas y lo que puede ver cada jugador.
- `src/server.js`: HTTP y salas.
- `src/store.js`: dónde se guardan las salas.
- `public/`: la web, sin compilación.

`npm test` ejecuta las pruebas.

Incluye [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) y las tipografías Alegreya y Alegreya Sans (SIL OFL 1.1).

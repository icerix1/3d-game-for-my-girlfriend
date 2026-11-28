# Nadie más

Prototipo de supervivencia en 3D con terror psicológico, para navegador (PC y móvil).
No hay ningún monstruo: solo el bosque, la noche y lo que tu cabeza cree escuchar.

## Cómo probarlo

No necesita instalación ni compilación. Hay que servir la carpeta por HTTP
(abrir `index.html` con doble clic no funciona porque usa módulos ES):

```
python3 -m http.server 8000
```

y abrir `http://localhost:8000`. Para probarlo en el celular, lo más simple es
activar GitHub Pages en el repo (Settings → Pages → rama → carpeta raíz).

Jugalo con auriculares: los sonidos están ubicados en el espacio.

## Controles

| | PC | Móvil |
|---|---|---|
| Moverse | WASD (Shift corre) | Mitad izquierda de la pantalla |
| Mirar | Mouse | Mitad derecha de la pantalla |
| Usar / agarrar / comer / beber | E | Botón |
| Hacer fogata (3 palos) | Q | Botón |
| Dormir (junto al fuego) | R | Botón |
| Linterna | F | Botón |

## Qué hay

- Bosque con niebla, laguna y ciclo día/noche (un día dura 10 minutos).
- Salud, hambre, sed, energía, calor y cordura.
- Palos, bayas, agua (a veces cae mal), fogatas que se consumen, dormir.
- La cordura baja en la oscuridad. Con cordura baja aparecen pasos que copian
  los tuyos, ramas que se quiebran, golpes, susurros, respiración, silencios
  repentinos, la linterna que falla, la fogata que parece apagada de lejos y
  pilas de piedras que no estaban.
- Todo el audio se genera con Web Audio; no hay archivos de sonido.

## Para probar rápido

Parámetros en la URL: `?hora=23&cordura=20&palos=6` arranca de noche, con poca
cordura y con palos. En la consola, `__game.mind.trigger(0, 'whisper')` dispara
un evento (`snap`, `silence`, `follow`, `knock`, `flicker`, `firelie`,
`whisper`, `cairn`, `breath`).

## Código

- `src/main.js`: bucle, controles, supervivencia, interfaz.
- `src/world.js`: terreno, árboles, objetos, luces, fogatas.
- `src/audio.js`: sonido procedural y posicional.
- `src/mind.js`: los eventos de cordura.
- `vendor/three.module.js`: Three.js r170 (licencia MIT).

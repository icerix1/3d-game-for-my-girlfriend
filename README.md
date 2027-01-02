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
| Moverse | WASD (Shift corre) | Mitad izquierda (palanca hasta el borde para correr) |
| Mirar | Mouse | Mitad derecha de la pantalla |
| Usar / agarrar / comer / beber | E | Botón |
| Segunda acción (leña, llenar lata) / hervir | G / H | Botón |
| Beber de la lata | V | Botón |
| Beber de la cantimplora / pasarle agua de la lata | L / O | Botón |
| Mochila: fabricar y comer | I | Botón de la mochila |
| Pescar / asar | K | Botón |
| Antorcha | X | Botón |
| Notas / mapa | N / M | Botón de la libreta |
| Revisar el cuerpo | B | Botón de la figura |
| Dormir (junto al fuego, en un refugio o, sin fuerzas, en el suelo) | R | Botón |
| Lavarte (en el agua o en el aljibe) | 1 | Botón |
| Linterna | F | Botón de la linterna |
| Acciones que no entran en pantalla | Tab (y el número del renglón) | Botón "Más" |

## Qué hay

**Mundo**
- Bosque por zonas: rodales de abetos y pinos altos, bosque mixto, robledales
  y manchones de abedul, con claros, renovales, arbustos y árboles muertos.
  Cada árbol se genera con ramificación al azar y se inclina y estira distinto,
  así que no hay copas simétricas ni filas de árboles iguales.
- El suelo acompaña: pasto en los claros, agujas bajo las coníferas y hojarasca
  bajo los árboles de hoja ancha.
- Laguna, arroyo, senderos, troncos caídos, tocones y campamentos abandonados.
- Juncos en la orilla de la laguna y a lo largo del arroyo: se cortan parado
  en tierra firme y vuelven a crecer.
- Ciclo de día y noche (el día dura 15 minutos y la noche 10; se empieza a las 6:40, con el sol ya arriba) y clima: despejado, nublado,
  lluvia y tormenta con relámpagos. Niebla más densa al amanecer.
- Animales inofensivos: pájaros que salen volando, un ciervo que huye,
  luciérnagas, y ojos que brillan con la linterna.

**Supervivencia**
- Salud, energía, calor, cordura y aliento para correr. No hay barra de hambre:
  el cuerpo pide proteínas, carbohidratos, grasas y agua, y cada una se gasta
  por algo distinto (el esfuerzo, las heridas y la fiebre, el frío).
- Cada comida da una mezcla distinta (la carne y el pescado, proteínas; bayas
  y raíces, carbohidratos; nueces y huevos, grasas). Lo que da cada una se
  anota la primera vez que la probás.
- Cada falta se siente distinto: sin carbohidratos te quedás sin aliento, sin
  proteínas la salud no vuelve sola y las heridas tardan, sin grasas sentís
  más el frío. En cero, cualquiera de las tres te saca salud.
- Mochila con peso máximo (10 kg): palos, leña, yesca, hojas, hierbas, pilas.
- Fogata: 3 palos para armarla y yesca (pasto seco) para encenderla; lleva unos
  segundos y puede fallar, sobre todo bajo la lluvia. Se alimenta con palos o leña.
- Agua: tomarla cruda puede dar parásitos. Con una lata se junta, se hierve en
  el fuego y se toma limpia. La lluvia también llena la lata.
- Los parásitos duran: unos quince minutos si no hacés nada. No dan fiebre;
  gastás lo que comés más rápido y te da sed.
- Comida: bayas rojas y hongos lisos se comen; las bayas oscuras y los hongos
  con pintas claras intoxican.
- Cuerpo (tecla B o el botón de la figura): cortes, sanguijuelas e infecciones. Los cortes se vendan con
  hojas; las infecciones se curan con hierba medicinal (flores blancas).
  Debajo de los brazos y las piernas hay una lista de lo que anda mal, con qué
  te hace y cómo se trata; lo que te está sacando salud va primero.
- Picaduras: mosquitos al atardecer cerca del agua (el fuego los corre) y
  bichos colorados si dormís sin cama de hojas. Solo pican: ponen nervioso y
  se van solas. Una hierba machacada las calma antes.
- Torcedura: rodar por un barranco o tropezar a oscuras te puede torcer el
  tobillo. Caminás despacio y no podés correr hasta entablillarlo (un palo y
  una hoja, desde Cuerpo); después es cuestión de tiempo.
- Refugio (6 palos y 6 hojas): protege de la lluvia y permite dormir.
- Linterna con pilas que se gastan.

**Plantas que no conocés**
- Seis plantas del bosque: flor amarilla (en los claros), baya blanca (bajo
  los abetos), helecho rojizo (a la sombra de los robles), hongo de repisa (al
  pie de los árboles muertos), espiga violeta (al borde de los barrancos) y
  berro de arroyo (en la orilla). Lo que hace cada una cambia con cada bosque:
  una se come, una baja la fiebre, una saca los parásitos, una sirve para
  heridas y picaduras, una despabila y una es veneno.
- La primera vez mordés una punta y anotás el gusto (dulzón, amargo, áspero);
  después se juntan. El gusto orienta pero no alcanza: hay tres amargas. El
  efecto se anota cuando lo vivís (la que baja la fiebre no hace nada si no
  tenés fiebre) y queda en Saber, con dónde crece cada una.
- Carbón: una fogata apagada deja carbón (G). Molido y tragado, desde la
  mochila, corta una intoxicación; con uno y la lata se filtra el agua sin
  hervirla.

**Objetivo**
- Hay cuatro campamentos abandonados sobre los recorridos (sendero a la laguna,
  nacimiento del arroyo, sendero sur y sendero largo). En cada mochila hay una
  nota (tecla N). La última dice dónde está la ruta: llegar a ella es salir.
  El cierre cambia según llegues de día o de noche, con qué cordura y con
  cuántas notas.

**Manos**
- Modelo con esqueleto: sostienen la linterna, y muestran lo que agarrás,
  comés o tomás. Al encender el fuego o armar el refugio trabajan las dos.

**Mochila (tecla I)**
- Fabricar: fogata, refugio, filo de piedra (2 piedras), lanza (1 palo y un
  filo), antorcha (1 palo y 1 yesca) y pilas de piedras para marcar el camino.
- El filo evita astillarte al juntar leña. La lanza sirve para pescar en la
  laguna (K); pican más al amanecer y al atardecer.
- Los juncos dan fibras (una más si tenés con qué cortar). Dos fibras, o tres
  de yesca, se trenzan en un cordel.
- Las recetas nuevas no están desde el principio: se anotan solas cuando
  tuviste sus materiales en la mano, y el aro de la libreta se pone verde. La
  lista muestra primero lo que podés hacer ahora y después el resto por rubro:
  fuego, herramientas, campamento, agua y comida, abrigo.
- Las herramientas se gastan. El filo aguanta 25 usos (uno por leño, dos por
  lanza, tres por trampa de peces) y la lanza 14 (cada tiro y cada intento de
  pesca); después se rompen. La mochila dice cómo viene cada una: usada,
  gastada, por romperse.
- Lanza con punta de piedra (1 palo, 1 piedra, 1 cordel y tener un filo):
  aguanta 30 usos y acierta más, cazando y pescando.
- El hacha no se rompe: a los 80 golpes pierde el filo (vuelve a dar un leño
  por golpe y, si tampoco tenés filo de piedra, te podés astillar) y se afila
  con una piedra.
- La antorcha se enciende en una fogata (X), alumbra menos que la linterna y
  se consume, pero no gasta pilas. Ocupa la misma mano que la linterna.
- En la fogata se asan pescado y hongos (K): asados alimentan mucho más.
- Dormir baja la fiebre, cura intoxicaciones y va sacando los parásitos.
- Entre lo que hay para comer y lo que se fabrica están las plantas que
  juntaste y los remedios (carbón molido).
- Arriba de todo están las barras de lo que el cuerpo pide y lo que hay para
  comer, con lo que da cada cosa si ya la probaste; debajo, lo que se fabrica.

**Mapa y guardado**
- La libreta (N) tiene un mapa (M) que se completa con lo que recorrés:
  senderos, arroyo, laguna, campamentos, tus fogatas, refugios y marcas.
- La partida se guarda sola en el dispositivo cada 15 segundos y al salir.
  El menú ofrece continuarla o empezar de nuevo; morir o escapar la borra.

**La noche y el terreno**
- La leña alcanza justo: un palo da poco más de medio minuto de fuego. De noche
  hace más frío y moverse cansa bastante más.
- Caminar a oscuras se puede, pero tropezás; correr a oscuras lastima.
- Dormir al descubierto sin que el fuego aguante la noche te resfría (fiebre).
  Se cura durmiendo seco y abrigado. Un fuego prendido a pocos pasos cuenta
  aunque no lo estés mirando.
- Barrancos: se bajan despacio; corriendo cuesta abajo rodás y te lastimás.
  El barro de la orilla frena y correr por el arroyo te puede empapar.

**Cosas que dejás armadas**
- Refugio mejorable desde la mochila, estando adentro: cama de hojas (mejor
  descanso) y pared de ramas (menos frío).
- Trampa de peces (4 palos y un filo, parado en el arroyo): junta hasta 2
  pescados sola, uno cada unas 4 horas de juego.
- Colector de lluvia (2 palos y 4 hojas): junta agua limpia cuando llueve.
- Secadero (4 palos y 2 de cordel, en tierra seca): se cuelgan hasta cuatro
  piezas de carne o pescado crudos y quedan hechas charqui, que no se echa a
  perder. Al sol la carne tarda unas ocho horas de juego y el pescado seis; con
  un fuego prendido al lado, menos de la mitad. De noche casi no avanza, la
  lluvia sin un techo cerca hace retroceder lo que está a medio secar (el botón
  del secadero avisa que se está mojando; lo que ya secó no se vuelve a mojar),
  y lo que queda demasiado tiempo colgado sin secarse se pudre. De
  lejos se ve cuántas piezas hay y, cuando están todas secas, se ven oscuras.
- Canasto (4 palos, 4 hojas y 2 de cordel, en tierra seca): guarda hasta 20 kg
  que no pesan en la mochila. Al abrirlo (E), la pestaña Mochila pasa a ser la
  hoja de guardar: tocar un renglón pasa una cosa y "todo" pasa las que entren.
  Lo fresco no se guarda: se echaría a perder igual.
- Fogón de piedras (6 piedras, junto a tu fuego): gasta un cuarto menos de leña,
  entra más leña y, cuando se apaga, guarda brasas unos minutos: se avivan
  con E, sin yesca y sin fallar. La lluvia sin techo las apaga antes.
- Reparo del fuego (3 palos, 4 hojas y 1 de cordel, junto a tu fuego): un
  techito sobre la fogata. La lluvia ya no le llega.
- Catre (4 palos y 2 de cordel, adentro del refugio, sobre la cama): se
  descansa más, no pican los bichos, la noche sin fuego enfría menos y no te
  ensuciás al dormir.

**El largo plazo**
- Lo que juntás vuelve a crecer, pero tarda: hojas y juncos, medio día; palos,
  yesca, hongos, nueces, bayas y nidos, entre dos y tres días; hierbas y
  raíces, casi cuatro. Cerca de donde estás (40 m) tarda el doble, y nada
  reaparece a la vista: hay que salir a buscar cada vez más lejos. Después de
  la lluvia salen hongos enseguida; después del viento hay ramas caídas. Las
  piedras no vuelven. A los troncos les vuelve la leña muy de a poco.
- La laguna tiene seis peces y el arroyo cuatro; vuelve uno cada tantas horas.
  Con pocos, pescar cuesta más; sin ninguno, no sale nada (y la trampa de
  peces espera). La caza también se agota: con la zona vacía, los lazos no
  atrapan, los animales que andaban cerca se espantan y tardan en volver.
- Mientras dormís el bosque sigue: rebrote, peces, trampas, colector y
  secadero avanzan las horas que dormiste.
- Dormir ya no repone siempre lo mismo. Suman el techo, la cama, el catre, la
  pared y un fuego que aguante la noche; restan el suelo pelado, la lluvia, el
  frío, la fiebre, una herida abierta, el hambre, la sed, las picaduras y el
  tobillo torcido. Al despertar el juego dice cómo dormiste y por qué. Las
  heridas vendadas cierran mientras dormís; las abiertas se infectan.
- De día solo te dormís si estás cansado (una siesta de tres horas). Sin fuego
  ni refugio, cuando ya no das más, te podés tirar a dormir en el suelo: se
  descansa poco y mal y te pican los bichos; de noche, además, amanecés con
  fiebre.
- Dos noches malas seguidas dan insomnio: la noche siguiente se corta a las
  cuatro horas. Se va con una noche buena.
- Mugre: trabajar con las manos (fuego, refugio, cazar, pescar, vaciar
  trampas, sacar raíces, caerte) ensucia. Sucio, comer te puede dar parásitos,
  una venda sin hierba se puede infectar igual, los cortes se infectan antes y
  las picaduras no se van. Lavarte en el agua o en el aljibe lo saca (tecla 1);
  la lluvia también, de a poco. El reloj y la hoja Cuerpo avisan.

**Pistas**
- La primera vez que se da cada situación aparece una pista corta (fogata,
  yesca, sed, heridas, fiebre, pendientes...). No se repiten.

**Partida, opciones y dificultad**
- Cada partida nueva arma un bosque distinto (otra laguna, otros senderos,
  otro relieve). `?semilla=0` es el bosque original; `?semilla=N` fija uno.
- En el menú, bajo "Opciones": dificultad (tranquila, normal, dura), gráficos,
  volumen, sensibilidad al mirar y tamaño de botones en celular.
- La dificultad cambia cuánto dura la leña, el frío de la noche, cuánto gasta
  el cuerpo (comida y agua), cada cuánto pasan los sustos, cuánto tarda el
  bosque en rebrotar y cuánto aguanta la comida fresca. Se elige al empezar
  la partida.
- Pausa con P o el botón de pausa. El menú guarda las últimas partidas
  terminadas y la mejor marca. El reloj muestra la marca (en días) de la
  dificultad elegida y avisa cuando la pasás.

**Más mundo**
- Nueces al pie de los robles, raíces (mejor asadas) y nidos con huevos.
- Rastros de quien estuvo antes: carpas, ropa colgada y troncos con una raya
  tallada por día.
- El amanecer tiene coro de pájaros y niebla; el mediodía es más limpio y el
  atardecer dura más. Cerca del agua gotea, en los barrancos hay eco y bajo
  los árboles cruje la madera.
- Si dormís con la cordura baja, soñás.

**Interfaz**
- En pantalla solo queda lo urgente: un medidor aparece cuando está crítico,
  y los bordes se tiñen de rojo con poca salud o de azul con frío.
- El reloj (C, o su botón) levanta la muñeca y muestra hora, objetivo y todos
  los medidores por unos segundos. La opción "Medidores siempre a la vista"
  vuelve a la interfaz clásica.
- En el reloj hay un dial de cuatro cuadrantes (P, C, G, A: proteínas,
  carbohidratos, grasas y agua) y un renglón con lo que sigue: lo más urgente
  para seguir vivo. Con la muñeca baja, el dial aparece chico solo cuando
  algún cuadrante está bajo, con su nombre al lado.
- Una sola libreta (I) con pestañas: Cuerpo, Mochila, Saber, Mapa, Papeles y
  Diario. En Saber queda lo que aprendiste: qué da cada comida que probaste y
  los males que ya tuviste, con su tratamiento, y las plantas que probaste.
- Los botones de acción tienen tope: cuatro en el celular y seis en la compu.
  Si hay más, las menos urgentes quedan detrás de "Más" (Tab), en una hoja
  que se cierra tocando afuera; en la compu cada renglón tiene su número.
- Subtítulos opcionales que describen cada sonido y de dónde viene.

**Animales y comida**
- Conejos y perdices: no atacan, huyen. Te dejan acercar si vas despacio.
  Se cazan con la lanza (K) o con una trampa de lazo (hay que alejarse).
- Manadas de ciervos, ranas de noche junto al agua, pájaros que se callan
  antes de la tormenta.
- La carne y el pescado frescos se echan a perder; ahumados (U) no. Ahumar
  gasta fuego (media leña por pieza) y con el fuego bajo no se puede: sirve
  para salvar una pieza apurado. El charqui del secadero alimenta lo mismo y
  no gasta nada, pero lleva horas.

**Más supervivencia**
- Las noches se enfrían con los días; algunas mañanas hay niebla cerrada.
- Poncho de hojas (8 hojas) y una manta que hay en la cabaña.
- Brasas en la lata (Z): encienden una fogata sin yesca y sin fallar.
- Señal de humo (Y, 4 hojas en una fogata): de día, sin lluvia y mejor desde
  un claro, pueden verte. Es otra forma de terminar la partida.
- Una cabaña derrumbada (da techo) y una torre de vigilancia (revela el mapa).
- El diario se escribe solo con lo que te va pasando.

**Lugares para explorar**
- Además de la cabaña y la torre: una camioneta abandonada, un aljibe de
  piedra (el único agua que no enferma), un puesto de caza, cuatro cruces y
  una caseta de radio con antena. Aparecen en el mapa al encontrarlos.
- Cada lugar guarda un papel con un pedazo de la historia y algo que cambia
  cómo jugás:
  - Cabaña: una **brújula** (cinta de rumbos arriba; marca la ruta y otros
    lugares cuando ya sabés dónde quedan), además de la manta.
  - Camioneta: una **mochila grande** (cargás 15 kg en vez de 10).
  - Puesto de caza: un **hacha** (cada tronco da el doble de leña, sin astillas,
    mientras tenga filo).
  - Aljibe: una **cantimplora** (tres tragos de agua buena; se llena en el
    aljibe, en el colector de lluvia o con agua hervida de la lata).
  - Torre: dibuja el mapa entero.
- La radio funciona con una pila: si llamás, la señal de humo tiene muchas
  más chances de que te vean.

**Papeles**
- Las pistas aparecen como un papel en pantalla: se cierran con un toque
  (Enter en la compu).
- La pestaña Papeles de la libreta guarda todo para releer: las notas de la
  mochila, los papeles de cada lugar y las pistas que ya viste.

**El misterio**
- Son diez papeles: las cuatro notas de las mochilas y uno por lugar. Al
  juntarlos todos, el mapa marca en rojo dónde paró por última vez quien
  estuvo antes, y la brújula apunta hacia ahí.
- En ese campamento está su última hoja. Leerla calma la cabeza por el resto
  de la partida y cambia el final.

**Sensación**
- Cada cosa que juntás aparece un instante en pantalla ("+1 Palos") y suena
  según lo que es: madera, hojas, piedra, metal, comida.
- Fabricar, prender el fuego, acertar con la lanza, encontrar algo y
  lastimarte tienen su sonido, un gesto de la cámara y vibración (en celulares
  que la permiten; el iPhone no deja vibrar desde el navegador).

**Terror**
- La cordura baja en la oscuridad. Con cordura baja aparecen pasos que copian
  los tuyos, ramas que se quiebran, golpes, susurros, respiración, silencios
  repentinos, la linterna que falla, la fogata que parece apagada de lejos y
  pilas de piedras que no estaban. También usa lo tuyo: una marca en el mapa
  que no dibujaste, un palo que falta, una frase de una nota que cambió.
  No existe ninguna criatura.

**Sonido**
- Grabaciones reales (lluvia, viento, fuego, grillos, arroyo, truenos, pasos,
  ramas) con paneo 3D. Si alguna no carga, se usa una versión sintetizada.

## Gráficos y rendimiento

En el menú se elige la calidad (Automático, Bajos, Medios, Altos). En celular
el modo automático usa Bajos o Medios según el equipo.

| | Bajos | Medios | Altos |
|---|---|---|---|
| Sombras (shadow map) | no | sol y luna | sol, luna, fogata y linterna |
| Materiales PBR (rugosidad, brillo, luz del cielo) | no | sí, salvo el suelo | sí |
| Relieve por píxel (normal map) | no | sí | sí |
| Nubes con volumen | 16 pasos, cada 1,2 s | 24 pasos, cada 0,5 s | 36 pasos, cada 0,2 s |
| Resplandor (bloom) | no | a un cuarto de resolución | a media resolución |
| Reflejos del agua en pantalla y fondo visible | no | no | sí |
| Oclusión ambiental | no | no | sí |
| Postprocesado (tonos, grano, viñeta) | no | sí | sí |
| Polvo en el aire y hojas que caen | poco | medio | mucho |
| Pasto y detalle de árboles | poco | medio | mucho |
| Distancia de visión | 70 m | 95 m | 140 m |

Cómo está hecho cada efecto:

- **Rocas de Blender.** Las rocas sueltas, las piedras que se juntan, las del
  fogón y las de las marcas son cuatro modelos esculpidos en Blender
  (`tools/blender/rocks.py`): de una malla densa se saca una liviana de 260
  triángulos y se hornean el relieve, el color, la oclusión y la rugosidad en
  un atlas. Se dibujan por instancias. Para rehacerlas: `pip install bpy` y
  `python3 tools/blender/rocks.py`.
- **PBR.** En Medios y Altos el suelo, la piedra, la corteza, la madera y el
  metal usan rugosidad y brillo reales. Con lluvia el suelo, las rocas y los
  troncos se ven mojados.
- **Luz del cielo.** El color del cielo de cada hora se convierte en un mapa de
  entorno que rellena las sombras y da los reflejos suaves. Junto con la luz de
  cielo y suelo y la oclusión ambiental es una aproximación a la iluminación
  global; no hay rebotes de luz calculados en tiempo real.
- **Nubes con volumen.** Se recorre a pasos una capa de nubes sumando su
  densidad y la luz que les llega, con el borde brillante a contraluz. No se
  calcula en cada píxel de la pantalla: se pinta cada tanto en una textura
  chica que cubre toda la bóveda y el cielo solo la lee, así que cuesta casi
  nada y alcanza también para Bajos.
- **Agua.** En Altos la escena se dibuja primero sin el agua; el agua toma de
  ahí el fondo (torcido por las ondas y más oscuro con la profundidad) y los
  reflejos de la orilla, trazados en la pantalla. Solo se hace cerca del agua.
- **Partículas.** Fuego, chispas, humo, vaho, lluvia y luciérnagas, y ahora
  polvo que brilla a contraluz y hojas secas que caen con el viento. Las del
  aire se mueven en el shader, sin costo por cuadro en JavaScript.

Otras optimizaciones: las rocas se funden en una malla por zona de 50 m (las
chicas con un modelo de 84 triángulos) y los árboles van en bloques de 44 m,
que no se dibujan fuera de la vista ni detrás de la niebla; los objetos chicos
(palos, piedras, hongos) no se dibujan de lejos; el terreno está partido en bloques que no se dibujan
fuera de la vista o de la niebla; las sombras se recalculan solo cuando te
movés de zona o gira el sol; los objetos fijos no recalculan su posición; en
pausa o con la pestaña oculta el juego no dibuja; y en Bajos no hay relieve
por píxel, el audio 3D es más liviano y hay menos modelos de árbol distintos.

Además la resolución baja sola cuando no se llega a los fps y vuelve a subir
cuando sobra. Si con la resolución al mínimo todavía no alcanza, se recorta
también la cantidad de pasto y plantas. Los árboles están agrupados en bloques que se dejan de dibujar
cuando la niebla los tapa.

## Para probar rápido

Parámetros en la URL: `?semilla=0&hora=23&cordura=20&palos=6` arranca de noche, con poca
cordura y con palos; `?q=baja|media|alta` fuerza la calidad y
`?clima=clear|overcast|rain|storm` el clima inicial; `?prot=20&carb=20&grasa=20`
fijan lo que el cuerpo tiene de cada cosa; `?mugre=80` arranca sucio; `?flora=2` arranca con las seis plantas ya conocidas. En la consola, `__game.mind.trigger(0, 'whisper')` dispara
un evento (`snap`, `silence`, `follow`, `knock`, `flicker`, `firelie`,
`whisper`, `cairn`, `breath`).

## Código

- `src/main.js`: bucle, controles, acciones, interfaz, resolución adaptativa.
- `src/terrain.js`: alturas, laguna, arroyo, senderos y claros.
- `src/world.js`: terreno, rocas, objetos, luces, fogatas, refugios.
- `src/vegetation.js`: árboles y sotobosque (instanciados, con viento).
- `src/fx.js`: cielo y nubes, agua y sus reflejos, lluvia, luciérnagas, polvo y hojas, fuego, luz del cielo y postprocesado.
- `src/weather.js`: clima y relámpagos.
- `src/survival.js`: necesidades, mochila, heridas, enfermedades, panel del cuerpo.
- `src/flora.js`: las seis plantas, sus gustos y el papel que le toca a cada una según la semilla.
- `src/hands.js`: brazos en primera persona (modelo de mano con esqueleto).
- `src/fauna.js`: pájaros, ciervos y ojos en la oscuridad.
- `src/prey.js`: conejos y perdices que se pueden cazar.
- `src/textures.js`: carga de texturas y del atlas de vegetación (fotos de hojas reales).
- `src/quality.js`: niveles de calidad.
- `src/models.js`: carga de los modelos hechos en Blender.
- `tools/blender/`: los scripts de Blender que generan `assets/models/`.
- `src/audio.js`: sonido grabado y sintetizado, posicional.
- `src/mind.js`: los eventos de cordura.
- `vendor/`: Three.js r170 y sus pases de postprocesado (licencia MIT).
- `assets/`: texturas de Poly Haven, hojas de ambientCG y sonidos de Freesound (CC0), y manos de WebXR Input Profiles (MIT)
  (créditos en `assets/LICENSE.txt` y `assets/snd/CREDITS.txt`).

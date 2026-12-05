# Windy

La previsión de viento, rachas, olas y temperatura de sus spots de kite,
windsurf, wing o surf, por [Windy](https://www.windy.com) (API Point Forecast),
en Gladys: un dispositivo por spot, un widget de panel y disparadores de escena
para preparar una sesión o recoger la sombrilla antes de las rachas.

> Desarrollada sin clave Professional: sus comentarios son bienvenidos. La
> integración se ha probado contra un servidor Windy falso que sigue la
> documentación oficial, y contra las respuestas de error reales de la API.

Esta integración está sin afiliación con Windy (Windyty, SE).

## Lo que obtiene

- **Un dispositivo por spot**, llamado «Windy &lt;spot&gt;»: viento, rachas,
  dirección del viento (en grados, de dónde viene el viento), temperatura y un
  texto «Próximas horas» con el viento dentro de 3, 6 y 9 horas («13:00 25 km/h
  NO · 16:00 32 km/h NO · 19:00 35 km/h NO»). Con un modelo de olas: altura,
  periodo y dirección de las olas.
- **Valores de «ahora»**, interpolados entre los pasos de la previsión (cada
  hora o cada 3 horas según el modelo), actualizados cada minuto.
- **Un widget de panel**: el spot ahora, un gráfico del viento y las rachas en
  24 horas, la próxima ventana de viento, las próximas rachas fuertes y las
  olas.
- **Dos disparadores de escena**: una ventana de viento (viento en su rango y de
  su dirección) y rachas fuertes, al empezar o unas horas antes.
- **Una acción de escena** que da la próxima ventana de viento a las acciones
  siguientes (para enviarla en un mensaje, por ejemplo).

¿Por qué no Surfline? Surfline no tiene API oficial: solo se usa Windy.

## Requisitos

- Gladys Assistant 5.1 o posterior, con acceso a internet.
- Una **clave de API Windy Point Forecast**, creada en
  [api.windy.com/keys](https://api.windy.com/keys). Las claves de las API Map
  Forecast o Webcams no sirven.
  - La clave de **prueba** gratuita permite 500 peticiones al día y los modelos
    GFS, ICON-EU, AROME, NAM y GFS Wave, pero **Windy mezcla al azar y modifica
    ligeramente sus datos**: los valores no son la previsión real. Sirve para
    probar la integración, no para preparar una sesión.
  - La clave **Professional** (de pago, vea
    [los planes](https://api.windy.com/point-forecast/pricing)) da la previsión
    real, todos los modelos y 10 000 peticiones al día.

## Configuración

### Ajustes

| Ajuste                                     | Qué hace                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clave de API Point Forecast                | Su clave. Solo se envía a api.windy.com, en el cuerpo de las peticiones.                                                                                                                                |
| Spots                                      | `Nombre: latitud, longitud` y, opcionalmente, la dirección de viento ideal, spots separados por `;` (8 como máximo). Ejemplo: `Leucate: 42.91, 3.05, NO; La Torche: 47.84, -4.35`.                      |
| Modelo meteorológico                       | GFS (global, por defecto), ICON-EU, AROME (Francia), NAM (EE. UU.)… Los modelos marcados «clave Professional» se rechazan con una clave de prueba. Fuera de su zona, un modelo regional no tiene datos. |
| Modelo de olas                             | Ninguno (por defecto) o un modelo de olas: añade altura, periodo y dirección de las olas, con una segunda petición por spot.                                                                            |
| Frecuencia de actualización                | Cada 1, 2, 3 (por defecto) o 6 horas.                                                                                                                                                                   |
| Unidad del viento                          | km/h (por defecto), nudos o m/s: de los textos, del widget y de los umbrales. Gladys no tiene unidad nudo: en nudos, los dispositivos siguen en km/h.                                                   |
| Ventana de viento: viento mínimo / máximo  | El rango de viento medio de una buena sesión, en la unidad del viento (20 a 45 por defecto). Un máximo de 0 significa sin máximo.                                                                       |
| Ventana de viento: tolerancia de dirección | ± 30, 45 (por defecto), 60 o 90 grados alrededor de la dirección ideal de un spot. Un spot sin dirección acepta cualquier viento.                                                                       |
| Rachas fuertes desde                       | Rachas que lanzan el disparador «Rachas fuertes», en la unidad del viento (60 por defecto, 0 para desactivarlo).                                                                                        |
| Idioma de los textos                       | De los nombres (fijados al crear los dispositivos) y de las frases enviadas a las escenas. Francés por defecto.                                                                                         |

### Spots

- Las coordenadas se escriben con **punto** decimal (la coma separa la latitud,
  la longitud y la dirección). Windy las redondea a 2 decimales (unos 1 km): la
  posición redondeada es la identidad del spot. Cambiar el nombre de un spot
  conserva su dispositivo; moverlo crea uno nuevo.
- La dirección ideal es aquella **de donde viene** el viento: en grados (`270`)
  o como punto cardinal (`O`, `ONO`, o en inglés `W`, `WNW`).
- El botón **Comprobar la clave** pide la previsión del primer spot (una
  petición de la cuota) e indica si la clave funciona y si es una clave de
  prueba.

Guarde y, después, cree los dispositivos en la pestaña **Descubrir**: solo se
piden a Windy los spots cuyo dispositivo existe en Gladys.

## Dispositivos

| Función               | Tipo                             | Unidad     |
| --------------------- | -------------------------------- | ---------- |
| Viento                | Sensor de velocidad              | km/h (m/s) |
| Rachas                | Sensor de velocidad              | km/h (m/s) |
| Dirección del viento  | Ángulo, de dónde viene el viento | grados     |
| Temperatura           | Sensor de temperatura            | °C         |
| Próximas horas        | Texto                            |            |
| Altura de las olas    | Nivel (con un modelo de olas)    | m          |
| Periodo de las olas   | Duración (con un modelo de olas) | segundos   |
| Dirección de las olas | Ángulo (con un modelo de olas)   | grados     |

Tras un cambio del modelo de olas o de la unidad del viento, pulse
**Actualizar** en los dispositivos de la pestaña Descubrir.

## Widget de panel

**Previsión Windy del spot**: elija un spot (vacío: el primer spot creado).
Muestra el nombre dado en Gladys, el modelo y la hora de la previsión (con un
aviso para una clave de prueba), mosaicos en directo para el viento, las rachas
y la dirección (o las olas), el viento y las rachas de las próximas 24 horas con
el inicio de las ventanas de viento, la próxima ventana, las próximas rachas
fuertes y las olas ahora. El gráfico y el botón «Abrir en Windy» se pueden
ocultar en los ajustes del widget.

## Disparadores de escena

| Disparador               | Cuándo                                                                                                | Filtros      |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | ------------ |
| Windy: ventana de viento | El viento medio previsto de un spot entra en su rango y su dirección: al empezar, o de 1 a 24 h antes | Spot, cuándo |
| Windy: rachas fuertes    | Las rachas previstas alcanzan su umbral: al empezar, o de 1 a 12 h antes                              | Spot, cuándo |

Variables: spot, hora de inicio y de fin, inicio (ISO 8601), viento medio y
racha máxima en la unidad del viento, dirección (en grados y como punto
cardinal), unidad y una frase lista («Ventana de viento en Leucate dentro de 2 h
(13:00): 26 km/h NO, rachas 52 km/h, hasta las 19:00»). Una ventana es la serie
de pasos de la previsión que cumplen las condiciones; su inicio sigue los pasos
del modelo (cada 1 o 3 horas). Cada evento se envía una sola vez por ventana,
aunque las previsiones siguientes la desplacen un poco.

## Acción de escena

**Windy: obtener la próxima ventana de viento**: para un spot, la próxima
ventana (en curso o por venir) con las mismas variables, más las horas hasta su
inicio. Falla (en rojo) cuando la previsión no tiene ninguna ventana: ponga una
condición después, o úsela en una escena que pueda detenerse ahí.

## Ejemplos de escenas

- _Sesión de kite_: disparador «Windy: ventana de viento», spot Leucate, 3 h
  antes → enviarme `{{triggerEvent.data.summary}}`.
- _Sombrilla_: disparador «Windy: rachas fuertes», spot Casa, 1 h antes →
  recoger el toldo, enviar un mensaje.
- _Parte de la mañana_: todos los días a las 7:00 → «Windy: obtener la próxima
  ventana de viento» → enviar la frase.

## Fuentes de datos y cuotas

- Datos: [API Windy Point Forecast v2](https://api.windy.com/point-forecast/docs),
  modelos de la NOAA (GFS, NAM, HRRR), del DWD (ICON), de Météo-France (AROME) y
  de Environment Canada. ECMWF no está disponible en esta API.
- Una petición por spot y por actualización (dos con un modelo de olas), solo
  para los dispositivos creados. 8 spots con olas cada hora suman 384 peticiones
  al día, por debajo de las 500 de la clave de prueba. Las previsiones se
  guardan en `/data`: un reinicio no pide nada.
- Cuando se alcanza la cuota diaria (HTTP 429), no se pide nada hasta la
  medianoche UTC. Una clave rechazada no se vuelve a intentar hasta un cambio de
  la configuración.

## Solución de problemas

- **«Windy rechaza la clave de API»**: copie de nuevo la clave Point Forecast
  desde api.windy.com/keys; una clave Map Forecast no sirve.
- **Los valores parecen extraños o cambian de una actualización a otra**: con
  una clave de prueba, Windy mezcla sus datos a propósito.
- **Ningún valor en un spot**: un modelo regional (AROME, ICON-D2, NAM…) no
  tiene datos fuera de su zona; los registros dicen «has no forecast here».
  Elija GFS.
- **Ningún valor de olas**: un modelo de olas no tiene datos en un lago o lejos
  de la costa.
- **Registros**: nada en nivel info en funcionamiento normal; ponga
  `LOG_LEVEL=debug` para ver cada ciclo. La clave nunca se escribe.

## Límites

- Una previsión, no una medida: no hay estación de viento en directo.
- «Ahora» se interpola entre pasos de previsión de 1 a 3 horas, y el inicio de
  una ventana tiene la precisión de esos pasos.
- 8 spots como máximo. Las horas están en la zona horaria de Gladys.
- No para la navegación ni la seguridad en el mar: consulte la previsión
  oficial antes de salir.

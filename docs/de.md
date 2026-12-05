# Windy

Die Vorhersage für Wind, Böen, Wellen und Temperatur deiner Kite-, Windsurf-,
Wing- oder Surfspots, von [Windy](https://www.windy.com) (Point-Forecast-API),
in Gladys: ein Gerät pro Spot, ein Dashboard-Widget und Szenenauslöser, um eine
Session zu planen oder den Sonnenschirm vor den Böen reinzuholen.

> Ohne Professional-Schlüssel entwickelt: Rückmeldungen willkommen. Die
> Integration wurde gegen einen falschen Windy-Server getestet, der der
> offiziellen Dokumentation folgt, und gegen die echten Fehlerantworten der API.

Diese Integration ist nicht mit Windy verbunden (Windyty, SE).

## Was du bekommst

- **Ein Gerät pro Spot**, „Windy &lt;Spot&gt;“ genannt: Wind, Böen,
  Windrichtung (in Grad, woher der Wind kommt), Temperatur und ein Text „Nächste
  Stunden“ mit dem Wind in 3, 6 und 9 Stunden („13:00 25 km/h NW · 16:00 32 km/h
  NW · 19:00 35 km/h NW“). Mit einem Wellenmodell: Wellenhöhe, -periode und
  -richtung.
- **Werte für „jetzt“**, zwischen den Schritten der Vorhersage interpoliert
  (stündlich oder alle 3 Stunden je nach Modell), jede Minute aktualisiert.
- **Ein Dashboard-Widget**: der Spot jetzt, ein 24-Stunden-Diagramm von Wind und
  Böen, das nächste Windfenster, die nächsten starken Böen und die Wellen.
- **Zwei Szenenauslöser**: ein Windfenster (Wind in deinem Bereich und aus
  deiner Richtung) und starke Böen, zu ihrem Beginn oder einige Stunden vorher.
- **Eine Szenenaktion**, die den folgenden Aktionen das nächste Windfenster gibt
  (zum Beispiel, um es in einer Nachricht zu senden).

Warum nicht Surfline? Surfline hat keine offizielle API: Nur Windy wird
verwendet.

## Voraussetzungen

- Gladys Assistant 5.1 oder neuer, mit Internetzugang.
- Ein **API-Schlüssel für Windy Point Forecast**, erstellt auf
  [api.windy.com/keys](https://api.windy.com/keys). Schlüssel der APIs Map
  Forecast oder Webcams gehen nicht.
  - Der kostenlose **Testschlüssel** erlaubt 500 Anfragen pro Tag und die
    Modelle GFS, ICON-EU, AROME, NAM und GFS Wave, aber **Windy mischt seine
    Daten zufällig und verändert sie leicht**: Die Werte sind nicht die echte
    Vorhersage. Er ist zum Ausprobieren der Integration da, nicht zum Planen
    einer Session.
  - Der **Professional**-Schlüssel (kostenpflichtig, siehe
    [die Tarife](https://api.windy.com/point-forecast/pricing)) liefert die echte
    Vorhersage, alle Modelle und 10.000 Anfragen pro Tag.

## Konfiguration

### Einstellungen

| Einstellung                      | Was sie tut                                                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Point-Forecast-API-Schlüssel     | Dein Schlüssel. Er geht nur an api.windy.com, im Body der Anfragen.                                                                                                                                                      |
| Spots                            | `Name: Breitengrad, Längengrad` und optional die ideale Windrichtung, Spots durch `;` getrennt (höchstens 8). Beispiel: `Leucate: 42.91, 3.05, NW; La Torche: 47.84, -4.35`.                                             |
| Wettermodell                     | GFS (global, Standard), ICON-EU, AROME (Frankreich), NAM (USA) … Die mit „Professional-Schlüssel“ markierten Modelle werden einem Testschlüssel verweigert. Außerhalb seines Gebiets hat ein Regionalmodell keine Daten. |
| Wellenmodell                     | Keine (Standard) oder ein Wellenmodell: fügt Wellenhöhe, -periode und -richtung hinzu, mit einer zweiten Anfrage pro Spot.                                                                                               |
| Aktualisierungsintervall         | Alle 1, 2, 3 (Standard) oder 6 Stunden.                                                                                                                                                                                  |
| Windeinheit                      | km/h (Standard), Knoten oder m/s: der Texte, des Widgets und der Schwellen. Gladys hat keine Knoten-Einheit: In Knoten bleiben die Geräte in km/h.                                                                       |
| Windfenster: Mindest-/Höchstwind | Der Bereich des Mittelwinds einer guten Session, in der Windeinheit (Standard 20 bis 45). Ein Maximum von 0 heißt: kein Maximum.                                                                                         |
| Windfenster: Richtungstoleranz   | ± 30, 45 (Standard), 60 oder 90 Grad um die ideale Richtung eines Spots. Ein Spot ohne Richtung nimmt jeden Wind.                                                                                                        |
| Starke Böen ab                   | Böen, die den Auslöser „Starke Böen“ starten, in der Windeinheit (Standard 60, 0 zum Ausschalten).                                                                                                                       |
| Sprache der Texte                | Der Namen (beim Anlegen der Geräte festgelegt) und der Sätze für die Szenen. Standard: Französisch.                                                                                                                      |

### Spots

- Koordinaten werden mit **Punkt** als Dezimaltrennzeichen geschrieben (das
  Komma trennt Breitengrad, Längengrad und Richtung). Windy rundet sie auf 2
  Nachkommastellen (etwa 1 km): Die gerundete Position ist die Identität des
  Spots. Einen Spot umbenennen behält sein Gerät; ihn verschieben legt ein neues
  an.
- Die ideale Richtung ist die, **aus der** der Wind kommt: in Grad (`270`) oder
  als Himmelsrichtung (`W`, `WNW`, oder auf Französisch `O`, `ONO`).
- Die Schaltfläche **Schlüssel prüfen** fragt die Vorhersage des ersten Spots ab
  (eine Anfrage des Kontingents) und sagt, ob der Schlüssel geht und ob es ein
  Testschlüssel ist.

Speichere und lege dann die Geräte im Tab **Entdecken** an: Nur die Spots, deren
Gerät in Gladys existiert, werden bei Windy abgefragt.

## Geräte

| Funktion        | Typ                             | Einheit    |
| --------------- | ------------------------------- | ---------- |
| Wind            | Geschwindigkeitssensor          | km/h (m/s) |
| Böen            | Geschwindigkeitssensor          | km/h (m/s) |
| Windrichtung    | Winkel, woher der Wind kommt    | Grad       |
| Temperatur      | Temperatursensor                | °C         |
| Nächste Stunden | Text                            |            |
| Wellenhöhe      | Pegel (mit einem Wellenmodell)  | m          |
| Wellenperiode   | Dauer (mit einem Wellenmodell)  | Sekunden   |
| Wellenrichtung  | Winkel (mit einem Wellenmodell) | Grad       |

Klicke nach einer Änderung des Wellenmodells oder der Windeinheit im Tab
Entdecken bei den Geräten auf **Aktualisieren**.

## Dashboard-Widget

**Windy-Spotvorhersage**: Wähle einen Spot (leer: der zuerst angelegte Spot).
Es zeigt den in Gladys vergebenen Namen, das Modell und die Uhrzeit der
Vorhersage (mit einer Warnung bei einem Testschlüssel), Live-Kacheln für Wind,
Böen und Richtung (oder die Wellen), Wind und Böen der nächsten 24 Stunden mit
dem Beginn der Windfenster, das nächste Windfenster, die nächsten starken Böen
und die Wellen jetzt. Das Diagramm und die Schaltfläche „In Windy öffnen“ lassen
sich in den Widget-Einstellungen ausblenden.

## Szenenauslöser

| Auslöser           | Wann                                                                                                                     | Filter     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Windy: Windfenster | Der vorhergesagte Mittelwind eines Spots kommt in deinen Bereich und deine Richtung: zu Beginn oder 1 bis 24 Std. vorher | Spot, wann |
| Windy: starke Böen | Die vorhergesagten Böen erreichen deine Schwelle: zu Beginn oder 1 bis 12 Std. vorher                                    | Spot, wann |

Variablen: Spot, Start- und Endzeit, Beginn (ISO 8601), Mittelwind und stärkste
Böe in der Windeinheit, Richtung (in Grad und als Himmelsrichtung), Einheit und
ein fertiger Satz („Windfenster in Leucate in 2 Std. (13:00): 26 km/h NW, Böen
52 km/h, bis 19:00“). Ein Windfenster ist die Folge der Vorhersageschritte, die
die Bedingungen erfüllen; sein Beginn folgt den Schritten des Modells (alle 1
oder 3 Stunden). Jedes Ereignis wird nur einmal pro Fenster gesendet, auch wenn
die nächsten Vorhersagen es etwas verschieben.

## Szenenaktion

**Windy: nächstes Windfenster abrufen**: für einen Spot das nächste Fenster
(laufend oder kommend) mit denselben Variablen, dazu die Stunden bis zu seinem
Beginn. Die Aktion schlägt fehl (rot), wenn die Vorhersage kein Fenster hat: Setze eine
Bedingung dahinter oder nutze sie in einer Szene, die dort enden darf.

## Szenenbeispiele

- _Kite-Session_: Auslöser „Windy: Windfenster“, Spot Leucate, 3 Std. vorher →
  schicke mir `{{triggerEvent.data.summary}}`.
- _Sonnenschirm_: Auslöser „Windy: starke Böen“, Spot Zuhause, 1 Std. vorher →
  Markise einfahren, Nachricht senden.
- _Morgenbericht_: jeden Tag um 7:00 → „Windy: nächstes Windfenster abrufen“ →
  den Satz senden.

## Datenquellen und Kontingente

- Daten: [Windy Point Forecast API v2](https://api.windy.com/point-forecast/docs),
  Modelle von NOAA (GFS, NAM, HRRR), DWD (ICON), Météo-France (AROME) und
  Environment Canada. ECMWF ist in dieser API nicht verfügbar.
- Eine Anfrage pro Spot und Aktualisierung (zwei mit einem Wellenmodell), nur
  für die angelegten Geräte. 8 Spots mit Wellen jede Stunde ergeben 384 Anfragen
  pro Tag, unter den 500 des Testschlüssels. Die Vorhersagen werden in `/data`
  gespeichert: Ein Neustart fragt nichts ab.
- Ist das Tageskontingent erreicht (HTTP 429), wird bis Mitternacht UTC nichts
  mehr abgefragt. Ein abgelehnter Schlüssel wird bis zu einer Änderung der
  Konfiguration nicht mehr versucht.

## Fehlerbehebung

- **„Windy lehnt den API-Schlüssel ab“**: Kopiere den Point-Forecast-Schlüssel
  erneut von api.windy.com/keys; ein Map-Forecast-Schlüssel geht nicht.
- **Die Werte wirken seltsam oder ändern sich von einer Aktualisierung zur
  nächsten**: Mit einem Testschlüssel mischt Windy seine Daten absichtlich.
- **Kein Wert für einen Spot**: Ein Regionalmodell (AROME, ICON-D2, NAM …) hat
  außerhalb seines Gebiets keine Daten; die Protokolle sagen „has no forecast
  here“. Wähle GFS.
- **Keine Wellenwerte**: Ein Wellenmodell hat auf einem See oder weit im
  Landesinneren keine Daten.
- **Protokolle**: Im Normalbetrieb nichts auf Info-Ebene; setze
  `LOG_LEVEL=debug`, um jeden Zyklus zu sehen. Der Schlüssel wird nie
  geschrieben.

## Grenzen

- Eine Vorhersage, keine Messung: keine Live-Windstation.
- „Jetzt“ wird zwischen Vorhersageschritten von 1 bis 3 Stunden interpoliert,
  und der Beginn eines Windfensters hat die Genauigkeit dieser Schritte.
- Höchstens 8 Spots. Die Uhrzeiten sind in der Zeitzone von Gladys.
- Nicht für die Navigation oder die Sicherheit auf See: Prüfe vor dem
  Rausgehen die offizielle Vorhersage.

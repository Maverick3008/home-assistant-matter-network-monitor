# Matter Network Monitor · 1.0.0

Lokale Überwachung für Home Assistant ab 2026.12 mit geladener Matter-Integration. Die Karte benötigt einen Matter-Server mit Schema 13 oder höher. Ohne Karte bleibt die Überwachung der Erreichbarkeit aktiv. Die Oberfläche zur Einrichtung ist deutsch und englisch, Meldungen und Karte sind deutsch.

## Installation und Update

**Marketplace / HACS** · Das [Repository](https://github.com/Maverick3008/home-assistant-matter-network-monitor) als benutzerdefinierte Integration hinzufügen, Version **v1.0.0** herunterladen und Home Assistant neu starten. Wer bereits eine Beta nutzt, behält den vorhandenen Integrationseintrag. Anschließend die bestehende Kartenressource auf `/matter-network-monitor/card.js?v=1.0.0` aktualisieren und die Seite neu laden. Das Modul nur einmal einbinden. Eine ältere lokale Kopie kann sonst weiterhin die alte Karte registrieren.

**Seitenleiste** · Unter **Einstellungen → Dashboards** ein Dashboard mit dem Titel **Matter Network Monitor** erstellen oder umbenennen und in der Seitenleiste anzeigen. Bei bestehenden Dashboards kann der URL-Pfad unverändert bleiben. Die [Karte](#dashboard) in eine Ansicht einfügen.

[Änderungen in Version 1.0.0](CHANGELOG.md)

## Manuelle Installation und Einrichtung

1. Für die manuelle Installation über **Code → Download ZIP** den Quellcode herunterladen und entpacken. Aus diesem oder dem Projektarchiv den Ordner `custom_components/matter_network_monitor` nach `/config/custom_components/matter_network_monitor` kopieren. Die Datei `manifest.json` muss direkt darin liegen. Andere Integrationsordner unverändert lassen.
2. Home Assistant zu einem passenden Zeitpunkt neu starten. Unter **Einstellungen → Geräte & Dienste → Integration hinzufügen** nach **Matter Network Monitor** suchen und bestätigen.
3. Unter **Konfigurieren** die Zeitgrenzen festlegen. Benachrichtigungen in Home Assistant sind aktiv. Für Push ein oder mehrere Companion-Geräte anklicken. Zum Abschalten die Auswahl leeren. Der bisherige Empfänger bleibt beim Update ausgewählt. Alle Ziele werden unabhängig voneinander benachrichtigt. Bei leerer Liste zuerst die App mit Home Assistant verbinden und prüfen, ob eine Aktion `notify.mobile_app_…` angeboten wird.
4. Zum Entfernen den Eintrag unter Geräte & Dienste löschen, Karte und Ressource entfernen, dann den kopierten Unterordner löschen und neu starten. Der Eintrag löscht seinen eigenen Verlauf. Die Aufbewahrung im Recorder hängt von dessen Einstellungen ab.

## Warnungen pro Gerät

Eine bestätigte schwache Verbindung löst pro Gerät eine eigene Push-Nachricht aus. Auf dem iPhone die Nachricht gedrückt halten, auf Android die Benachrichtigung aufklappen. Die Auswahl gilt dauerhaft für alle Empfänger und für Meldungen in Home Assistant.

- **Signalwarnungen dauerhaft aus** lässt Ausfälle und Wiederverbindungen aktiv.
- **Dieses Gerät dauerhaft stummschalten** unterdrückt zusätzlich Ausfälle, wiederholte Ausfälle und Wiederverbindungen dieses Geräts.
- Die erste Auswahl für die jeweilige Warnung gilt. Alte Schaltflächen können eine spätere Änderung nicht überschreiben. Bereits versandte Nachrichten bleiben unverändert.
- In der Home-Assistant-Glocke führt ein Link zur Integration. Unter **Konfigurieren** lassen sich die beiden Ausschlusslisten bearbeiten. Bei Überschneidungen hat der vollständige Ausschluss Vorrang.
- Als Administrator in der Kartenübersicht ein Gerät aufklappen oder in der Raumkarte antippen. Unter **Stumm** findest du ausgeschlossene Geräte und kannst ihre Warnungen wieder aktivieren.

Der Monitor speichert die Auswahl im Integrationseintrag. Neustarts und Namensänderungen behalten sie bei. Die Netzwerkanalyse, Optimierungstipps, andere Automationen und Warnungen zum Gesamtnetz laufen weiter. Beim Update Home Assistant neu starten und das Kartenmodul aktualisieren.

## Netzgraph im Entwicklungsstand

Die Dashboard-Karte auf `main` enthält zusätzlich den Reiter **Netzgraph**. Mit `view: graph` startet sie in dieser Ansicht. Die veröffentlichte Version 1.0.0 enthält noch die bisherige Karte.

Räume bilden farbige Blasen. Ein Kräfteverfahren zieht verbundene Räume zusammen und hält die Geräte in ihrer jeweiligen Blase. Die Positionen sind schematisch. Abstand und Linienlänge sind keine Messwerte. Geräte ohne Raum bleiben separat sichtbar.

- Auf einen Raum tippen oder einen Raum auswählen, um ihn zu vergrößern. Mit zwei Fingern zoomen, mit einem Finger verschieben. **Einpassen** zeigt wieder das ganze Netz.
- Blaue Quadrate stehen für Router. Ein rotes Kreuz bedeutet offline. Farben der Funklinks zeigen die gemeldete Qualität von Grün bis Rot, Grau steht für unbekannt.
- Durchgezogene Linien zeigen gemeldete, gestrichelte vermutete Zuordnungen. Gepunktete Nachbarschaften erscheinen bei Auswahl eines Geräts oder über **Alle Funklinks**. Linien setzen zwei erreichbare Geräte mit zuordenbaren IDs voraus. Externe Nachbarn stehen im Detailbereich. Die Darstellung zeigt keine vollständigen Paketwege.

## Raumkarte

In der Karte **Raumkarte** öffnen oder mit `view: map` direkt dort starten. Etagen und Räume folgen dem Home-Assistant-Geräteregister. **Anordnen** aktiviert den Ziehgriff, die Pfeile und die volle Zeilenbreite. Änderungen bleiben pro Browser und Benutzer lokal gespeichert. Die Karte ist schematisch. Plus und Minus ändern die Darstellungsgröße.

- Raum antippen zum Eingrenzen. Gerät oder Router antippen für die Verbindungen und den Sensorverlauf. Gestrichelte Linien führen in einen anderen Raum. Blau markiert Router.
- **Andere Router** zeigt gemischte Räume. Violett markiert Abweichungen erst bei mindestens drei zugeordneten Endgeräten und einer absoluten Mehrheit. Ein Gleichstand bleibt neutral. Bekannte Thread-Netze werden getrennt verglichen. Ohne Netzkennung ist der Vergleich vorläufig. Daraus entstehen keine zusätzlichen Push-Nachrichten.
- **Gemeldet** erfordert einen passenden direkten Link und einen eindeutigen Kind-Eintrag anhand der erweiterten Adresse in der Router-Nachbartabelle. **Vermutet** bezeichnet einen einzelnen plausiblen Nachbarn. Widersprüche, fehlende Daten und externe Router können Zuordnungen verhindern. Die Karte zeigt Momentaufnahmen, keine Paketwege.
- **Wechsel** zeigt Änderungen des erkannten Nachbarn in den letzten 24 Stunden. Auch eine geänderte Sichtbarkeit kann den Zähler beeinflussen. Bei Bridges gilt der niedrigste bekannte Batteriestand. Einzelwerte stehen in den Details.
- Beim Update Integration neu starten bzw. Home Assistant neu starten und das Kartenmodul aktualisieren. Mit Beta 3 sind nur vorläufige Vergleiche über eindeutige Namen möglich.

## Batterie und Push

Die Karte zeigt gemeldete Batteriestände in Prozent. Der Filter **Batterie** sortiert niedrige Werte nach oben. Bis einschließlich 20 % erscheint eine farbige Markierung. Das ist eine Anzeige ohne zusätzliche Push-Warnung. Fehlende Messungen erscheinen als unbekannt. Batterien hinter einer Bridge stehen in deren Details, sofern Home Assistant die jeweiligen Matter-Batteriesensoren bereitstellt. Bei einem Kartenupdate den Versionsparameter der Modul-URL aktualisieren.

## Gerätenamen

Der Verbindungsstatus trägt den Gerätenamen mit dem Zusatz „Matter-Verbindung“. Bei gleichen Namen unterscheidet der Raum die Geräte, bei Bedarf die Knotennummer. Die bisherigen Entitäts-IDs bleiben erhalten. Eigene Anzeigenamen in Home Assistant haben Vorrang.

## Dashboard

Die Bilder zeigen die Übersicht auf Tablet und Smartphone mit Beispieldaten aus der Beta. Ab 1.0.0 trägt die Karte den Titel **Matter Network Monitor**.

<img src="docs/Matter-Netz-Tablet.png" alt="Übersicht und Signalstärken auf dem Tablet" width="65%"> <img src="docs/Matter-Netz-Handy.png" alt="Gerätedetails auf dem Smartphone" width="31%">


Den erweiterten Modus im Profil aktivieren. Unter **Einstellungen → Dashboards → ⋮ → Ressourcen** die URL `/matter-network-monitor/card.js?v=1.0.0` als JavaScript-Modul hinzufügen. Browser neu laden und im Dashboard eine manuelle Karte einfügen.

```yaml
type: custom:matter-network-monitor
entity: sensor.matter_network_health
```

Die Karte nutzt die Standard-IDs. Bei umbenannten Link-Sensoren kann die Zuordnung ergänzt werden.

```yaml
type: custom:matter-network-monitor
entity: sensor.matter_network_health
nodes:
  "9": sensor.mein_kontakt_link
```

Die Filter zeigen alle Geräte, Auffälligkeiten, Ausfälle, Thread-Geräte oder Router. Nach Raum filtern oder nach Gerätename, Nachbar oder Knotennummer suchen. Die Nummer erscheint in den Details. Über **Sensor öffnen** gelangst du zum Verlauf. Eine Zeile antippen, um benachbarte Router, Linkfarben und die gemeldeten Fehlerquoten zu sehen. Für die vollständige Netzübersicht steht weiterhin die native Matter-Karte zur Verfügung.

## Was die Werte bedeuten

- Alle 30 Sekunden wird der lokale Client-Cache ausgewertet. Das Modul abonniert Änderungen der Netzwerkkarte und liest sie außerdem etwa alle fünf Minuten mit `refresh=False`. Es fordert keine aktive Funkmessung an. Ausfälle kürzer als das Intervall können unbemerkt bleiben.
- Gezählt werden Matter-Knoten einschließlich WLAN. Untergeräte einer Bridge sind keine eigenen Matter-Knoten. Die Verfügbarkeit entspricht der Sicht des Servers. Bei getrenntem Server werden die Sensoren unverfügbar. Dadurch entstehen keine Einzelalarme für sämtliche Geräte.
- Die Startpause beträgt zehn Minuten. Offline zählt sofort im Dashboard, nach fünf Minuten wird ein Ausfall bestätigt. Beide Fristen laufen parallel. Ab vier bestätigten Ausfällen in 24 Stunden gibt es eine Instabilitätswarnung. Die letzte Gruppe von Meldungen ersetzt die vorherige Benachrichtigung. Push ist optional. Ein im Graph fehlender Border Router ist ein Hinweis auf fehlende Sichtbarkeit, auch mDNS kann die Ursache sein.
- Direkte Thread-Links werden nach der schwächeren bekannten Richtung eingestuft. Bei mehreren Kandidaten zählt der beste Link. Indirekte Routen zählen nicht als direkte Nachbarn. Unbekannte Werte lösen keine Funkwarnung aus. Ein schwacher oder toter Link ist zunächst nur auffällig. Zur Bestätigung braucht es 30 Minuten und einen geänderten Kartenzeitstempel. Ein neuer Zeitstempel garantiert keine neue Funkmessung. RSSI in dBm ist der niedrigere verfügbare Wert des ausgewählten Links. Fehlerquoten geben das Maximum je Feld über die Nachbartabelle an.
- Ein einziger sichtbarer Nachbar ist ein möglicher Parent. Wechsel und die Schwelle von zwölf zugeordneten Endgeräten sind Hinweise. Die Karte beweist weder Überlastung noch die Position im Gebäude. Räume und Etagen stammen aus der HA-Gerätezuordnung. Empfehlungen zuerst durch Umstellen eines geeigneten Thread-Routers und Vergleich des Verlaufs prüfen.
- Der Index ist eine Heuristik. Je Offline-Knoten wird ein Punkt und je bestätigt schwachem Online-Knoten ein halber Punkt von der Knotenzahl abgezogen. Der verbleibende Anteil wird in Prozent dargestellt. Unbekannte Funkwerte erhalten keinen Abzug. 100 % garantieren keine vollständige Abdeckung. Der Verlauf zeigt das Minimum je Stunde über maximal 30 Tage. Lücken sind grau. Der Verlauf beginnt nach der Startpause.
- Lokaler Speicher über HA Store mit stündlichem Verlauf, Ausfällen und Nachbarwechseln. Keine eigene Cloud, keine Netzwerkschlüssel. Die optionale Mobile-App-Zustellung folgt der Konfiguration der Companion-App. Namen und Räume erscheinen in Sensorattributen und Meldungen. Bei Bedarf Recorder und Zugriffsrechte berücksichtigen.

## Entitäten und Funktionstest

| Standard-ID | Funktion |
|---|---|
| sensor.matter_network_health | Index, Empfehlungen, Verlauf und Kartenstatus |
| sensor.matter_devices_total | Anzahl Knoten |
| sensor.matter_devices_offline | Momentan nicht erreichbar |
| sensor.thread_devices_weak | Bestätigt schwach |
| sensor.thread_routers | Sichtbare Router und Leader ohne zusätzliche Border-Router-Knoten |
| sensor.thread_border_routers | Als Border Router erkannte Knoten |
| sensor.thread_optimization_suggestions | Anzahl Hinweise |
| binary_sensor.matter_network_problem | Bestätigter Ausfall oder Hinweis |
| sensor.matter_link_N | Status und Diagnoseattribute für Knotennummer N |

Nach dem Start die Knotenzahl mit Matter vergleichen. In den Attributen des Index sollte `map_available` aktiv sein. Die native Karte und die angezeigten Nachbarn stichprobenartig abgleichen. Eine spätere natürliche Unterbrechung für die erste Live-Prüfung nutzen. Keine kritischen Sensoren oder Router zum Test abschalten.

## Entwicklung

Python 3.14 in einer virtuellen Umgebung verwenden. Die Testabhängigkeiten gehören ausschließlich in die Entwicklungsumgebung. Die Integration verwendet den in HA geladenen Matter-Client. Die internen HA-Schnittstellen können sich mit Releases ändern.

```sh
python -m pip install -r requirements-test.txt
python -m playwright install chromium --only-shell
python -m unittest discover -s tests -v
python tests/smoke.py
python tests/card.py
python package.py
```

Alternativ verweist CHROME_PATH auf eine vorhandene Chromium-Datei. Der HA-Test verwendet ein temporäres Verzeichnis, simulierte Netzwerkkarten und einen simulierten Matter-Client. Er prüft die Einrichtung, Änderung der Optionen, Sensoren, Benachrichtigungen, simulierten Push, Verbindungsverlust und Entladen. Die Browserprüfung läuft mit Beispieldaten.

Der Workflow unter `.github/workflows/test.yml` prüft Pushes und Pull Requests und erzeugt das Installationsarchiv als Artefakt.

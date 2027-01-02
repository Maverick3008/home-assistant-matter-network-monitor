# Änderungen

## 1.1.0 · 2. Januar 2027

- Die Dashboard-Karte zeigt den Netzgraphen. Mit `view: graph` öffnet sie direkt diese Ansicht.
- Die Aktion `matter_network_monitor.set_notifications` beschreibt die Geräte-ID und die drei Benachrichtigungsmodi im Aktionseditor.
- Das Installationsarchiv enthält die Dienstbeschreibung.

## 1.0.0 · 27. Dezember 2026

Erste stabile Veröffentlichung. Enthält alle Änderungen bis einschließlich 0.1.0b5.

- **Raumkarte aus Beta 4** · Räume und Etagen aus Home Assistant, verschiebbare Räume, Zoom, Routervergleich und Wechsel innerhalb von 24 Stunden. Die Karte kennzeichnet gemeldete und vermutete Zuordnungen getrennt.
- **Gerätewarnungen aus Beta 5** · Über eine Push-Aktion nur Signalwarnungen oder alle Gerätewarnungen dauerhaft ausschalten. Die Einstellung gilt für alle Empfänger. Administratoren können Warnungen auf der Karte oder in den Optionen wieder aktivieren.
- **Übersicht** · Der Kartenkopf und die Kartenauswahl heißen jetzt „Matter Network Monitor“. Die Kennung der Karte, die Entitäten und bestehende Dashboard-Pfade bleiben gleich.
- **Aus Beta 1 bis 3** · Erreichbarkeit, Verlauf, Gerätedetails, Optimierungstipps, Batteriestände und Push an mehrere Companion-Geräte.

### Update von einer Beta

Die Integration aktualisieren und Home Assistant neu starten. Danach die vorhandene Kartenressource auf `/matter-network-monitor/card.js?v=1.0.0` umstellen und die Seite neu laden. Das Modul nur einmal laden. Ein Dashboard mit eigenem Namen behält seinen Titel.

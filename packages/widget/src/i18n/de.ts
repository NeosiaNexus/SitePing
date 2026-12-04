import type { Translations } from "./types.js";

export const de: Translations = {
  // Panel
  "panel.title": "Feedbacks",
  "panel.ariaLabel": "Siteping-Feedback-Panel",
  "panel.feedbackList": "Feedbackliste",
  "panel.loading": "Feedbacks werden geladen",
  "panel.close": "Panel schließen",
  "panel.deleteAll": "Alle löschen",
  "panel.deleteAllConfirmTitle": "Alle löschen",
  "panel.deleteAllConfirmMessage":
    "Alle Feedbacks für dieses Projekt löschen? Diese Aktion kann nicht rückgängig gemacht werden.",
  "panel.search": "Suchen...",
  "panel.searchAria": "Feedbacks suchen",
  "panel.filterAll": "Alle",
  "panel.loadError": "Laden fehlgeschlagen",
  "panel.retry": "Erneut versuchen",
  "panel.empty": "Noch kein Feedback",
  "panel.showMore": "Mehr anzeigen",
  "panel.notOnPage": "Auf dieser Seite nicht sichtbar",
  "panel.showLess": "Weniger anzeigen",
  "panel.resolve": "Erledigen",
  "panel.reopen": "Wieder öffnen",
  "panel.delete": "Löschen",
  "panel.cancel": "Abbrechen",
  "panel.confirmDelete": "Löschen",
  "panel.loadMore": "Mehr laden ({remaining} verbleibend)",

  // Status filter labels
  "panel.statusAll": "Alle",
  "panel.statusOpen": "Offen",
  "panel.statusResolved": "Erledigt",
  "panel.statusInProgress": "In Arbeit",
  "panel.statusWontFix": "Wird nicht behoben",
  "panel.statusClosed": "Geschlossen",

  // Feedback type labels
  "type.label": "Typ",
  "type.question": "Frage",
  "type.change": "Änderung",
  "type.bug": "Fehler",
  "type.other": "Sonstiges",

  // Status segmented control label
  "status.label": "Status",

  // Page scope segmented control
  "scope.label": "Bereich",
  "scope.thisPage": "Diese Seite",
  "scope.thisType": "Dieser Typ",
  "scope.all": "Alle Seiten",

  // "Mine" toggle
  "panel.filterMine": "Meine",
  "panel.filterMineHint": "Nur das Feedback, das von diesem Browser gesendet wurde",

  // FAB menu
  "fab.aria": "Siteping — Feedback-Menü",
  "fab.messages": "Seitenleiste anzeigen",
  "fab.annotate": "Neue Anmerkung erstellen",
  "fab.annotations": "Markierungen ein- oder ausblenden",

  // Annotator
  "annotator.instruction":
    "Zeichne ein Rechteck um den Bereich, den du kommentieren möchtest — oder drücke die Eingabetaste, um das zuletzt fokussierte Element zu kommentieren",
  "annotator.instantInstruction": "Kommentar zur angeklickten Stelle",
  "annotator.touchInstruction": "Tippe auf ein Element oder ziehe, um einen Bereich auszuwählen",
  "annotator.cancel": "Abbrechen",

  // Popup
  "popup.ariaLabel": "Feedbackformular",
  "popup.placeholder": "Beschreibe dein Feedback...",
  "popup.textareaAria": "Feedbacknachricht",
  "popup.submitHintMac": "⌘+Enter zum Senden",
  "popup.submitHintOther": "Strg+Enter zum Senden",
  "popup.cancel": "Abbrechen",
  "popup.submit": "Senden",

  // Identity modal
  "identity.title": "Identifiziere dich",
  "identity.nameLabel": "Name",
  "identity.namePlaceholder": "Dein Name",
  "identity.emailLabel": "E-Mail",
  "identity.emailPlaceholder": "deine@email.de",
  "identity.cancel": "Abbrechen",
  "identity.submit": "Fortfahren",

  // Markers
  "marker.approximate": "Ungefähre Position (Konfidenz: {confidence}%)",
  "marker.aria": "Feedback #{number}: {type}, {status} — {message}",
  "marker.count": "Angezeigte Feedback-Markierungen: {count}",

  // FAB badge
  "fab.badge": "Unerledigte Feedbacks: {count}",

  // Accessibility — screen reader announcements
  "feedback.sent.confirmation": "Feedback erfolgreich gesendet",
  "feedback.error.message": "Feedback konnte nicht gesendet werden",
  "feedback.queued": "Auf diesem Gerät gespeichert. Wird beim nächsten Besuch gesendet.",
  "feedback.deleted.confirmation": "Feedback gelöscht",

  // Badge
  "badge.count": "Unerledigte Feedbacks: {count}",

  // Bulk actions toolbar
  "bulk.aria": "Sammelaktionen",
  "bulk.selectAll": "Alle auswählen",
  "bulk.selectFeedback": "Auswählen: {label}",
  "bulk.selected": "{count} ausgewählt",
  "bulk.resolve": "Erledigen",
  "bulk.delete": "Löschen",
  "bulk.deselect": "Abwählen",

  // Sort and group controls
  "sort.newest": "Neueste zuerst",
  "sort.oldest": "Älteste zuerst",
  "sort.byType": "Nach Typ",
  "sort.openFirst": "Offene zuerst",
  "sort.label": "Sortieren",
  "group.byPage": "Nach Seite",
  "group.feedbacks": "Feedbacks: {count}",

  // Stats bar
  "stats.aria": "Feedbackstatistik",
  "stats.open": "Offen",
  "stats.closed": "Geschlossen",
  "stats.bugs": "Fehler",
  "stats.progress": "{percent}% geschlossen",

  // Detail view
  "detail.back": "Zurück",
  "detail.aria": "Feedbackdetails",
  "detail.title": "Feedback #{number}",
  "detail.status": "Status",
  "detail.message": "Nachricht",
  "detail.screenshot": "Screenshot",
  "detail.screenshotAlt": "Screenshot des markierten Bereichs",
  "detail.metadata": "Details",
  "detail.annotation": "Anmerkung",
  "detail.page": "Seite",
  "detail.author": "Autor",
  "detail.date": "Erstellt",
  "detail.viewport": "Viewport",
  "detail.browser": "Browser",
  "detail.resolvedAt": "Erledigt am",
  "detail.closedAt": "Geschlossen am",
  "detail.goToAnnotation": "Zur Anmerkung",
  "detail.element": "Element",
  "detail.selector": "Selektor",
  "detail.position": "Position",
  "detail.resolve": "Erledigen",
  "detail.reopen": "Wieder öffnen",
  "detail.delete": "Löschen",
  "detail.diagnostics": "Diagnose",
  "detail.diagnostics.console": "Konsole",
  "detail.diagnostics.network": "Fehlgeschlagenes Netzwerk",
  "detail.diagnostics.expand": "Diagnose anzeigen",
  "detail.diagnostics.collapse": "Diagnose ausblenden",
  "detail.diagnostics.noEntries": "Keine Einträge",

  // Discussion thread (detail view)
  "comments.title": "Antworten",
  "comments.placeholder": "Dem Team antworten...",
  "comments.error": "Nicht gesendet. Versuch es noch einmal.",
  "comments.full": "Dieser Verlauf ist voll.",
  "comments.team": "Team",
  "comments.attach": "Bild anhängen",
  "comments.attached": "Angehängte Bilder",
  "comments.imageAlt": "Angehängtes Bild {number} von {count}",
  "comments.removeImage": "Bild {number} entfernen",
  "comments.imageAdded": "Angehängte Bilder: {count} von {max}",
  "comments.imageRemoved": "Bild entfernt",
  "comments.imagePreparing": "Bild wird vorbereitet…",
  "comments.imageLimit": "Eine Antwort enthält höchstens {max} Bilder.",
  "comments.imageError.type": "Nur JPEG-, PNG- oder WebP-Bilder können angehängt werden.",
  "comments.imageError.size": "Dieses Bild ist zu groß zum Anhängen.",
  "comments.imageError.decode": "Dieses Bild konnte nicht gelesen werden.",
  "comments.needsText": "Schreiben Sie ein paar Worte zu Ihren Bildern.",
  "comments.imagesFull": "Dieser Verlauf nimmt keine Bilder mehr an. Senden Sie Ihre Antwort ohne sie.",

  // Keyboard shortcuts overlay
  "shortcuts.title": "Tastenkürzel",
  "shortcuts.navigate": "Feedbacks navigieren",
  "shortcuts.resolve": "Erledigen / Wieder öffnen",
  "shortcuts.delete": "Löschen",
  "shortcuts.search": "Suche fokussieren",
  "shortcuts.select": "Auswahl umschalten",
  "shortcuts.help": "Kürzel anzeigen",
  "shortcuts.close": "Schließen",
  "shortcuts.hint": "Tastenkürzel",

  // Export controls
  "export.label": "Exportieren",
  "export.csv": "CSV exportieren",
  "export.json": "JSON exportieren",
};

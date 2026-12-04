import type { Translations } from "./types.js";

/** Italian translations (it-IT). */
export const it: Translations = {
  // Panel
  "panel.title": "Feedback",
  "panel.ariaLabel": "Pannello feedback di Siteping",
  "panel.feedbackList": "Elenco feedback",
  "panel.loading": "Caricamento feedback",
  "panel.close": "Chiudi pannello",
  "panel.deleteAll": "Elimina tutto",
  "panel.deleteAllConfirmTitle": "Elimina tutto",
  "panel.deleteAllConfirmMessage":
    "Eliminare tutti i feedback per questo progetto? Questa azione non può essere annullata.",
  "panel.search": "Cerca...",
  "panel.searchAria": "Cerca feedback",
  "panel.filterAll": "Tutti",
  "panel.loadError": "Caricamento non riuscito",
  "panel.retry": "Riprova",
  "panel.empty": "Nessun feedback ancora",
  "panel.showMore": "Mostra di più",
  "panel.notOnPage": "Non visibile in questa pagina",
  "panel.showLess": "Mostra meno",
  "panel.resolve": "Risolvi",
  "panel.reopen": "Riapri",
  "panel.delete": "Elimina",
  "panel.cancel": "Annulla",
  "panel.confirmDelete": "Elimina",
  "panel.loadMore": "Carica altro ({remaining} rimanenti)",

  // Status filter labels
  "panel.statusAll": "Tutti",
  "panel.statusOpen": "Aperto",
  "panel.statusResolved": "Risolto",
  "panel.statusInProgress": "In corso",
  "panel.statusWontFix": "Non verrà corretto",
  "panel.statusClosed": "Chiuso",

  // Feedback type labels
  "type.label": "Tipo",
  "type.question": "Domanda",
  "type.change": "Modifica",
  "type.bug": "Bug",
  "type.other": "Altro",

  // Status segmented control label
  "status.label": "Stato",

  // Page scope segmented control
  "scope.label": "Ambito",
  "scope.thisPage": "Questa pagina",
  "scope.thisType": "Questo tipo",
  "scope.all": "Tutte le pagine",

  // "Mine" toggle
  "panel.filterMine": "Miei",
  "panel.filterMineHint": "Solo i feedback inviati da questo browser",

  // FAB menu
  "fab.aria": "Siteping — Menu feedback",
  "fab.messages": "Mostra barra laterale",
  "fab.annotate": "Crea nuova annotazione",
  "fab.annotations": "Mostra o nascondi i marcatori",

  // Annotator
  "annotator.instruction":
    "Disegna un rettangolo sull'area da commentare — oppure premi Invio per commentare l'ultimo elemento attivo",
  "annotator.instantInstruction": "Commenta il punto selezionato",
  "annotator.touchInstruction": "Tocca un elemento o trascina per selezionare un'area",
  "annotator.cancel": "Annulla",

  // Popup
  "popup.ariaLabel": "Modulo feedback",
  "popup.placeholder": "Descrivi il tuo feedback...",
  "popup.textareaAria": "Messaggio di feedback",
  "popup.submitHintMac": "⌘+Invio per inviare",
  "popup.submitHintOther": "Ctrl+Invio per inviare",
  "popup.cancel": "Annulla",
  "popup.submit": "Invia",

  // Identity modal
  "identity.title": "Identificati",
  "identity.nameLabel": "Nome",
  "identity.namePlaceholder": "Il tuo nome",
  "identity.emailLabel": "Email",
  "identity.emailPlaceholder": "tua@email.com",
  "identity.cancel": "Annulla",
  "identity.submit": "Continua",

  // Markers
  "marker.approximate": "Posizione approssimativa (confidenza: {confidence}%)",
  "marker.aria": "Feedback #{number}: {type}, {status} — {message}",
  "marker.count": "Marcatori di feedback visualizzati: {count}",

  // FAB badge
  "fab.badge": "Feedback non risolti: {count}",

  // Accessibility — screen reader announcements
  "feedback.sent.confirmation": "Feedback inviato con successo",
  "feedback.error.message": "Invio del feedback non riuscito",
  "feedback.queued": "Salvato su questo dispositivo. Verrà inviato alla prossima visita.",
  "feedback.deleted.confirmation": "Feedback eliminato",

  // Badge
  "badge.count": "Feedback non risolti: {count}",

  // Bulk actions toolbar
  "bulk.aria": "Azioni di gruppo",
  "bulk.selectAll": "Seleziona tutto",
  "bulk.selectFeedback": "Seleziona {label}",
  "bulk.selected": "{count} selezionati",
  "bulk.resolve": "Risolvi",
  "bulk.delete": "Elimina",
  "bulk.deselect": "Deseleziona",

  // Sort and group controls
  "sort.newest": "Più recenti",
  "sort.oldest": "Più vecchi",
  "sort.byType": "Per tipo",
  "sort.openFirst": "Aperti prima",
  "sort.label": "Ordina",
  "group.byPage": "Per pagina",
  "group.feedbacks": "Feedback: {count}",

  // Stats bar
  "stats.aria": "Statistiche dei feedback",
  "stats.open": "Aperti",
  "stats.closed": "Chiusi",
  "stats.bugs": "Bug",
  "stats.progress": "{percent}% chiusi",

  // Detail view
  "detail.back": "Indietro",
  "detail.aria": "Dettaglio del feedback",
  "detail.title": "Feedback #{number}",
  "detail.status": "Stato",
  "detail.message": "Messaggio",
  "detail.screenshot": "Schermata",
  "detail.screenshotAlt": "Schermata dell'area annotata",
  "detail.metadata": "Dettagli",
  "detail.annotation": "Annotazione",
  "detail.page": "Pagina",
  "detail.author": "Autore",
  "detail.date": "Creato",
  "detail.viewport": "Viewport",
  "detail.browser": "Browser",
  "detail.resolvedAt": "Risolto il",
  "detail.closedAt": "Chiuso il",
  "detail.goToAnnotation": "Vai all'annotazione",
  "detail.element": "Elemento",
  "detail.selector": "Selettore",
  "detail.position": "Posizione",
  "detail.resolve": "Risolvi",
  "detail.reopen": "Riapri",
  "detail.delete": "Elimina",
  "detail.diagnostics": "Diagnostica",
  "detail.diagnostics.console": "Console",
  "detail.diagnostics.network": "Rete fallita",
  "detail.diagnostics.expand": "Mostra diagnostica",
  "detail.diagnostics.collapse": "Nascondi diagnostica",
  "detail.diagnostics.noEntries": "Nessuna voce",

  // Discussion thread (detail view)
  "comments.title": "Risposte",
  "comments.placeholder": "Rispondi al team...",
  "comments.error": "Non inviata. Riprova.",
  "comments.full": "Questa discussione è piena.",
  "comments.team": "Team",
  "comments.attach": "Allega immagine",
  "comments.attached": "Immagini allegate",
  "comments.imageAlt": "Immagine allegata {number} di {count}",
  "comments.removeImage": "Rimuovi l’immagine {number}",
  "comments.imageAdded": "Immagini allegate: {count} di {max}",
  "comments.imageRemoved": "Immagine rimossa",
  "comments.imagePreparing": "Preparazione dell’immagine…",
  "comments.imageLimit": "Una risposta contiene al massimo {max} immagini.",
  "comments.imageError.type": "Si possono allegare solo immagini JPEG, PNG o WebP.",
  "comments.imageError.size": "Questa immagine è troppo grande per essere allegata.",
  "comments.imageError.decode": "Impossibile leggere questa immagine.",
  "comments.needsText": "Aggiungi qualche parola alle tue immagini.",
  "comments.imagesFull": "Questo thread non accetta altre immagini. Invia la risposta senza.",

  // Keyboard shortcuts overlay
  "shortcuts.title": "Scorciatoie da tastiera",
  "shortcuts.navigate": "Naviga i feedback",
  "shortcuts.resolve": "Risolvi / Riapri",
  "shortcuts.delete": "Elimina",
  "shortcuts.search": "Cerca",
  "shortcuts.select": "Attiva selezione",
  "shortcuts.help": "Mostra scorciatoie",
  "shortcuts.close": "Chiudi",
  "shortcuts.hint": "Scorciatoie da tastiera",

  // Export controls
  "export.label": "Esporta",
  "export.csv": "Esporta CSV",
  "export.json": "Esporta JSON",
};

import type { Translations } from "./types.js";

export const fr: Translations = {
  // Panel
  "panel.title": "Feedbacks",
  "panel.ariaLabel": "Panneau de feedback Siteping",
  "panel.feedbackList": "Liste des feedbacks",
  "panel.loading": "Chargement des feedbacks",
  "panel.close": "Fermer le panneau",
  "panel.deleteAll": "Tout supprimer",
  "panel.deleteAllConfirmTitle": "Tout supprimer",
  "panel.deleteAllConfirmMessage": "Supprimer tous les feedbacks de ce projet ? Cette action est irr\u00e9versible.",
  "panel.search": "Rechercher...",
  "panel.searchAria": "Rechercher dans les feedbacks",
  "panel.filterAll": "Tous",
  "panel.loadError": "Erreur de chargement",
  "panel.retry": "R\u00e9essayer",
  "panel.empty": "Aucun feedback pour le moment",
  "panel.showMore": "Voir plus",
  "panel.notOnPage": "Pas visible sur cette page",
  "panel.showLess": "Voir moins",
  "panel.resolve": "R\u00e9soudre",
  "panel.reopen": "Rouvrir",
  "panel.delete": "Supprimer",
  "panel.cancel": "Annuler",
  "panel.confirmDelete": "Supprimer",
  "panel.loadMore": "Voir plus ({remaining} restants)",

  // Status filter labels
  "panel.statusAll": "Tous",
  "panel.statusOpen": "Ouvert",
  "panel.statusResolved": "Résolu",
  "panel.statusInProgress": "En cours",
  "panel.statusWontFix": "Sans suite",
  "panel.statusClosed": "Clôturé",

  // Feedback type labels
  "type.label": "Type",
  "type.question": "Question",
  "type.change": "Changement",
  "type.bug": "Bug",
  "type.other": "Autre",

  // Status segmented control label
  "status.label": "Statut",

  // Page scope segmented control
  "scope.label": "Portée",
  "scope.thisPage": "Cette page",
  "scope.thisType": "Ce type",
  "scope.all": "Toutes les pages",

  // "Mine" toggle
  "panel.filterMine": "Mes feedbacks",
  "panel.filterMineHint": "Uniquement les feedbacks envoyés depuis ce navigateur",

  // FAB menu
  "fab.aria": "Siteping \u2014 Menu feedback",
  "fab.messages": "Afficher la barre latérale",
  "fab.annotate": "Créer une nouvelle annotation",
  "fab.annotations": "Afficher ou masquer les marqueurs",

  // Annotator
  "annotator.instruction":
    "Tracez un rectangle sur la zone \u00e0 commenter \u2014 ou appuyez sur Entr\u00e9e pour commenter le dernier \u00e9l\u00e9ment actif",
  "annotator.instantInstruction": "Commenter l'endroit cliqu\u00e9",
  "annotator.touchInstruction": "Touchez un \u00e9l\u00e9ment ou faites glisser pour s\u00e9lectionner une zone",
  "annotator.cancel": "Annuler",

  // Popup
  "popup.ariaLabel": "Formulaire de feedback",
  "popup.placeholder": "D\u00e9crivez votre retour...",
  "popup.textareaAria": "Message de feedback",
  "popup.submitHintMac": "\u2318+Entr\u00e9e pour envoyer",
  "popup.submitHintOther": "Ctrl+Entr\u00e9e pour envoyer",
  "popup.cancel": "Annuler",
  "popup.submit": "Envoyer",

  // Identity modal
  "identity.title": "Identifiez-vous",
  "identity.nameLabel": "Nom",
  "identity.namePlaceholder": "Votre nom",
  "identity.emailLabel": "Email",
  "identity.emailPlaceholder": "votre@email.com",
  "identity.cancel": "Annuler",
  "identity.submit": "Continuer",

  // Markers
  "marker.approximate": "Position approximative (confiance : {confidence}%)",
  "marker.aria": "Feedback n°{number} : {type}, {status} — {message}",
  "marker.count": "Marqueurs de feedback affichés : {count}",

  // FAB badge
  "fab.badge": "Feedbacks non résolus : {count}",

  // Accessibility — screen reader announcements
  "feedback.sent.confirmation": "Feedback envoyé avec succès",
  "feedback.error.message": "Échec de l'envoi du feedback",
  "feedback.queued": "Enregistré sur cet appareil. Il sera envoyé à votre prochaine visite.",
  "feedback.deleted.confirmation": "Feedback supprimé",

  // Badge
  "badge.count": "Feedbacks non résolus : {count}",

  // Bulk actions toolbar
  "bulk.aria": "Actions groupées",
  "bulk.selectAll": "Tout sélectionner",
  "bulk.selectFeedback": "Sélectionner {label}",
  "bulk.selected": "{count} sélectionné(s)",
  "bulk.resolve": "Résoudre",
  "bulk.delete": "Supprimer",
  "bulk.deselect": "Désélectionner",

  // Sort and group controls
  "sort.newest": "Plus récents",
  "sort.oldest": "Plus anciens",
  "sort.byType": "Par type",
  "sort.openFirst": "Ouverts d'abord",
  "sort.label": "Trier",
  "group.byPage": "Par page",
  "group.feedbacks": "Feedbacks : {count}",

  // Stats bar
  "stats.aria": "Statistiques des feedbacks",
  "stats.open": "Ouverts",
  "stats.closed": "Clôturés",
  "stats.bugs": "Bugs",
  "stats.progress": "{percent}% clôturés",

  // Detail view
  "detail.back": "Retour",
  "detail.aria": "Détail du feedback",
  "detail.title": "Feedback n°{number}",
  "detail.status": "Statut",
  "detail.message": "Message",
  "detail.screenshot": "Capture d'écran",
  "detail.screenshotAlt": "Capture d'écran de la zone annotée",
  "detail.metadata": "Détails",
  "detail.annotation": "Annotation",
  "detail.page": "Page",
  "detail.author": "Auteur",
  "detail.date": "Créé le",
  "detail.viewport": "Viewport",
  "detail.browser": "Navigateur",
  "detail.resolvedAt": "Résolu le",
  "detail.closedAt": "Clôturé le",
  "detail.goToAnnotation": "Aller à l'annotation",
  "detail.element": "Élément",
  "detail.selector": "Sélecteur",
  "detail.position": "Position",
  "detail.resolve": "Résoudre",
  "detail.reopen": "Rouvrir",
  "detail.delete": "Supprimer",
  "detail.diagnostics": "Diagnostics",
  "detail.diagnostics.console": "Console",
  "detail.diagnostics.network": "Réseau en échec",
  "detail.diagnostics.expand": "Afficher les diagnostics",
  "detail.diagnostics.collapse": "Masquer les diagnostics",
  "detail.diagnostics.noEntries": "Aucune entrée",

  // Discussion thread (detail view)
  "comments.title": "Réponses",
  "comments.placeholder": "Répondre à l'équipe...",
  "comments.error": "Non envoyé. Réessayez.",
  "comments.full": "Ce fil est complet.",
  "comments.team": "Équipe",
  "comments.attach": "Joindre une image",
  "comments.attached": "Images jointes",
  "comments.imageAlt": "Image jointe {number} sur {count}",
  "comments.removeImage": "Retirer l’image {number}",
  "comments.imageAdded": "Images jointes : {count} sur {max}",
  "comments.imageRemoved": "Image retirée",
  "comments.imagePreparing": "Préparation de l’image…",
  "comments.imageLimit": "Une réponse contient au plus {max} images.",
  "comments.imageError.type": "Seules les images JPEG, PNG ou WebP peuvent être jointes.",
  "comments.imageError.size": "Cette image est trop lourde pour être jointe.",
  "comments.imageError.decode": "Cette image n’a pas pu être lue.",
  "comments.needsText": "Ajoutez quelques mots pour accompagner vos images.",
  "comments.imagesFull": "Ce fil n’accepte plus d’images. Envoyez votre réponse sans elles.",

  // Keyboard shortcuts overlay
  "shortcuts.title": "Raccourcis clavier",
  "shortcuts.navigate": "Naviguer les feedbacks",
  "shortcuts.resolve": "Résoudre / Rouvrir",
  "shortcuts.delete": "Supprimer",
  "shortcuts.search": "Rechercher",
  "shortcuts.select": "Sélectionner",
  "shortcuts.help": "Raccourcis",
  "shortcuts.close": "Fermer",
  "shortcuts.hint": "Raccourcis clavier",

  // Export controls
  "export.label": "Exporter",
  "export.csv": "Exporter CSV",
  "export.json": "Exporter JSON",
};

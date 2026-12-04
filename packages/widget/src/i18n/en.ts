import type { Translations } from "./types.js";

export const en: Translations = {
  // Panel
  "panel.title": "Feedback",
  "panel.ariaLabel": "Siteping feedback panel",
  "panel.feedbackList": "Feedback list",
  "panel.loading": "Loading feedback",
  "panel.close": "Close panel",
  "panel.deleteAll": "Delete all",
  "panel.deleteAllConfirmTitle": "Delete all",
  "panel.deleteAllConfirmMessage": "Delete all feedback for this project? This action cannot be undone.",
  "panel.search": "Search...",
  "panel.searchAria": "Search feedback",
  "panel.filterAll": "All",
  "panel.loadError": "Failed to load",
  "panel.retry": "Retry",
  "panel.empty": "No feedback yet",
  "panel.showMore": "Show more",
  "panel.notOnPage": "Not visible on this page",
  "panel.showLess": "Show less",
  "panel.resolve": "Resolve",
  "panel.reopen": "Reopen",
  "panel.delete": "Delete",
  "panel.cancel": "Cancel",
  "panel.confirmDelete": "Delete",
  "panel.loadMore": "Load more ({remaining} remaining)",

  // Status filter labels
  "panel.statusAll": "All",
  "panel.statusOpen": "Open",
  "panel.statusResolved": "Resolved",
  "panel.statusInProgress": "In progress",
  "panel.statusWontFix": "Won't fix",
  "panel.statusClosed": "Closed",

  // Feedback type labels
  "type.label": "Type",
  "type.question": "Question",
  "type.change": "Change",
  "type.bug": "Bug",
  "type.other": "Other",

  // Status segmented control label
  "status.label": "Status",

  // Page scope segmented control
  "scope.label": "Scope",
  "scope.thisPage": "This page",
  "scope.thisType": "This type",
  "scope.all": "All pages",

  // "Mine" toggle
  "panel.filterMine": "Mine",
  "panel.filterMineHint": "Only the feedback sent from this browser",

  // FAB menu
  "fab.aria": "Siteping \u2014 Feedback menu",
  "fab.messages": "Show sidebar",
  "fab.annotate": "Create new annotation",
  "fab.annotations": "Show or hide markers",

  // Annotator
  "annotator.instruction":
    "Draw a rectangle on the area to comment — or press Enter to comment on the last focused element",
  "annotator.instantInstruction": "Comment on the clicked spot",
  "annotator.touchInstruction": "Tap an element or drag to select an area",
  "annotator.cancel": "Cancel",

  // Popup
  "popup.ariaLabel": "Feedback form",
  "popup.placeholder": "Describe your feedback...",
  "popup.textareaAria": "Feedback message",
  "popup.submitHintMac": "\u2318+Enter to send",
  "popup.submitHintOther": "Ctrl+Enter to send",
  "popup.cancel": "Cancel",
  "popup.submit": "Send",

  // Identity modal
  "identity.title": "Identify yourself",
  "identity.nameLabel": "Name",
  "identity.namePlaceholder": "Your name",
  "identity.emailLabel": "Email",
  "identity.emailPlaceholder": "your@email.com",
  "identity.cancel": "Cancel",
  "identity.submit": "Continue",

  // Markers
  "marker.approximate": "Approximate position (confidence: {confidence}%)",
  "marker.aria": "Feedback #{number}: {type}, {status} — {message}",
  "marker.count": "Feedback markers shown: {count}",

  // FAB badge
  "fab.badge": "Unresolved feedback: {count}",

  // Accessibility — screen reader announcements
  "feedback.sent.confirmation": "Feedback sent successfully",
  "feedback.error.message": "Failed to send feedback",
  "feedback.queued": "Saved on this device. It will be sent on your next visit.",
  "feedback.deleted.confirmation": "Feedback deleted",

  // Badge
  "badge.count": "Unresolved feedback: {count}",

  // Bulk actions toolbar
  "bulk.aria": "Bulk actions",
  "bulk.selectAll": "Select all",
  "bulk.selectFeedback": "Select {label}",
  "bulk.selected": "{count} selected",
  "bulk.resolve": "Resolve",
  "bulk.delete": "Delete",
  "bulk.deselect": "Deselect",

  // Sort and group controls
  "sort.newest": "Newest first",
  "sort.oldest": "Oldest first",
  "sort.byType": "By type",
  "sort.openFirst": "Open first",
  "sort.label": "Sort",
  "group.byPage": "By page",
  "group.feedbacks": "Feedback: {count}",

  // Stats bar
  "stats.aria": "Feedback statistics",
  "stats.open": "Open",
  "stats.closed": "Closed",
  "stats.bugs": "Bugs",
  "stats.progress": "{percent}% closed",

  // Detail view
  "detail.back": "Back",
  "detail.aria": "Feedback detail",
  "detail.title": "Feedback #{number}",
  "detail.status": "Status",
  "detail.message": "Message",
  "detail.screenshot": "Screenshot",
  "detail.screenshotAlt": "Screenshot of the annotated area",
  "detail.metadata": "Details",
  "detail.annotation": "Annotation",
  "detail.page": "Page",
  "detail.author": "Author",
  "detail.date": "Created",
  "detail.viewport": "Viewport",
  "detail.browser": "Browser",
  "detail.resolvedAt": "Resolved at",
  "detail.closedAt": "Closed at",
  "detail.goToAnnotation": "Go to annotation",
  "detail.element": "Element",
  "detail.selector": "Selector",
  "detail.position": "Position",
  "detail.resolve": "Resolve",
  "detail.reopen": "Reopen",
  "detail.delete": "Delete",
  "detail.diagnostics": "Diagnostics",
  "detail.diagnostics.console": "Console",
  "detail.diagnostics.network": "Failed network",
  "detail.diagnostics.expand": "Show diagnostics",
  "detail.diagnostics.collapse": "Hide diagnostics",
  "detail.diagnostics.noEntries": "No entries",

  // Discussion thread (detail view)
  "comments.title": "Replies",
  "comments.placeholder": "Reply to the team...",
  "comments.error": "Not sent. Try again.",
  "comments.full": "This thread is full.",
  "comments.team": "Team",
  "comments.attach": "Attach image",
  "comments.attached": "Attached images",
  "comments.imageAlt": "Attached image {number} of {count}",
  "comments.removeImage": "Remove image {number}",
  "comments.imageAdded": "Images attached: {count} of {max}",
  "comments.imageRemoved": "Image removed",
  "comments.imagePreparing": "Preparing image…",
  "comments.imageLimit": "A reply holds at most {max} images.",
  "comments.imageError.type": "Only JPEG, PNG or WebP images can be attached.",
  "comments.imageError.size": "This image is too large to attach.",
  "comments.imageError.decode": "This image could not be read.",
  "comments.needsText": "Add a few words to go with your images.",
  "comments.imagesFull": "This thread takes no more images. Send your reply without them.",

  // Keyboard shortcuts overlay
  "shortcuts.title": "Keyboard shortcuts",
  "shortcuts.navigate": "Navigate feedback",
  "shortcuts.resolve": "Resolve / Reopen",
  "shortcuts.delete": "Delete",
  "shortcuts.search": "Focus search",
  "shortcuts.select": "Toggle selection",
  "shortcuts.help": "Show shortcuts",
  "shortcuts.close": "Close",
  "shortcuts.hint": "Keyboard shortcuts",

  // Export controls
  "export.label": "Export",
  "export.csv": "Export CSV",
  "export.json": "Export JSON",
};

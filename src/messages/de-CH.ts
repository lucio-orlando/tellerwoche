/**
 * All interface text. German defines the keys, so a text that is missing in another language fails
 * the type check. Swiss spelling, with "ss" instead of the sharp s, and an informal "du".
 */
export const deCH = {
  appDescription: "Die Woche planen, zusammen einkaufen, wissen, was da ist.",
  language: "Sprache",
  navigation: {
    label: "Hauptnavigation",
    week: "Woche",
  },
  actions: {
    cancel: "Abbrechen",
    close: "Schliessen",
    show: "{field} anzeigen",
    signOut: "Abmelden",
    skipToContent: "Zum Inhalt springen",
    toLogin: "Zur Anmeldung",
  },
  loading: "Wird geladen",
  home: {
    emptyTitle: "Noch nichts geplant",
    emptyText: "Hier siehst du bald, was an welchem Tag auf den Teller kommt.",
  },
  notFound: {
    title: "Seite nicht gefunden",
    text: "Diese Seite gibt es nicht oder nicht mehr.",
    home: "Zur Startseite",
  },
  error: {
    title: "Etwas ist schiefgelaufen",
    text: "Versuch es nochmals. Wenn das nicht hilft, schau später wieder vorbei.",
    retry: "Nochmals versuchen",
  },
  fields: {
    email: "E-Mail",
    password: "Passwort",
    newPassword: "Neues Passwort",
    name: "Name",
    householdName: "Name des Haushalts",
    setupToken: "Einrichtungscode",
    code: "Code",
    passwordHint: "Mindestens 12 Zeichen. Am besten nimmst du mehrere zufällige Wörter.",
    setupTokenHint: "Der Wert von SETUP_TOKEN aus der Konfiguration des Servers.",
    codeHint: "Der sechsstellige Code aus der Authenticator-App oder ein Wiederherstellungscode.",
  },
  login: {
    title: "Anmelden",
    submit: "Anmelden",
    codeTitle: "Noch ein Schritt",
    codeSubmit: "Bestätigen",
    startOver: "Neu beginnen",
  },
  setup: { title: "Haushalt einrichten", submit: "Einrichten" },
  invitation: { title: "Einladung annehmen", submit: "Login erstellen" },
  reset: { title: "Neues Passwort setzen", submit: "Passwort speichern" },
  /** Answers of the server to a form. The keys are the codes it sends. */
  success: { saved: "Gespeichert." },
  errors: {
    unavailable: "Das hat gerade nicht geklappt. Versuch es später nochmals.",
    tooManyAttempts: "Zu viele Versuche. Versuch es in 15 Minuten nochmals.",
    loginFailed: "E-Mail oder Passwort ist falsch.",
    invalidCode: "Der Code ist falsch oder wurde bereits verwendet.",
    challengeEnded: "Die Anmeldung hat zu lange gedauert oder es gab zu viele falsche Codes. Melde dich neu an.",
    setupClosed: "Der Haushalt ist bereits eingerichtet.",
    invalidSetupToken: "Der Einrichtungscode ist falsch.",
    invalidLink: "Dieser Link ist ungültig, abgelaufen oder bereits verwendet.",
    emailTaken: "Mit dieser E-Mail gibt es bereits ein Login.",
    weakPassword: "Dieses Passwort ist zu leicht zu erraten. Wähle ein anderes.",
    invalidEmail: "Gib eine gültige E-Mail-Adresse ein.",
    invalidPassword: "Das Passwort muss 12 bis 128 Zeichen lang sein.",
    invalidInput: "Fülle alle Felder aus.",
  },
};

export type Messages = typeof deCH;
export type SuccessCode = keyof Messages["success"];
export type ErrorCode = keyof Messages["errors"];

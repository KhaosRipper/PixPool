export const GUESTBOOK_OCCASIONS = ['hochzeit', 'geburtstag', 'firmenevent', 'allgemein'] as const;

export type GuestbookOccasion = (typeof GUESTBOOK_OCCASIONS)[number];

export interface GuestbookOccasionSet {
  id: GuestbookOccasion;
  label: string;
  headline: string;
  subtitle: string;
  prompts: readonly string[];
}

export const GUESTBOOK_PROMPTS: Record<GuestbookOccasion, GuestbookOccasionSet> = {
  hochzeit: {
    id: 'hochzeit',
    label: 'Hochzeit',
    headline: 'Euer Hochzeits-Audio- & Videogästebuch',
    subtitle:
      'Hinterlasst dem Brautpaar persönliche Sprachwünsche, lustige Anekdoten oder liebe Videogrüße – direkt hier im Browser ohne App.',
    prompts: [
      'Was wünschst du dem Brautpaar für die nächsten 10 gemeinsamen Jahre?',
      'Welche lustige oder unvergessliche Erinnerung verbindest du mit Braut oder Bräutigam?',
      'Welchen ernstgemeinten (oder augenzwinkernden) Ehe-Tipp gibst du den beiden mit?',
      'Wie und wo hast du die Braut oder den Bräutigam zum ersten Mal kennengelernt?',
      'Beschreibe das Brautpaar in genau drei Worten – und warum sie perfekt zueinander passen.',
      'Was war dein schönster Gänsehaut-Moment bei der heutigen Trauung oder Feier?',
      'Welches Ziel sollte das Brautpaar als Nächstes gemeinsam von der Bucket-List streichen?',
      'Wofür bewunderst du die beiden als Paar ganz besonders?',
      'Sag dem Brautpaar eine Botschaft für ihren 1. Hochzeitstag in einem Jahr!',
      'Welche gemeinsame Reise oder Tradition sollten die beiden unbedingt beibehalten?',
      'Was hat dich heute auf dieser Hochzeit am meisten zum Lachen oder Staunen gebracht?',
      'Welcher Song erinnert dich sofort an das Brautpaar oder an diesen Abend?',
      'Wer von den beiden hat beim Kennenlernen wohl den ersten Schritt gemacht – und warum?',
      'Welche Superkraft bringt jeder von beiden in die Ehe mit ein?',
      'Hinterlasse einen lieben Gruß zu zweit oder zu dritt direkt mit deinen Tischnachbarn!',
      'Was soll das Brautpaar tun, wenn in ein paar Jahren einmal der Haussegen schief hängt?',
      'Welches kleine Alltagsritual wünschst du den beiden für ihr gemeinsames Zuhause?',
      'Erzähle kurz von einem Moment, an dem du gemerkt hast: Die zwei gehören zusammen.',
      'Welches Essen oder Getränk solltest du heute Abend dem Brautpaar noch empfehlen?',
      'Was möchtest du den beiden sagen, wenn sie sich diese Botschaft auf der Hochzeitsreise anhören?',
      'Welches Kompliment wolltest du dem Brautpaar schon lange einmal aussprechen?',
      'Wo siehst du das Brautpaar zur Silberhochzeit in 25 Jahren?',
      'Sprich einen kurzen Toast auf das Brautpaar direkt ins Mikrofon oder die Kamera!',
      'Welche kleine Wette für die gemeinsame Zukunft schließt du heute ab?',
    ],
  },
  geburtstag: {
    id: 'geburtstag',
    label: 'Geburtstag & Party',
    headline: 'Dein Audio- & Videogästebuch zur Feier',
    subtitle:
      'Sprich ein persönliches Ständchen, verrate eine peinlich-schöne Geschichte oder hinterlasse herzliche Glückwünsche als Audio oder Video.',
    prompts: [
      'Was wünschst du dem Geburtstagskind für das neue Lebensjahr?',
      'Was ist die verrückteste oder witzigste Erinnerung, die ihr gemeinsam erlebt habt?',
      'Beschreibe das Geburtstagskind in drei ehrlichen und charmanten Worten!',
      'Wofür bist du dem Gastgeber oder Geburtstagskind besonders dankbar?',
      'Wo seid ihr euch damals zum allerersten Mal begegnet?',
      'Welches Abenteuer müsst ihr im nächsten Jahr unbedingt gemeinsam angehen?',
      'Welcher Insider-Witz bringt euch jedes Mal sofort zum Lachen?',
      'Welches Lied läuft in eurem Freundeskreis sofort, wenn es spät wird?',
      'Welchen guten Vorsatz oder Wunsch schickst du heute offiziell mit auf den Weg?',
      'Singe ein kurzes Geburtstagslied – gerne auch gemeinsam mit deinem Tisch!',
      'Was macht das Geburtstagskind für dich zu einem ganz besonderen Menschen?',
      'Welches Talent des Gastgebers wird viel zu selten gefeiert?',
      'Hinterlasse eine Sprach- oder Videobotschaft für das nächste runde Jubiläum!',
      'Was war bisher der beste Moment des heutigen Abends?',
      'Welche Eigenschaft schätzt du am Geburtstagskind ganz besonders?',
      'Erzähle eine Geschichte in unter 20 Sekunden, die sonst kaum jemand kennt!',
      'Was darf auf keiner gemeinsamen Party mit euch beiden fehlen?',
      'Welches Reiseziel passt als Nächstes perfekt zu euch beiden?',
      'Gib dem Geburtstagskind einen spontanen Life-Hack für das kommende Jahr mit.',
      'Sag einfach ehrlich Danke – für eine konkrete Sache aus den letzten Monaten.',
      'Wer hier im Raum kennt das Geburtstagskind am längsten – und was verrätst du über damals?',
      'Sprich einen spontanen Party-Toast direkt in die Aufnahme!',
      'Welcher Film oder welche Serie beschreibt das Geburtstagskind perfekt?',
      'Was möchtest du dem Gastgeber am nächsten Morgen beim Anhören dieser Nachricht wünschen?',
    ],
  },
  firmenevent: {
    id: 'firmenevent',
    label: 'Firmenevent & Gala',
    headline: 'Team-Audio- & Videogästebuch',
    subtitle:
      'Teile Highlights, Team-Momente, Dankeschöns oder kurze Grüße vom Event – unkompliziert direkt im Browser.',
    prompts: [
      'Was war dein persönliches Highlight unseres Teams oder Projekts in diesem Jahr?',
      'Wem aus dem Team möchtest du heute spontan Danke sagen – und wofür?',
      'Welcher gemeinsame Erfolg oder Meilenstein ist dir besonders in Erinnerung geblieben?',
      'Beschreibe die Team-Stimmung heute Abend in drei Worten!',
      'Welche lustige Büro- oder Remote-Anekdote sorgt bei euch immer wieder für gute Laune?',
      'Was wünschst du dem gesamten Team für das kommende Geschäftsjahr?',
      'Mit welcher Person hier im Raum hast du heute das spannendste Gespräch geführt?',
      'Was darf beim nächsten Firmenevent auf keinen Fall fehlen?',
      'Welches Projekt hat dich in letzter Zeit besonders stolz gemacht?',
      'Hinterlasse einen kurzen Gruß an alle Kolleginnen und Kollegen, die heute nicht dabei sein können!',
      'Welcher Team-Spirit macht unsere Zusammenarbeit für dich besonders?',
      'Welche neue Idee oder Tradition sollten wir im nächsten Quartal einführen?',
      'Was hat dich heute auf dieser Veranstaltung positiv überrascht?',
      'Sprich gemeinsam mit deinen Tischnachbarn einen kurzen Gruß an die Organisation!',
      'Welcher Snack, welches Getränk oder welches Kaffeeritual hält euer Team am Laufen?',
      'Wo siehst du unser Team in einem Jahr beim nächsten großen Event?',
      'Welche Kollegin oder welcher Kollege verdient heute einen Extra-Applaus?',
      'Was war der beste Tipp, den du im Team je bekommen hast?',
      'Gib unserem Event heute ein kurzes Fazit in einem einzigen Satz!',
      'Welches gemeinsame Ziel packen wir als Nächstes an?',
      'Was schätzt du an der Zusammenarbeit über verschiedene Abteilungen hinweg?',
      'Erzähle kurz von einem Problem, das ihr gemeinsam richtig stark gelöst habt.',
      'Sag kurz Hallo aus deiner Abteilung und sende Grüße in die Runde!',
      'Was nimmst du als Motivation von diesem Abend mit in die kommende Woche?',
    ],
  },
  allgemein: {
    id: 'allgemein',
    label: 'Feier / Allgemein',
    headline: 'Audio- & Videogästebuch',
    subtitle:
      'Hinterlasse deine persönliche Sprachnachricht oder Videobotschaft als Erinnerung an diesen besonderen Tag.',
    prompts: [
      'Was möchtest du den Gastgebern von heute ganz persönlich mit auf den Weg geben?',
      'Was war für dich bis jetzt der schönste Moment dieser Feier?',
      'Welche gemeinsame Erinnerung bringt dich sofort zum Schmunzeln?',
      'Beschreibe die Stimmung heute in genau drei Worten!',
      'Wofür möchtest du heute einfach einmal Danke sagen?',
      'Wo und wie habt ihr euch damals kennengelernt?',
      'Hinterlasse eine Nachricht für genau in einem Jahr – wenn sich die Gastgeber alles noch einmal anhören!',
      'Was darf bei eurem nächsten gemeinsamen Treffen auf keinen Fall fehlen?',
      'Schnapp dir ein bis zwei Leute neben dir und nehmt gemeinsam einen Gruß auf!',
      'Welcher Song gehört für dich untrennbar zu diesem Abend?',
      'Was hat dich heute am meisten überrascht oder gerührt?',
      'Teile deinen besten Wunsch für die kommende Zeit direkt ins Mikrofon oder die Kamera!',
      'Erzähle eine kurze Geschichte in 15 Sekunden, die zu diesem Anlass passt.',
      'Welches kleine Detail der heutigen Feier ist dir besonders positiv aufgefallen?',
      'Welches Kompliment sollen die Gastgeber morgen früh direkt als Erstes hören?',
      'Welches gemeinsame Abenteuer steht bei euch als Nächstes an?',
      'Sag ein ehrliches Prosit oder einen kleinen Toast auf diesen besonderen Anlass!',
      'Welche Person neben dir verdient heute ebenfalls ein kleines Dankeschön?',
      'Was wünschst du dir für das nächste große Wiedersehen?',
      'Welche lustige Macke oder Eigenheit macht die Gastgeber so liebenswert?',
      'Halte fest, wo du gerade sitzt oder stehst und mit wem du diesen Abend verbringst.',
      'Gib einen kurzen Tipp für einen rundum gelungenen Feierabend!',
      'Was ist heute das heimliche Highlight – Essen, Musik, Location oder die Menschen?',
      'Verabschiede dich mit einem letzten herzlichen Gruß in Richtung Gastgeber!',
    ],
  },
};

const TEMPLATE_DEFAULT_OCCASION: Record<string, GuestbookOccasion> = {
  'elegant-wedding': 'hochzeit',
  'botanical-garden': 'hochzeit',
  'rustic-fest': 'hochzeit',
  'bordeaux-gold': 'hochzeit',
  'boho-sunset': 'hochzeit',
  'fun-birthday': 'geburtstag',
  'colorful-party': 'geburtstag',
  'neon-night': 'geburtstag',
  'retro-polaroid': 'geburtstag',
  'corporate-event': 'firmenevent',
  'midnight-gala': 'firmenevent',
  'modern-minimal': 'firmenevent',
};

export function isValidGuestbookOccasion(value: unknown): value is GuestbookOccasion {
  return typeof value === 'string' && (GUESTBOOK_OCCASIONS as readonly string[]).includes(value);
}

export function getDefaultOccasionForTemplate(templateId?: string): GuestbookOccasion {
  return (templateId && TEMPLATE_DEFAULT_OCCASION[templateId]) || 'allgemein';
}

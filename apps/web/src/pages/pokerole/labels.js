// Names of the rulebook's traits as the players read them. The descriptions are ours, not the rulebook's.

const NAMES = { vitalita: "Vitalità", furtivita: "Furtività" };
export const label = (k) => NAMES[k] ?? k.charAt(0).toUpperCase() + k.slice(1);

export const HINTS = {
  forza: "Alzare, spingere, colpire", destrezza: "Agilità e velocità", vitalita: "Resistenza: dà PS e Difesa", speciale: "Il potere del suo tipo", percezione: "Sensi e intuito: dà Volontà",
  grinta: "Farsi rispettare", classe: "Carisma e modi", bellezza: "Farsi notare", grazia: "Dolcezza che disarma", acume: "Capire e ricordare",
  rissa: "Colpire da vicino", lancio: "Poké Ball e altri lanci", armi: "Armi e trappole", evasione: "Schivare", incanalare: "Attacchi a distanza", contrasto: "Rispondere colpo su colpo",
  allerta: "Accorgersi in tempo: dà Iniziativa", atletica: "Correre, saltare, nuotare", natura: "Cavarsela all'aperto", furtivita: "Non farsi vedere",
  empatia: "Capire cosa prova l'altro", etichetta: "Comportarsi a modo", intimidire: "Mettere paura", esibire: "Recitare, ballare, bluffare", fascino: "Conquistare simpatia",
  artigianato: "Costruire e riparare", storia: "Leggende e specie", medicina: "Curare", scienza: "Tecnica e ricerca",
};

export const NATURES = {
  allegra: "Vede il lato buono e contagia gli altri", ardente: "Prima agisce, poi pensa", ardita: "Tiene duro e non si lamenta", audace: "Si mette davanti a chi ha bisogno",
  birbona: "Fa il contrario di quello che le si dice", calma: "Cerca la pace, non perde la testa", cauta: "Pesa ogni rischio prima di muoversi", decisa: "Rispetta solo chi è forte",
  docile: "Le piace essere utile", fiacca: "Si muove solo se ne vale la pena", furba: "Ragiona a modo suo, e sorprende", gentile: "Ama le cose belle e la compagnia",
  ingenua: "Curiosa di tutto, si fida di tutti", lesta: "Vive di slancio e improvvisa", mite: "Ascolta e consola", modesta: "Migliora in silenzio, senza vantarsi",
  placida: "Lascia che le cose scorrano", quieta: "Parla poco e guarda molto", ritrosa: "Timida, sensibile, legata ai suoi", scaltra: "Scherza su tutto, spesso sugli altri",
  schiva: "Preferisce fare da sola", seria: "Finisce sempre quello che comincia", sicura: "Si butta nelle sfide, anche troppo grandi", timida: "Ha paura di sbagliare, vuole piacere",
  vivace: "Dice quello che pensa, sempre",
};

export const AGES = { bambino: "Bambino", adolescente: "Adolescente", adulto: "Adulto", anziano: "Anziano" };
export const POCKETS = { piccola: "Tasca piccola", pozioni: "Pozioni", grande: "Tasca grande" };
export const POCKET_HINTS = { piccola: "Si usa anche in lotta", pozioni: "Si usano anche in lotta, a dosi", grande: "Non si usa in lotta" };

/** First goals to propose, by the rank the trainer has now. The player changes them freely. */
export const GOALS = {
  iniziale: ["Fare amicizia con un Pokémon", "Ottenere la licenza di allenatore"],
  principiante: ["Vincere la prima medaglia", "Vedere un mio Pokémon evolversi", "Conquistare la fiducia del mio Pokémon"],
  standard: ["Vincere quattro medaglie", "Salire sul podio di un torneo", "Incontrare 30 specie diverse"],
  avanzato: ["Vincere otto medaglie", "Incontrare 50 specie diverse"],
  esperto: ["Distinguermi in un grande torneo annuale", "Incontrare 80 specie diverse"],
  asso: ["Battere il mio rivale", "Superare la Via Vittoria"],
  maestro: ["Battere i Superquattro", "Sfidare il Campione"],
  campione: [],
};

import type { MoveEntry } from "./data";
import { keywords, type Keyword, type MoveFx } from "./effects";

// The drawings the rulebook puts beside every move, in the order of its page, each with what it means. Which ones a move
// has comes with the data (tools/ingest/pokerole); one without them shows those its text tells of (effects.ts).

const STAT: Record<string, string> = { forza: "Forza", destrezza: "Destrezza", speciale: "Speciale", difesa: "Difesa", difesa_speciale: "Difesa Speciale", precisione: "Precisione", attributi: "tutti gli attributi", difese: "Difesa e Difesa Speciale", volonta: "Volontà", casuale: "un attributo a caso" };
const AILS: Record<string, [string, string]> = {
  bruciatura1: ["Bruciatura di 1° grado", "scotta: 1 danno a ogni round"], bruciatura2: ["Bruciatura di 2° grado", "scotta di più: 2 danni a ogni round"], bruciatura3: ["Bruciatura di 3° grado", "brucia: 3 danni a ogni round, sempre di più"], bruciatura: ["Bruciatura", "scotta"],
  paralisi: ["Paralisi", "toglie 2 punti di Destrezza"], congelamento: ["Congelamento", "chiude nel ghiaccio: non può agire"], veleno: ["Avvelenamento", "fa perdere PS a ogni round"], intossicazione: ["Intossicazione", "fa perdere sempre più PS"],
  sonno: ["Sonno", "addormenta: non può agire finché non si sveglia"], confusione: ["Confusione", "toglie successi a tutti i tiri, e chi sbaglia si fa male"], tentennamento: ["Tentennamento", "fa perdere un'azione"], infatuazione: ["Infatuazione", "fa esitare a colpire chi ama"], inibizione: ["Inibizione", "impedisce di usare una mossa"],
  qualsiasi: ["Problema di stato", "dà un problema di stato"],
};
const FIXED: Record<string, [string, string]> = {
  singolo: ["Bersaglio Singolo", "Colpisce un avversario solo."], se_stesso: ["Su Sé Stesso", "Agisce su chi la usa."], un_alleato: ["Un Alleato", "Si usa su un compagno."], alleati: ["Tutti gli Alleati", "Vale per chi la usa e per i compagni a tiro."],
  bersagli: ["Tutti gli Avversari", "Raggiunge tutti gli avversari a tiro."], area: ["Mossa ad Area", "Colpisce tutti quelli a tiro, compagni compresi."], casuale: ["Bersaglio Casuale", "Chi viene colpito lo decide il caso."], uno_o_altro: ["Alleato o Avversario", "Si può usare su un compagno o su un avversario."],
  campo: ["Campo di Lotta", "Cambia tutto il campo, per tutti."], campo_alleato: ["Il Tuo Lato", "Vale per il tuo lato del campo."], campo_avversario: ["Lato Avversario", "Vale per il lato del campo di chi hai davanti."],
  meteo_sole: ["Meteo: Sole", "Riguarda il sole cocente."], meteo_pioggia: ["Meteo: Pioggia", "Riguarda la pioggia."], meteo_sabbia: ["Meteo: Sabbia", "Riguarda la tempesta di sabbia."], meteo_neve: ["Meteo: Neve", "Riguarda la neve."], meteo_bufera: ["Meteo: Bufera", "Riguarda la bufera."],
  cura_minore: ["Cura Minore", "Recupera 1 PS."], cura_semplice: ["Cura Semplice", "Recupera fino a 3 PS. Costa 1 punto Volontà."], cura_completa: ["Cura Completa", "Recupera fino a 5 PS. Costa 1 punto Volontà."], cura_mai: ["Niente Cure", "Chi ne è colpito non può recuperare PS."], cura_stato: ["Cura Stato", "Guarisce dai problemi di stato."],
  danno_continuo: ["Danno Continuo", "A fine round il bersaglio perde altri PS, finché dura."], campo_di_forza: ["Campo di Forza", "Protegge tutto il lato del campo di chi la usa."], trappola: ["Trappola all'Entrata", "Resta a terra e colpisce chi entra in campo da quel lato."], scudo: ["Tipo Scudo", "Ripara dal colpo in arrivo."],
  bloccato: ["Blocco", "Chi ne è colpito non può uscire dal campo né fuggire."], letale: ["Danno Letale", "Se si lotta senza pietà può ferire sul serio. Nelle lotte ufficiali è vietato."], critico: ["Critico Elevato", "Per un brutto colpo bastano 2 successi in più del necessario, invece di 3."], inevitabile: ["Mossa Inevitabile", "Non si può schivare, solo contrastare."],
  distanza: ["Mossa a Distanza", "Colpisce senza toccare il bersaglio."], esclusiva: ["Mossa Esclusiva", "Appartiene a pochissimi Pokémon: non si può copiare."], carica: ["Mossa Caricata", "Prima si carica, poi parte: servono due azioni."], ricarica: ["Deve Ricaricare", "Se va a segno, la prima azione del round dopo serve per riprendersi."],
  fuori_tiro: ["Fuori Tiro", "Mentre si carica, quasi nessuna mossa può raggiungere chi la usa."], frenesia: ["Frenesia", "Si ripete più volte. Quando finisce, chi l'ha usata resta confuso."], contraccolpo: ["Contraccolpo", "Una parte del danno torna su chi la usa."], copia: ["Mossa Copia", "Diventa un'altra mossa."],
  sostituzione: ["Sostituzione", "Dopo la mossa chi la usa può lasciare il posto a un compagno."], sostituzione_avversario: ["Sostituzione dell'Avversario", "Costringe il bersaglio a lasciare il campo."], vulnerabile: ["Vulnerabilità", "Resta scoperto: il prossimo colpo fa più male e non si può reagire."],
  azione_doppia: ["Azione Doppia", "Colpisce due volte in un turno solo."], azione_tripla: ["Azione Tripla", "Colpisce fino a tre volte in un turno solo."], azioni_successive: ["Azioni Successive", "Colpisce lo stesso bersaglio fino a cinque volte. Ogni colpo chiede un successo in più."],
  suono: ["Tipo Suono", "Passa oltre sostituti, scudi di campo e ripari."], taglio: ["Tipo Taglio", "Alcune abilità rendono più forti i tagli."], pugno: ["Tipo Pugno", "Alcune abilità rendono più forti i pugni."], morso: ["Tipo Morso", "Alcune abilità rendono più forti i morsi."],
  proiettile: ["Tipo Proiettile", "Alcune abilità fermano i proiettili."], vento: ["Tipo Vento", "Alcune abilità reagiscono alle correnti d'aria."], polvere: ["Tipo Polvere", "Sui Pokémon di tipo Erba non ha effetto."],
  durata_scena: ["Per l'Intera Scena", "Dura fino a fine lotta, o finché chi ne è toccato resta in campo. Fuori dalla lotta, fino a fine scena."], durata_sempre: ["Durata Illimitata", "Dura finché qualcosa non la interrompe."],
  opportunita_piu_2: ["Più Dadi Opportunità", "Aggiunge 2 dadi opportunità agli effetti delle mosse."], cambia_tipo: ["Cambia Tipo", "Cambia il tipo di chi ne è toccato."], cambia_abilita: ["Cambia Abilità", "Scambia o sostituisce un'abilità."], nega_abilita: ["Nega Abilità", "Spegne l'abilità del bersaglio."],
  immune_terra: ["Immunità a Terra", "Le mosse di tipo Terra non hanno effetto."], potenza_0: ["Potenza 0", "Alcune mosse perdono tutta la potenza."], schivata_no: ["Niente Schivata", "Il bersaglio non può schivare."], attributi_fermi: ["Attributi al Sicuro", "Gli attributi non si possono ridurre."], peso_meta: ["Peso Dimezzato", "Chi la usa pesa la metà."],
  confusione_giu: ["Confusione", "Toglie successi ai tiri del bersaglio."], io_precisione_dadi_2: ["Precisione +2 dadi", "Aggiunge 2 dadi ai tiri per colpire."],
};
const s = (n: string, one: string, many: string) => `${n} ${n === "1" ? one : many}`;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const low = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** What a drawing means; null = not one of the book's. */
export function meaning(key: string): Keyword | null {
  const of = (name: string, text: string): Keyword => ({ key, name, text });
  const fixed = FIXED[key];
  if (fixed) return of(...fixed);
  let m: RegExpExecArray | null;
  if ((m = /^(io|lui)_(\w+)_(su|giu)_(\d)$/.exec(key)) && STAT[m[2]!]) {
    const up = m[3] === "su";
    return of(`${cap(STAT[m[2]!]!)} ${up ? "+" : "−"}${m[4]}`, `${m[1] === "io" ? "Icona blu, chi la usa o i suoi compagni" : "Icona rossa, il bersaglio"}: ${up ? "aumenta" : "riduce"} di ${m[4]} ${STAT[m[2]!]}.`);
  }
  if ((m = /^stato_(\w+)_(\d|si|mai)$/.exec(key)) && AILS[m[1]!]) {
    const [name, does] = AILS[m[1]!]!;
    if (m[2] === "si") return of(name, `Se va a segno ${does}.`);
    if (m[2] === "mai") return of(`Niente ${low(name)}`, `Protegge da questo problema, o lo toglie.`);
    return of(`${name}, ${s(m[2]!, "dado", "dadi")}`, `Si ${m[2] === "1" ? "tira 1 dado opportunità" : `tirano ${m[2]} dadi opportunità`}: basta un 6 e ${does}.`);
  }
  if ((m = /^io_danno_(piu|meno)_(\d)_dadi$/.exec(key))) return of(`Danno ${m[1] === "piu" ? "+" : "−"}${s(m[2]!, "dado", "dadi")}`, m[1] === "piu" ? `Fino a ${s(m[2]!, "dado", "dadi")} di danno in più, quando si avvera la condizione scritta.` : `Fino a ${s(m[2]!, "dado", "dadi")} di danno in meno, quando si avvera la condizione scritta.`);
  if ((m = /^lui_danno_(\d)_dadi$/.exec(key))) return of(`Danno ${s(m[1]!, "dado", "dadi")}`, `${m[1] === "1" ? "Un dado" : `${m[1]} dadi`} di danno a parte.`);
  if ((m = /^danno_fisso_(\d)$/.exec(key))) return of(`Danno fisso ${m[1]}`, `Toglie ${m[1]} PS: le difese non contano.`);
  if (key === "io_danno_2") return of("Danno a sé 2", "Chi la usa perde 2 PS.");
  if (key === "io_danno_meno_1") return of("Danno −1", "Riduce di 1 i danni che si ricevono.");
  if ((m = /^opportunita_(\d)$/.exec(key))) return of(`Dadi Opportunità ${m[1]}`, "Si tirano a parte: basta un 6 perché l'effetto in più si attivi.");
  if ((m = /^durata_(\d)$/.exec(key))) return of(`Durata ${m[1]} Round`, "Poi l'effetto finisce da solo. Fuori dalla lotta vuol dire pochi minuti.");
  if ((m = /^precisione_(\d)$/.exec(key))) return of(`Bassa Precisione ${m[1]}`, `Difficile da controllare: toglie ${s(m[1]!, "successo", "successi")} al tiro per colpire.`);
  if ((m = /^reazione_(\d|no)$/.exec(key))) return m[1] === "no" ? of("Niente Reazioni", "Chi ne è colpito non può reagire.") : of(`Reazione ${m[1]}`, "Si può usare anche fuori dal proprio turno, prima che il colpo dell'avversario arrivi. Tra due reazioni vince il numero più alto.");
  if ((m = /^tardiva_(\d|no)$/.exec(key))) return m[1] === "no" ? of("Niente Reazioni Tardive", "Chi ne è colpito non può reagire in ritardo.") : of(`Reazione Tardiva ${m[1]}`, "Si può usare fuori dal proprio turno, ma solo dopo che l'altro ha finito la sua mossa.");
  if ((m = /^(mossa|aggiunge_tipo)_(\w+)$/.exec(key))) return m[1] === "mossa" ? of(`Mosse di tipo ${cap(m[2]!)}`, `Riguarda le mosse di tipo ${cap(m[2]!)}.`) : of(`Aggiunge il tipo ${cap(m[2]!)}`, `Il bersaglio diventa anche di tipo ${cap(m[2]!)}.`);
  return null;
}

/** The drawings of a move, as the page shows them: the book's own, else the ones its text tells of. */
export function iconsOf(m: { category: string; fx: MoveFx; icons?: MoveEntry["icons"] }): Keyword[] {
  const said = keywords(m);
  const own = (m.icons ?? []).flatMap((k) => said.find((x) => x.key === k) ?? meaning(k) ?? []);
  return own.length ? own : said;
}

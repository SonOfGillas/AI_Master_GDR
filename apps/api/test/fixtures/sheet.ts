// An invented investigator in the layout of a d100 pre-generated sheet. No text from real books.

export const TEMPLATE: any = {
  dice_system: "d100_levels",
  name_field: "identita.nome",
  concept_field: "identita.occupazione",
  groups: [
    { key: "identita", label: "Identità", fields: [
      { key: "nome", label: "Nome", type: "text" },
      { key: "occupazione", label: "Occupazione", type: "text" },
      { key: "eta", label: "Età", type: "int", min: 15, max: 90 },
    ] },
    { key: "caratteristiche", label: "Caratteristiche", fields: [
      { key: "str", label: "STR", type: "int", min: 0, max: 100, prompt: "short" },
      { key: "con", label: "CON", type: "int", min: 0, max: 100 },
      { key: "dex", label: "DEX", type: "int", min: 0, max: 100, prompt: "short" },
      { key: "pow", label: "POW", type: "int", min: 0, max: 100 },
    ] },
    { key: "derivati", label: "Valori derivati", fields: [
      { key: "hp_max", label: "PF massimi", type: "int", min: 1 },
      { key: "hp", label: "PF", type: "int", min: 0, max: "hp_max", dynamic: true, init_from: "hp_max", prompt: "short" },
      { key: "san", label: "SAN", type: "int", min: 0, max: 99, dynamic: true, prompt: "short" },
      { key: "luck", label: "Fortuna", type: "int", min: 0, max: 99, dynamic: true },
      { key: "damage_bonus", label: "Bonus al danno", type: "dice" },
      { key: "move", label: "Movimento", type: "int" },
    ] },
    { key: "abilita", label: "Abilità", type: "list", item_fields: [
      { key: "name", label: "Nome", type: "text" },
      { key: "value", label: "Valore", type: "int", min: 0, max: 100 },
      { key: "half", label: "Metà", type: "int", derived: "floor(value/2)", verify: true },
      { key: "fifth", label: "Un quinto", type: "int", derived: "floor(value/5)", verify: true },
    ] },
    { key: "storia", label: "Storia", fields: [
      { key: "descrizione", label: "Descrizione", type: "longtext" },
      { key: "ideologia", label: "Ideologia", type: "longtext" },
      { key: "background", label: "Background", type: "longtext", prompt: "retrieval" },
    ] },
  ],
};

export const SOURCE = `ADA FERRI, Journalist, age 31
STR 45 CON 60 DEX 70 POW 65
SAN 65 HP 11
Damage Bonus: 0 Move: 8 Luck: 55
Skills
Spot Hidden 70% (35/14), Stealth 40% (20/8), Library Use 60% (30/12)
Backstory
• Description: Short dark hair, ink on her fingers.
• Ideology/Beliefs:
She writes for a small evening paper and follows every rumour.`;

/** What a well-behaved extraction returns for SOURCE. */
export const EXTRACTED = {
  identita: { nome: "Ada Ferri", occupazione: "Journalist", eta: 31 },
  caratteristiche: { str: 45, con: 60, dex: 70, pow: 65 },
  derivati: { hp_max: 11, hp: null, san: 65, luck: 55, damage_bonus: "0", move: 8 },
  abilita: [
    { name: "Spot Hidden", value: 70, half: null, fifth: null },
    { name: "Stealth", value: 40, half: null, fifth: null },
    { name: "Library Use", value: 60, half: null, fifth: null },
  ],
  storia: { descrizione: "Short dark hair, ink on her fingers.", ideologia: null, background: "She writes for a small evening paper and follows every rumour." },
};

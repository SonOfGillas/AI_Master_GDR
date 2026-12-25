"""Pokérole readers and checks: python -m unittest test_pokerole (from tools/ingest).

Every creature, move and item here is invented: nothing of the rulebook enters the repository."""

import unittest

from pokerole.__main__ import grouped
from pokerole.campaign import character
from pokerole.build import Builder, kilos, number, pool, slug, split_stage
from pokerole.tables import read_items
from pokerole.dex import is_starter
from pokerole.pages import Page, Shape, Span

REGIONS = [(1, "Nord"), (50, "Sud")]


def raw_move(name="Soffio Caldo", **over):
    return {"page": 3, "name": name, "power": "2", "type": "fuoco", "category": "speciale", "accuracy": "Destrezza + Incanalare",
            "damage": "Speciale + 2", "effect": "Bersaglio Singolo.", "flavour": "Un soffio.", **over}


def raw_species(**over):
    return {"page": 60, "order": 0, "name": "Brumotto", "num": "#1", "hp": "3", "rank": "iniziale", "stage": "Stadio Evolutivo: Base. Tempo di Evoluzione: Medio.",
            "types": ["fuoco"], "attributes": {a: [1, 3] for a in ("forza", "destrezza", "vitalita", "speciale", "percezione")},
            "height": "0,4m", "weight": "6kg", "category": "Creatura Nebbia", "description": "Vive dove la nebbia non si alza mai davvero.",
            "abilities": "Passofelpato", "moves": [{"name": "Soffio Caldo", "type": "fuoco", "rank": "iniziale"}],
            "family": [{"num": "#1", "sprite": 8}], "portrait": 7, **over}


def build(species, moves=None, fixes=None):
    b = Builder(fixes or {})
    ms = b.moves(moves or [raw_move()])
    ab = b.abilities([{"page": 9, "name": "Passofelpato", "description": "Cammina senza rumore.", "effect": "Tira un dado in più per nascondersi."}])
    return b, b.species(species, ms, ab, REGIONS)


class CampaignTest(unittest.TestCase):
    SPECIES = {"brumotto": {"id": "brumotto", "full_name": "Brumotto", "attributes": {"forza": [2, 4], "vitalita": [1, 3]}}}

    def test_printed_values_become_points(self):
        raw = {"trainer": {"name": "Ada Ferri", "valori": True, "attributes": {"Forza": 2, "Vitalità": 1}, "skills": {"Rissa": 2, "Lancio": 0}},
               "team": [{"species": "Brumotto", "valori": True, "attributes": {"forza": 3, "vitalita": 1}, "moves": ["Soffio Caldo"]}]}
        c = character(raw, self.SPECIES)
        self.assertEqual((c["trainer"]["attributes"], c["trainer"]["skills"]), ({"forza": 1}, {"rissa": 2}))
        self.assertEqual((c["team"][0]["species"], c["team"][0]["attributes"], c["box"]), ("brumotto", {"forza": 1}, []))
        self.assertNotIn("valori", c["trainer"])

    def test_a_value_below_the_start_and_an_unknown_species_are_refused(self):
        with self.assertRaises(ValueError):
            character({"trainer": {"name": "Ada"}, "team": [{"species": "Brumotto", "valori": True, "attributes": {"forza": 1}}]}, self.SPECIES)
        with self.assertRaises(ValueError):
            character({"trainer": {"name": "Ada"}, "team": [{"species": "Nessuno"}]}, self.SPECIES)


class HelpersTest(unittest.TestCase):
    def test_texts(self):
        self.assertEqual(slug("Brumòtto (Sud)"), "brumotto-sud")
        self.assertNotEqual(slug("Nido♀"), slug("Nido♂"))
        self.assertEqual((number("0,4m"), kilos("6,5 kg"), kilos("2 ton"), kilos("?")), (0.4, 6.5, 2000, None))

    def test_pool(self):
        self.assertEqual(pool("Forza / Destrezza + Rissa"), {"text": "Forza/Destrezza + Rissa", "traits": ["forza", "destrezza"], "skills": ["rissa"]})
        self.assertEqual(pool("Come la mossa copiata"), {"text": "Come la mossa copiata"})

    def test_stage(self):
        self.assertEqual(split_stage("Stadio Evolutivo: Base. Tempo di Evoluzione: Lento.", {}), {"stage": "base", "evolution_time": "lento", "evolution_how": None})
        self.assertEqual(split_stage("Stadio Evolutivo: Intermedio. Evolve con: Pietra Nebbia.", {})["evolution_how"], "Pietra Nebbia")


class BuilderTest(unittest.TestCase):
    def test_a_clean_entry_has_no_doubts(self):
        b, (s,) = build([raw_species()])
        self.assertEqual(b.doubts, [])
        self.assertEqual((s["id"], s["region"], s["num"], s["moves"], s["abilities"], s["sprite"]), ("brumotto", "Sud", 1, [["soffio-caldo", "iniziale"]], ["passofelpato"], 8))

    def test_what_does_not_add_up_is_a_doubt(self):
        texts = lambda **over: [d["text"] for d in build([raw_species(**over)])[0].doubts]  # noqa: E731
        self.assertEqual(texts(moves=[{"name": "Ignota", "type": "fuoco", "rank": "asso"}]), ["mossa sconosciuta «Ignota»", "nessuna mossa"])
        self.assertIn("nessuna abilità stampata", texts(abilities=""))
        self.assertIn("forza 4/3", texts(attributes={**raw_species()["attributes"], "forza": [4, 3]}))
        self.assertIn("rango non letto per «Soffio Caldo»", texts(moves=[{"name": "Soffio Caldo", "type": "fuoco", "rank": None}]))
        self.assertEqual([d["text"] for d in build([raw_species()], [raw_move(power="5")])[0].doubts], ["potenza 5 ma danno «Speciale + 2»"])

    def test_corrections_by_name_and_by_name_with_type(self):
        moves = [raw_move(), raw_move("Soffio Freddo", type="ghiaccio")]
        listed = [{"name": "Soffio", "type": "ghiaccio", "rank": "asso"}, {"name": "Soffio", "type": "fuoco", "rank": "asso"}]
        fixes = {"move_names": {"Soffio|ghiaccio": "Soffio Freddo", "Soffio": "Soffio Caldo", "Mai usata": "x"}}
        b, (s,) = build([raw_species(moves=listed)], moves, fixes)
        self.assertEqual(s["moves"], [["soffio-freddo", "asso"], ["soffio-caldo", "asso"]])
        self.assertEqual(b.unused(), ["move_names: Mai usata"])

    def test_a_move_the_rulebook_never_describes_can_be_added(self):
        extra = {k: v for k, v in raw_move("Spinta Lieve").items() if k != "page"}
        listed = [{"name": "Spinta Lieve", "type": "fuoco", "rank": "asso"}]
        b, (s,) = build([raw_species(moves=listed)], None, {"added_moves": [extra]})
        self.assertEqual((b.doubts, s["moves"]), ([], [["spinta-lieve", "asso"]]))
        self.assertEqual(Builder({"added_moves": [extra]}).moves([])[0]["page"], 0)

    def test_the_same_doubt_on_many_becomes_one(self):
        same = [{"kind": "pokémon", "who": f"N{i}", "page": i, "text": "x"} for i in range(5)]
        out = grouped([*same, {"kind": "mossa", "who": "M", "page": 1, "text": "y"}])
        self.assertEqual([(d["who"], d["text"]) for d in out], [("5 voci", "x: N0, N1, N2, N3, N4"), ("M", "y")])


class StarterTest(unittest.TestCase):
    def test_the_dark_ball_by_the_portrait_marks_a_species_for_beginners(self):
        ball = [Shape(180, 100, 206, 113, "202020"), Shape(180, 114, 206, 127, "202020")]
        self.assertTrue(is_starter(ball, 313, 80))
        self.assertFalse(is_starter(ball[:1], 313, 80))
        self.assertFalse(is_starter(ball, 313, 300))  # the ball of the entry above
        self.assertFalse(is_starter([Shape(b.x0, b.y0, b.x1, b.y1, "ffffff") for b in ball], 313, 80))


class ItemsTest(unittest.TestCase):
    def test_a_column_that_starts_before_its_title_is_not_description(self):
        span = lambda x0, y0, x1, text, size=9.0, color=0: Span(x0, y0, x1, y0 + size, "Bliss", size, color, text)  # noqa: E731
        page = Page(1, [
            span(60, 100, 110, "Oggetto", 12, 0xFFFFFF), span(180, 100, 220, "Effetto", 12, 0xFFFFFF), span(250, 100, 280, "Costo", 12, 0xFFFFFF),
            span(40, 130, 110, "Fischietto", 15), span(176, 128, 224, "Chiama da"), span(160, 139, 240, "molto lontano"), span(255, 133, 275, "50"),
            span(20, 158, 160, "Un fischietto di legno."),
        ], [], [])
        (item,) = read_items(page)
        self.assertEqual((item["name"], item["description"], item["columns"]["effetto"], item["price"]), ("Fischietto", "Un fischietto di legno.", "Chiama da molto lontano", 50))


if __name__ == "__main__":
    unittest.main()

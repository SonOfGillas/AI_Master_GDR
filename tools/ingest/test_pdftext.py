"""Unit tests for chunking: python -m unittest test_pdftext (from tools/ingest)."""

import unittest

from pdftext import Para, chunk, parse_exclude, toc_path_at


class ChunkTest(unittest.TestCase):
    def paras(self):
        long = " ".join(f"Sentence number {i} about the cellar." for i in range(400))
        return [
            Para("Intro paragraph.", 1, "Intro"),
            Para(long, 2, "Keeper Information"),
            Para("Closing words.", 5, "Keeper Information"),
            Para("| a | b |\n|---|---|\n| 1 | 2 |", 6, "Tables", is_table=True),
        ]

    def test_scenario_chunks_are_disjoint_and_rejoin_to_the_original(self):
        paras = self.paras()
        chunks = chunk(paras, "en", target_tokens=200, overlap_tokens=0)
        joined = " ".join(c.text.replace("\n\n", " ") for c in chunks)
        original = " ".join(p.text.replace("\n\n", " ") for p in paras)
        self.assertEqual(joined.split(), original.split())
        self.assertTrue(all(len(c.text) <= 200 * 4 for c in chunks if "|" not in c.text))
        self.assertEqual([c.ord for c in chunks], list(range(len(chunks))))

    def test_rules_chunks_overlap_only_within_the_same_heading(self):
        chunks = chunk(self.paras(), "en", target_tokens=200, overlap_tokens=30)
        keeper = [c for c in chunks if c.heading_path == "Keeper Information"]
        self.assertGreater(len(keeper), 2)
        self.assertTrue(all(c.text.startswith("…") for c in keeper[1:]))
        self.assertFalse(keeper[0].text.startswith("…"))
        self.assertFalse([c for c in chunks if c.heading_path == "Tables"][0].text.startswith("…"))

    def test_pages_and_tables(self):
        chunks = chunk(self.paras(), "en", target_tokens=200)
        self.assertEqual(chunks[0].page_from, 1)
        self.assertEqual(chunks[-1].text, "| a | b |\n|---|---|\n| 1 | 2 |")


class PagesTest(unittest.TestCase):
    def test_exclude(self):
        self.assertEqual(parse_exclude("1-3,7", 10), {1, 2, 3, 7})
        self.assertEqual(parse_exclude(None, 10), set())

    def test_toc_path(self):
        toc = [[1, "5. Game System", 80], [2, "Skill Rolls", 82], [2, "Bonus Dice", 91], [1, "6. Combat", 100]]
        self.assertEqual(toc_path_at(toc, 85, 2), ["5. Game System", "Skill Rolls"])
        self.assertEqual(toc_path_at(toc, 85, 1), ["5. Game System"])
        self.assertEqual(toc_path_at(toc, 101, 2), ["6. Combat"])


if __name__ == "__main__":
    unittest.main()

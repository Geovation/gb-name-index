import csv
import io
import json
import tempfile
import unittest
from pathlib import Path

import duckdb

from builders.build_os_open_names_index import append_names, build, normalize_name
from builders.build_overture_places_index import great_britain_boundary, read_places
from builders.build_places_index import deduplicate_overture, include_record_category, selected_os_records, selected_overture_records
from shapely.geometry import Point


class BuildPlacesIndexTests(unittest.TestCase):
    def test_great_britain_boundary_excludes_northern_ireland(self):
        boundary = great_britain_boundary()
        for longitude, latitude in [(-0.1276, 51.5072), (-3.18, 51.48), (-4.25, 55.86), (-1.145, 60.155)]:
            self.assertTrue(boundary.covers(Point(longitude, latitude)))
        self.assertFalse(boundary.covers(Point(-5.93, 54.597)))

    def test_combined_overture_selection_filters_by_gb_boundary(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "places.parquet"
            connection = duckdb.connect()
            connection.execute(
                """
                COPY (
                  SELECT id, struct_pack("primary" := name) AS names, 'cafe' AS basic_category,
                         [struct_pack(country := country, locality := name, postcode := 'AB1 1AA', region := 'GB')] AS addresses,
                         struct_pack(xmin := longitude, xmax := longitude, ymin := latitude, ymax := latitude) AS bbox,
                         confidence
                  FROM (VALUES ('london-id', 'London', -0.1276, 51.5072, 'GB', 0.9),
                               ('belfast-id', 'Belfast', -5.93, 54.597, 'GB', 0.9),
                               ('cambridge-id', 'Cambridge', 0.1218, 52.2053, NULL, NULL),
                               ('low-id', 'Low confidence', -0.1276, 51.5072, 'GB', 0.2))
                    AS places(id, name, longitude, latitude, country, confidence)
                ) TO ? (FORMAT PARQUET)
                """,
                [str(path)],
            )
            records = read_places(str(path), "GB", None, 0.8, None, "1GB", great_britain_only=True)

        self.assertEqual([record["ID"] for record in records], ["cambridge-id", "london-id"])
        self.assertEqual(records[1]["NAME1"], "London")

    def test_normalizes_accents_and_sharp_s_for_search(self):
        self.assertEqual(normalize_name("Café Straße"), "cafestrasse")

    def test_indexes_os_alternate_name(self):
        reader = csv.DictReader(io.StringIO("NAME1,NAME2,TYPE\nCaerdydd,Cardiff,populatedPlace\n"))
        records = []
        append_names(reader, {name: name for name in reader.fieldnames}, records, None)
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary)
            build(records, output, "test-release", "test-source")
            alias = json.loads((output / "car.json").read_text(encoding="utf-8"))[0]
            canonical = json.loads((output / "cae.json").read_text(encoding="utf-8"))[0]
        self.assertEqual(alias[0], "Cardiff")
        self.assertEqual(alias[-2:], ["Caerdydd", ["Cardiff"]])
        self.assertEqual(canonical[0], "Caerdydd")

    def test_reads_overture_common_and_unscoped_alternate_names(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "places.parquet"
            connection = duckdb.connect()
            connection.execute(
                """
                COPY (
                  SELECT 'place-id' AS id,
                         struct_pack("primary" := 'Cafe',
                           "common" := map(['cy'], ['Caffi']),
                           "rules" := [struct_pack("value" := 'Coffee House', side := NULL),
                                       struct_pack("value" := 'Scoped Name', side := 'left')]) AS names,
                         'cafe' AS basic_category,
                         [struct_pack(country := 'GB', locality := 'Cardiff', postcode := 'CF1 1AA', region := 'Wales')] AS addresses,
                         struct_pack(xmin := -3.18, xmax := -3.18, ymin := 51.48, ymax := 51.48) AS bbox,
                         0.9 AS confidence
                ) TO ? (FORMAT PARQUET)
                """,
                [str(path)],
            )
            records = read_places(str(path), "GB", None, 0.8, None, "1GB")
        self.assertEqual(records[0]["ALTERNATE_NAMES"], ["Caffi", "Coffee House"])

    def test_preserves_overture_alternate_names_when_deduplicating(self):
        os_records = [{"NAME1": "Example Station", "LOCAL_TYPE": "Railway Station", "LONGITUDE": -0.1, "LATITUDE": 51.5}]
        overture_records = [{"NAME1": "Example Station", "TYPE": "train_station", "LONGITUDE": -0.1, "LATITUDE": 51.5, "ALTERNATE_NAMES": ["Example Rail"]}]
        self.assertEqual(deduplicate_overture(os_records, overture_records), [])
        self.assertEqual(os_records[0]["ALTERNATE_NAMES"], ["Example Rail"])

    def test_preserves_large_exact_name_groups_in_overflow_shards(self):
        records = [
            {"NAME1": "High Street", "LOCALITY": f"Place {index}", "SOURCE": "OS Open Names"}
            for index in range(123)
        ]
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary)
            build(records, output, "test-release", "test-source")
            manifest = json.loads((output / "index.json").read_text(encoding="utf-8"))
            prefix = next(iter(manifest["overflow"]))
            pages = [
                json.loads((output / f"{prefix}{suffix}.json").read_text(encoding="utf-8"))
                for suffix in ("", "~1", "~2")
            ]

        self.assertEqual([len(page) for page in pages], [50, 50, 23])
        self.assertEqual(manifest["overflow"][prefix], 2)
        self.assertEqual(manifest["truncated"][prefix], 123)
        self.assertEqual(len({row[3] for page in pages for row in page}), 123)

    def test_splits_oversized_exact_name_groups_by_bytes(self):
        records = [
            {"NAME1": "Large Place", "ID": character * 40000, "SOURCE": "OS Open Names"}
            for character in ("a", "b")
        ]
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary)
            build(records, output, "test-release", "test-source")
            manifest = json.loads((output / "index.json").read_text(encoding="utf-8"))
            prefix = next(iter(manifest["overflow"]))
            self.assertLessEqual((output / f"{prefix}.json").stat().st_size, 64 * 1024)
            self.assertLessEqual((output / f"{prefix}~1.json").stat().st_size, 64 * 1024)
            self.assertEqual(manifest["truncated"][prefix], 2)

    def test_category_defaults_and_overrides(self):
        self.assertTrue(include_record_category("OS Open Names", "populatedPlace"))
        self.assertFalse(include_record_category("OS Open Names", "not-a-category"))
        self.assertFalse(
            include_record_category(
                "OS Open Names",
                "populatedPlace",
                included_categories={"populatedPlace"},
                excluded_categories={"populatedPlace"},
            )
        )

    def test_source_selection_tags_records_without_dropping_overlapping_categories(self):
        os_records = selected_os_records([{"NAME1": "Bath", "TYPE": "populatedPlace"}])
        overture_records = selected_overture_records(
            [
                {"NAME1": "Independent Cafe", "TYPE": "cafe"},
                {"NAME1": "Park", "TYPE": "park"},
            ]
        )

        self.assertEqual(os_records[0]["SOURCE"], "OS Open Names")
        self.assertEqual([record["NAME1"] for record in overture_records], ["Independent Cafe", "Park"])
        self.assertEqual(overture_records[0]["SOURCE"], "Overture Places")
        self.assertTrue(include_record_category("Overture Places", "park"))
        self.assertTrue(
            include_record_category(
                "Overture Places",
                "park",
                included_categories={"park"},
            )
        )
        self.assertTrue(include_record_category("Overture Places", "artist_studio"))

    def test_deduplicates_only_unambiguous_nearby_matches_of_comparable_types(self):
        os_records = [
            {"NAME1": "Example Station", "LOCAL_TYPE": "Railway Station", "LONGITUDE": -0.1, "LATITUDE": 51.5},
            {"NAME1": "Ambiguous Station", "LOCAL_TYPE": "Railway Station", "LONGITUDE": -0.2, "LATITUDE": 51.5},
        ]
        overture_records = [
            {"NAME1": "Example Station", "TYPE": "train_station", "LONGITUDE": -0.1, "LATITUDE": 51.50001},
            {"NAME1": "Example Station", "TYPE": "cafe", "LONGITUDE": -0.1, "LATITUDE": 51.5},
            {"NAME1": "Example Station", "TYPE": "train_station", "LONGITUDE": -0.1, "LATITUDE": 51.51},
            {"NAME1": "Unique Park", "TYPE": "park", "LONGITUDE": -0.1, "LATITUDE": 51.5},
            {"NAME1": "Ambiguous Station", "TYPE": "train_station", "LONGITUDE": -0.2, "LATITUDE": 51.5},
            {"NAME1": "Ambiguous Station", "TYPE": "train_station", "LONGITUDE": -0.2, "LATITUDE": 51.5},
            {"NAME1": "Example Station", "TYPE": "train_station"},
        ]

        self.assertEqual(deduplicate_overture(os_records, overture_records), overture_records[1:])

    def test_build_writes_routable_manifest_and_source_labels(self):
        records = [
            {
                "NAME1": "Baker Street",
                "TYPE": "transportNetwork",
                "LOCAL_TYPE": "Named Road",
                "LOCALITY": "Exampleton",
                "REGION": "Example Region",
                "SOURCE": "OS Open Names",
            },
            {
                "NAME1": "Baker Park",
                "ID": "overture-id",
                "TYPE": "park",
                "LOCAL_TYPE": "Garden",
                "LOCALITY": "Exampleton",
                "REGION": "Example Region",
                "SOURCE": "Overture Places",
                "bbox": [-0.123456, 51.234567, -0.12, 51.24],
            },
        ]
        with tempfile.TemporaryDirectory() as temporary:
            output = Path(temporary)
            build(records, output, "test-release", "test-source")
            manifest = json.loads((output / "index.json").read_text(encoding="utf-8"))
            shard_rows = json.loads((output / "bak.json").read_text(encoding="utf-8"))

        self.assertEqual(manifest["shards"], 1)
        self.assertEqual(
            manifest["schema"],
            ["name", "category", "subtype", "locality", "postcodeDistrict", "region", "longitude", "latitude", "bbox", "source", "sourceId", "canonicalName", "alternateNames"],
        )
        rows_by_name = {row[0]: row for row in shard_rows}
        self.assertIsNone(rows_by_name["Baker Street"][8])
        self.assertEqual(rows_by_name["Baker Park"][8], [-0.12346, 51.23457, -0.12, 51.24])
        self.assertEqual(manifest["categories"][rows_by_name["Baker Park"][1]], "park")
        self.assertEqual(manifest["subtypes"][rows_by_name["Baker Park"][2]], "Garden")
        self.assertEqual(manifest["localities"][rows_by_name["Baker Park"][3]], "Exampleton")
        self.assertEqual(manifest["regions"][rows_by_name["Baker Park"][5]], "Example Region")
        self.assertEqual(manifest["sources"][rows_by_name["Baker Park"][9]], "Overture Places")
        self.assertEqual(rows_by_name["Baker Park"][10], "overture-id")
        self.assertEqual(manifest["categoryLabelsBySource"]["OS Open Names"]["transportNetwork"], "Roads and transport")
        self.assertEqual(manifest["categoryLabelsBySource"]["Overture Places"]["park"], "Park")


if __name__ == "__main__":
    unittest.main()
"""Security tests for the inference service. No model weights or torch needed.

Run from inference-service/:  python -m unittest discover tests
"""
import hashlib
import io
import json
import os
import struct
import sys
import tempfile
import unittest
import zlib
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.modules.setdefault("dense", SimpleNamespace(dense_people=None))  # the real one imports torch

from fastapi import HTTPException, UploadFile
from PIL import Image
from starlette.datastructures import Headers

import main


def request(host="127.0.0.1", key=None):
    headers = {} if key is None else {"x-inference-key": key}
    return SimpleNamespace(client=SimpleNamespace(host=host), headers=headers)


def detect(raw):
    upload = UploadFile(io.BytesIO(raw), filename="f", headers=Headers({"content-type": "image/png"}))
    fake_model = lambda *a, **k: [SimpleNamespace(boxes=[])]
    with mock.patch.object(main, "get_model", return_value=fake_model), mock.patch.object(main, "get_weapon_model", return_value=None), mock.patch.object(main, "get_knife_model", return_value=None):
        return main.detect(upload, 0.5, 0.5, 0.3, 640, 0)


def encoded(fmt):
    out = io.BytesIO()
    Image.new("RGB", (8, 8)).save(out, fmt)
    return out.getvalue()


class Access(unittest.TestCase):
    def status(self, *args, **kwargs):
        try:
            main.require_trusted_caller(request(*args, **kwargs))
            return 200
        except HTTPException as exc:
            return exc.status_code

    def test_without_a_key_only_this_machine_may_call(self):
        self.assertEqual(self.status("127.0.0.1"), 200)
        self.assertEqual(self.status("192.168.1.20"), 403)

    def test_with_a_key_every_caller_needs_it(self):
        with mock.patch.object(main, "INFERENCE_API_KEY", "test-key"):
            self.assertEqual(self.status("127.0.0.1"), 401)
            self.assertEqual(self.status("192.168.1.20", "wrong é"), 401)
            self.assertEqual(self.status("192.168.1.20", "test-key"), 200)

    def test_docs_are_off(self):
        paths = {getattr(r, "path", None) for r in main.app.routes}
        self.assertFalse(paths & {"/docs", "/redoc", "/openapi.json"})


class Uploads(unittest.TestCase):
    def rejected(self, raw):
        with self.assertRaises(HTTPException) as caught:
            detect(raw)
        return caught.exception.status_code

    def test_normal_images_work(self):
        for fmt in main.ALLOWED_FORMATS:
            self.assertEqual(detect(encoded(fmt)).status_code, 200, fmt)

    def test_other_formats_and_garbage_are_refused(self):
        self.assertEqual(self.rejected(encoded("TIFF")), 400)
        self.assertEqual(self.rejected(b"<script>"), 400)

    def test_oversized_file_is_refused(self):
        self.assertEqual(self.rejected(b"\0" * (main.MAX_UPLOAD_BYTES + 1)), 413)

    def test_decompression_bomb_is_refused_before_decoding(self):
        def chunk(kind, data):
            return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

        header = struct.pack(">IIBBBBB", 10_000, 6_000, 8, 2, 0, 0, 0)  # 60 megapixels in a few bytes
        self.assertEqual(self.rejected(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", b"")), 413)


class Weapons(unittest.TestCase):
    def test_the_same_weapon_found_by_both_models_is_counted_once(self):
        gun = {"label": "weapon", "confidence": 0.6, "bbox": [10, 10, 50, 50]}
        same = {"label": "weapon", "confidence": 0.8, "bbox": [12, 11, 52, 49]}
        other = {"label": "weapon", "confidence": 0.4, "bbox": [200, 10, 240, 50]}
        self.assertEqual(main._merge_weapons([gun, other, same]), [same, other])

    def test_a_knife_shape_away_from_every_person_is_ignored(self):
        person = {"label": "person", "confidence": 0.9, "bbox": [100, 0, 300, 400]}
        held = {"label": "weapon", "confidence": 0.1, "bbox": [280, 100, 340, 120]}
        door_handle = {"label": "weapon", "confidence": 0.1, "bbox": [0, 300, 18, 460]}
        self.assertEqual(main._touching_people([held, door_handle], [person]), [held])
        self.assertEqual(main._touching_people([held], []), [])

    def test_knives_are_reported_as_weapons_at_their_own_confidence(self):
        class Row(list):
            tolist = lambda self: list(self)

        asked = {}

        def knife_model(frame, **kwargs):
            asked.update(kwargs)
            box = SimpleNamespace(xyxy=[Row([1, 1, 4, 4])], conf=[SimpleNamespace(item=lambda: 0.44)])
            return [SimpleNamespace(boxes=[box])]

        upload = UploadFile(io.BytesIO(encoded("JPEG")), filename="f", headers=Headers({"content-type": "image/jpeg"}))
        person = SimpleNamespace(xyxy=[Row([0, 0, 5, 8])], conf=[SimpleNamespace(item=lambda: 0.9)])
        with (
            mock.patch.object(main, "get_model", return_value=lambda *a, **k: [SimpleNamespace(boxes=[person])]),
            mock.patch.object(main, "get_weapon_model", return_value=None),
            mock.patch.object(main, "get_knife_model", return_value=knife_model),
        ):
            body = json.loads(main.detect(upload, 0.5, 0.5, 0.3, 640, 0).body)
        self.assertEqual(asked["conf"], 0.3)
        self.assertEqual(body["detections"][1:], [{"label": "weapon", "confidence": 0.44, "bbox": [1, 1, 4, 4]}])


class ModelDownload(unittest.TestCase):
    def test_needs_https_and_a_matching_checksum(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = os.path.join(folder, "m.pt")

            def fake_download(url, path):
                with open(path, "wb") as f:
                    f.write(b"weights")

            good = hashlib.sha256(b"weights").hexdigest()
            with mock.patch("urllib.request.urlretrieve", fake_download):
                for url, checksum in [("http://x/m.pt", good), ("file:///m.pt", good), ("https://x/m.pt", None), ("https://x/m.pt", "0" * 64)]:
                    with self.assertRaises(ValueError):
                        main._download_model(url, dest, checksum)
                    self.assertEqual(os.listdir(folder), [])
                main._download_model("https://x/m.pt", dest, good)
                self.assertEqual(os.listdir(folder), ["m.pt"])


if __name__ == "__main__":
    unittest.main()

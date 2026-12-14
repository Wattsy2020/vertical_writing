"""Run against the locally built release service, without Cloudflare credentials."""
import concurrent.futures
import http.client
import json
from pathlib import Path
import socket
import subprocess
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
LIMITS = json.loads((ROOT / "web/limits.json").read_text())


class ServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            cls.port = sock.getsockname()[1]
        cls.server = subprocess.Popen(
            [ROOT / "target/release/server"],
            env={"BIND_ADDRESS": f"127.0.0.1:{cls.port}"},
        )
        cls.addClassCleanup(cls.stop)
        for _ in range(200):
            if cls.server.poll() is not None:
                raise RuntimeError("Run build_native.py to prepare the service and dictionary")
            try:
                if cls.call(None, "GET", "/health")[0] == 204:
                    return
            except ConnectionRefusedError:
                time.sleep(.05)
        raise RuntimeError("Server not ready")

    @classmethod
    def stop(cls):
        cls.server.terminate()
        cls.server.wait(timeout=5)

    @classmethod
    def call(cls, data, method="POST", path="/api/convert", mime="application/json"):
        conn = http.client.HTTPConnection("127.0.0.1", cls.port, timeout=5)
        try:
            body = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode()
            conn.request(method, path, body, {"Content-Type": mime})
            response = conn.getresponse()
            return response.status, response.read().decode(), response.headers
        finally:
            conn.close()

    def test_validation_and_recovery(self):
        valid = {"text": "犬\n東京都", "height": 2}
        self.assertEqual(self.call(valid, "GET")[0], 405)
        self.assertEqual(self.call(valid, mime="text/plain")[0], 415)
        for bad in [b"{", b"\xff", {}, dict(valid, text=" "), dict(valid, text=None),
                    dict(valid, height=0), dict(valid, height=41), dict(valid, height=2.1)]:
            self.assertEqual(self.call(bad)[0], 400)
        for length in (LIMITS["characters"] - 1, LIMITS["characters"], LIMITS["characters"] + 1):
            expected = 413 if length > LIMITS["characters"] else 200
            self.assertEqual(self.call(dict(valid, text="猫" * length))[0], expected)
        for length in (LIMITS["bytes"] - 1, LIMITS["bytes"], LIMITS["bytes"] + 1):
            expected = 413 if length > LIMITS["bytes"] else 200
            self.assertEqual(self.call(json.dumps(valid).encode().ljust(length))[0], expected)
        self.assertEqual(self.call({"text": "猫が" * 125 + "A" * 250, "height": 1})[0], 413)
        status, output, headers = self.call(valid)
        self.assertEqual((status, output), (200, "東 犬 \n京 　 \n都 　 \n"))
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertTrue(headers["Server-Timing"].startswith("convert;dur="))

    def test_concurrent(self):
        texts = ["犬が走る。", "猫が走る！"] * 8
        def check(text):
            return self.call({"text": text, "height": 2})[:2]
        expected = {text: check(text) for text in set(texts)}
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(list(pool.map(check, texts)), [expected[text] for text in texts])


if __name__ == "__main__":
    unittest.main()

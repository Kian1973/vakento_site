"""Isolated test of the actual public calculator quota server, no production requests."""
import concurrent.futures
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


class QuotaTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.proc = None
        self.addCleanup(self.stop)
        self.start()

    def start(self):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = {**os.environ, "VAKENTO_QUOTA_DB": str(Path(self.temp.name) / "quota.sqlite"),
               "VAKENTO_QUOTA_PORT": str(port)}
        self.base = f"http://127.0.0.1:{port}"
        self.proc = subprocess.Popen([sys.executable, str(ROOT / "server/public-calculator-quota.py")],
                                     env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                if self.call("/health")[0] == 200:
                    return
            except OSError:
                time.sleep(.1)
        self.fail("De tijdelijke service is niet gestart")

    def stop(self):
        if self.proc is not None:
            self.proc.terminate()
            self.proc.wait(timeout=10)
            self.proc = None

    def call(self, endpoint, cookie=None, data=None, allowed=True):
        headers = {}
        if cookie:
            headers["Cookie"] = cookie
        if data is not None:
            headers.update({"Content-Type": "application/json",
                            "Origin": "https://vakento.nl" if allowed else "https://example.invalid",
                            "X-Vakento-Calculator": "1", "Sec-Fetch-Site": "same-origin"})
        req = urllib.request.Request(self.base+endpoint,
                                     data=None if data is None else json.dumps(data).encode(), headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=5) as res:
                return res.status, json.load(res), res.headers.get("Set-Cookie")
        except urllib.error.HTTPError as error:
            return error.code, json.load(error), None

    def test_quota_is_atomic_and_persistent(self):
        status, body, cookie = self.call("/api/public-calculators/status")
        self.assertEqual(status, 200)
        self.assertEqual(body["remaining"], 3)
        cookie = cookie.split(";")[0]
        endpoint = "/api/public-calculators/consume"
        self.assertEqual(self.call(endpoint, cookie, {"calculator": "hour-form"}, False)[0], 403)
        self.assertEqual(self.call(endpoint, cookie, {"calculator": "unknown"})[0], 400)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            outcomes = list(pool.map(lambda _: self.call(endpoint, cookie, {"calculator": "hour-form"})[0], range(8)))
        self.assertEqual(sorted(outcomes), [200]*3 + [409]*5)
        self.assertEqual(self.call("/api/public-calculators/status", cookie)[1]["used"], 3)
        self.stop()
        self.start()
        self.assertEqual(self.call("/api/public-calculators/status", cookie)[1]["used"], 3)
        self.assertEqual(self.call("/api/public-calculators/status")[1]["used"], 0)


if __name__ == "__main__":
    unittest.main()

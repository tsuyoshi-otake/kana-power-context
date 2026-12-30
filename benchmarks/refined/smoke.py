"""Verify JPEGs whose first choice changed using the actual example and public SDK."""

import json
import os
import re
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

d = Path("cache/refined")
pairs = json.loads((d / "strokes/browser.json").read_text())


def candidates(page):
    page.wait_for_function(
        '!document.querySelector("#source").disabled && document.querySelector("#result").value'
    )
    out = page.locator("#result").inner_text().split("　")
    assert len(out) == 5 and len(set(out)) == 5, out
    return out


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=str(d))) as s:
    threading.Thread(target=s.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM"))
        q = b.new_page()
        q.goto(f"http://127.0.0.1:{s.server_port}/strokes/kana-single/example.html")
        q.wait_for_function(
            "typeof document.querySelector('#invert').onchange==='function'"
        )
        q.locator("#invert").check()
        sel = q.locator("#script")
        assert sel.input_value() == "all"
        cases = [(n, t, a, y) for n, t, a, y in pairs if a != y]
        assert cases, "No changed examples to check"
        for n, _, _, y in cases:
            q.locator("#source").set_input_files(d / "jpeg" / n)
            result = candidates(q)
            assert result[0] == y, (n, result)
            for mode, rx in [
                ("hiragana", "[ぁ-ゖー]"),
                ("katakana", "[ァ-ヺー]"),
                ("kana", "[ぁ-ゖァ-ヺー]"),
            ]:
                sel.select_option(mode)
                assert all(re.fullmatch(rx, c) for c in candidates(q))
            sel.select_option("all")
            assert candidates(q) == result
            q.locator("#rough").check()
            candidates(q)
            q.locator("#rough").uncheck()
            assert candidates(q) == result
        assert q.evaluate("""async () => {
          const {recognize} = await import('./kana.js');
          const old = await import('../../baseline/kana-single/kana.js');
          const file = document.querySelector('#source').files[0];
          for (const [options,kind] of [
            [{script:'x'},'RangeError'],
            [{mode:'page'},'RangeError'],
            [{rough:1},'TypeError'],
            [{signal:AbortSignal.abort()},'AbortError']
          ]) {
            try {
              await recognize(file, options);
              return false;
            } catch (e) {
              if (e.name !== kind) throw e;
            }
          }
          const opts = {invert:true, rough:true};
          const a = await recognize(file, opts);
          const b = await old.recognize(file, opts);
          if (JSON.stringify(a.candidates) !== JSON.stringify(b.candidates)) return false;
          const bitmap = await createImageBitmap(file);
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext('2d').drawImage(bitmap,0,0);
          bitmap.close();
          const top = document.querySelector('#result').value.split('　')[0];
          return (await recognize(canvas, {invert:true})).text === top;
        }""")
        print(
            "PASS",
            len(cases),
            "JPEG changes, all script options, rough, Canvas, invalid args and cancellation",
        )
        b.close()
    s.shutdown()

"""Run the new SDK font stage in a browser worker on paired predictions."""

import argparse
import base64
import json
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path("cache/print")
NAMES = [
    "printed",
    "near",
    "mplus",
    "shippori",
    "size48",
    "size67",
    "size112",
    "omni",
    "outside",
    "fresh",
    "extra",
    "tomoe",
    "dev",
    "test",
    "lef",
    "kat144",
]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def inputs(name):
    folder = (
        Path("cache/refined")
        if name in ["omni", "outside", "printed", "fresh", "extra", "tomoe"]
        else Path("cache/adapt")
        if name in ["test", "dev", "lef", "kat144"]
        else ROOT
    )
    return folder / name


def read(name):
    pool = json.loads((ROOT / f"{name}.short").read_text())
    x = inputs(name).with_suffix(".small").read_bytes()
    assert len(x) == len(pool) * 1024
    return [
        (base64.b64encode(x[i * 1024 : (i + 1) * 1024]).decode(), names)
        for i, names in enumerate(pool)
    ]


def run(page, name, start, stop):
    data = read(name)
    if stop is None:
        stop = len(data)
    assert 0 <= start < stop <= len(data)
    page.evaluate("""() => {
      const url=new URL('./web/print-match.js',location.href).href;
      const code='import {printed} from '+JSON.stringify(url)+';'+`
        self.onmessage=({data})=>{
          const results=data.map(([text,names])=>{
            const x=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
            return printed(x,names);
          });
          postMessage(results);
        };`;
      window.reader=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})),{type:'module'});
    }""")
    answers = []
    for i in range(start, stop, 16):
        answers += page.evaluate(
            """rows=>new Promise((resolve,reject)=>{
          reader.onmessage=({data})=>resolve(data);
          reader.onerror=e=>reject(Error(e.message));
          reader.postMessage(rows);
        })""",
            data[i : min(stop, i + 16)],
        )
    page.evaluate("()=>reader.terminate()")
    assert len(answers) == stop - start
    suffix = "ranked" if start == 0 and stop == len(data) else f"{start}-{stop}.ranked"
    (ROOT / f"{name}.{suffix}").write_text(json.dumps(answers, ensure_ascii=False))
    print(
        name,
        start,
        stop,
        sum(a[0] != b[1][0] for a, b in zip(answers, data[start:stop], strict=True)),
        flush=True,
    )


def run_browser(action, sdk=ROOT / "sdk/kana-single"):
    with ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(Quiet, directory=str(sdk))
    ) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(
                    headless=True,
                    executable_path=os.environ.get("CHROMIUM"),
                    args=[
                        "--disable-gpu",
                        "--js-flags=--max-old-space-size=192 --max-semi-space-size=2",
                    ],
                )
                page = browser.new_page(locale="ja-JP")
                page.goto(f"http://127.0.0.1:{server.server_port}/example.html")
                action(page)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("names", nargs="*")
    args = ap.parse_args()
    for name in args.names or NAMES:
        assert name in NAMES
        run_browser(lambda page, name=name: run(page, name, 0, None))

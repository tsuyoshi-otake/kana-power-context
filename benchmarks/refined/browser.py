"""Run both ZIP workers against each original Inoue JPEG, with white ink enabled."""

import json
import os
import threading
import zipfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

ROOT = Path("cache/refined")
letters = [
    "A",
    "I",
    "U",
    "E",
    "O",
    "KA",
    "KI",
    "KU",
    "KE",
    "KO",
    "SA",
    "SHI",
    "SU",
    "SE",
    "SO",
    "TA",
    "CHI",
    "TSU",
    "TE",
    "TO",
    "NA",
    "NI",
    "NU",
    "NE",
    "NO",
    "HA",
    "HI",
    "FU",
    "HE",
    "HO",
    "MA",
    "MI",
    "MU",
    "ME",
    "MO",
    "YA",
    "YU",
    "YO",
    "RA",
    "RI",
    "RU",
    "RE",
    "RO",
    "WA",
    "WO",
    "N",
    "DA",
    "JI",
    "BA",
    "PI",
]
names = [f"kana{s}{i}.jpg" for s in letters for i in range(20)]
labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())
truth = [labels[i] for i in json.loads((ROOT / "outside.json").read_text())]
assert len(names) == len(truth) == 1000
images = ROOT / "jpeg"
images.mkdir(exist_ok=True)
with zipfile.ZipFile("data/inoue.zip") as z:
    for name in names:
        (images / name).write_bytes(
            z.read("hiragana-dataset-master/hiragana_images/" + name)
        )


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def batch(prefix, filenames):
    with sync_playwright() as p:
        b = p.chromium.launch(
            executable_path=os.environ.get("CHROMIUM"),
            headless=True,
            args=[
                "--disable-gpu",
                "--disable-accelerated-2d-canvas",
                "--js-flags=--max-old-space-size=100",
            ],
        )
        page = b.new_page()
        page.goto(
            f"http://127.0.0.1:{server.server_port}/{prefix}kana-single/example.html"
        )
        # Use the shipped browser front end and Worker. Keep the Worker warm
        # to avoid decoding the same 3 model files a thousand times.
        page.evaluate("""async () => {
          const {picture}=await import('./ocr/picture.js');
          const {normalize, photoMask}=await import('./web/image.js?v=2');
          const worker=new Worker('./web/worker.js?v=8',{type:'module'});
          let id=0;
          function receive(status) {
            return new Promise((resolve,reject)=>{
              worker.onmessage=({data})=>data.status===status?resolve(data):reject(Error(data.detail));
              worker.onerror=e=>reject(Error(e.message));
            });
          }
          await receive('ready');
          window.readOne=async name=>{
            const response=await fetch('/jpeg/'+name);
            if(!response.ok)throw Error(name);
            const canvas=await picture(await response.blob(),true);
            const {width:w,height:h}=canvas;
            const data=canvas.getContext('2d').getImageData(0,0,w,h).data;
            canvas.width=canvas.height=0;
            const pixels=normalize(photoMask(data,w,h,0,true),w,h);
            if(!pixels) return '';
            const reply=receive('result');
            id++;
            worker.postMessage({id,imageId:id,pixels,rough:false,left:'',right:''});
            const answer=await reply;
            if(answer.id!==id)throw Error('worker order');
            return answer.ranked[0];
          };
        }""")
        result = page.evaluate(
            """async names=>{
              const out=[];
              for(const n of names) out.push(await window.readOne(n));
              return out;
            }""",
            filenames,
        )
        b.close()
    return result


def evaluate(prefix):
    # Limit decoded image and canvas memory on small test hosts.
    result = []
    for i in range(0, len(names), 50):
        print(prefix, i, flush=True)
        for attempt in range(3):
            try:
                result.extend(batch(prefix, names[i : i + 50]))
                break
            except Error as exc:
                if "Target crashed" not in str(exc) or attempt == 2:
                    raise
                print("Renderer exited. Replaying entire batch", i, flush=True)
    return result


with ThreadingHTTPServer(
    ("127.0.0.1", 0), partial(Quiet, directory=str(ROOT))
) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    before, after = map(evaluate, ["baseline/", "strokes/"])
    server.shutdown()
samples = list(zip(names, truth, before, after, strict=True))
for split, rows in [
    ("all", samples),
    ("dev", [r for i, r in enumerate(samples) if i % 20 < 8]),
    ("reserved", [r for i, r in enumerate(samples) if i % 20 >= 8]),
]:
    print(
        split,
        len(rows),
        sum(a == t for n, t, a, b in rows),
        sum(b == t for n, t, a, b in rows),
        "fixed",
        sum(a != t == b for n, t, a, b in rows),
        "lost",
        sum(a == t != b for n, t, a, b in rows),
    )
(ROOT / "strokes/browser.json").write_text(json.dumps(samples, ensure_ascii=False))

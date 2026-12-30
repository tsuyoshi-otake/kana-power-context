"""Check that the final browser worker, public API and controls agree."""

import json
import os
import threading
import zipfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path("cache")
labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())
results = json.loads((root / "adapt/result-test.json").read_text())
indices = [r["i"] for r in results if r["before"][0] != r["firstTrial"][0]][:12]
assert len(indices) == 12


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page):
    answers = page.evaluate(
        """async ids=>{
      const worker=new Worker('./web/worker.js',{type:'module'});
      const message=()=>new Promise((resolve,reject)=>{
        worker.onmessage=({data})=>data.status==='ready'||data.status==='result'?resolve(data):reject(Error(data.detail));
        worker.onerror=e=>reject(Error(e.message));
      });
      await message();
      const load=async ext=>new Uint8Array(await(await fetch('/adapt/test.'+ext)).arrayBuffer());
      const x=await load('x'), y=await load('small'), out=[];
      for(const i of ids){
        const pixels={big:x.slice(i*4096,(i+1)*4096),small:y.slice(i*1024,(i+1)*1024)};
        const row=[];
        for(const paper of [false,true]){
          const answer=message();
          worker.postMessage({id:i,pixels,paper});
          row.push((await answer).ranked);
        }
        out.push(row);
      }
      worker.terminate();
      return out;
    }""",
        indices,
    )
    for i, answer in zip(indices, answers, strict=True):
        assert answer == [
            [labels[v] for v in results[i][key]] for key in ["after", "firstTrial"]
        ]

    def wait():
        page.wait_for_function(
            "!document.querySelector('#source').disabled && document.querySelector('#result').value"
        )
        answer = page.locator("#result").inner_text().split("　")
        assert len(set(answer)) == len(answer) == 5, answer
        return answer

    page.wait_for_function(
        "typeof document.querySelector('#paper').onchange==='function'"
    )
    paper = page.locator("#paper")
    rough = page.locator("#rough")
    assert not paper.is_checked() and not rough.is_checked()
    page.locator("#invert").check()
    with zipfile.ZipFile("data/inoue.zip") as z:
        data = z.read("hiragana-dataset-master/hiragana_images/kanaKI4.jpg")
    page.locator("#source").set_input_files(
        {"name": "ki.jpg", "mimeType": "image/jpeg", "buffer": data}
    )
    initial = wait()
    assert initial[0] == "き"
    paper.check()
    wait()
    rough.check()
    wait()
    assert not paper.is_checked()
    paper.check()
    wait()
    assert not rough.is_checked()
    paper.uncheck()
    assert wait() == initial
    assert page.evaluate("""async()=>{
      const {recognize}=await import('./kana.js');
      const file=document.querySelector('#source').files[0];
      for(const [args,kind] of [[{rough:true,paper:true},'RangeError'],[{paper:1},'TypeError']]){
        try{await recognize(file,args);return false;}catch(e){if(e.name!==kind)throw e;}
      }
      const data=await recognize(file,{paper:true,invert:true,script:'katakana'});
      return data.candidates.length===5&&data.candidates.every(c=>/^[ァ-ヺー]$/.test(c));
    }""")
    print(
        "PASS 12 crops, both settings and all five candidates, JPEG, API and example controls"
    )


with ThreadingHTTPServer(
    ("127.0.0.1", 0), partial(Quiet, directory=str(root))
) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path=os.environ.get("CHROMIUM"),
            args=["--disable-gpu", "--js-flags=--max-old-space-size=100"],
        )
        q = browser.new_page()
        q.goto(f"http://127.0.0.1:{server.server_port}/final/kana-single/example.html")
        check(q)
        browser.close()
    server.shutdown()

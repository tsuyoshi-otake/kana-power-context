"""Test the SDK on PNG files, including decoding and local thresholding."""

import argparse
import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from rerank import ROOT, run_browser


def pngs():
    labels = json.loads(Path("data/KanjiDNN_v4_classes.json").read_text())
    ids = json.loads(Path("cache/refined/printed.json").read_text())
    paths = [
        Path("/usr/share/fonts/opentype/noto") / f"Noto{face}CJK-{weight}.ttc"
        for face in ("Sans", "Serif")
        for weight in ("Regular", "Bold")
    ]
    for k, path in enumerate(paths):
        font = ImageFont.truetype(str(path), 84, index=0)
        for i in ids[k * 146 : (k + 1) * 146]:
            image = Image.new("L", (144, 144), 255)
            ImageDraw.Draw(image).text(
                (72, 72), labels[i], fill=0, font=font, anchor="mm"
            )
            buf = io.BytesIO()
            image.save(buf, format="PNG")
            yield base64.b64encode(buf.getvalue()).decode()


def check(page, start, stop):
    # Keep the same model loaded for the batch. Also compare the public API
    # (which spawns one worker per request) on a preselected systematic sample.
    page.evaluate("""async()=>{
      const {picture}=await import('./ocr/picture.js');
      const {photoMask,normalize}=await import('./web/image.js?v=2');
      const {recognize}=await import('./kana.js');
      const worker=new Worker('./web/worker.js',{type:'module'});
      const receive=()=>new Promise((resolve,reject)=>{
        worker.onmessage=({data:d})=>d.status==='error'||d.status==='failed'?reject(Error(d.detail)):resolve(d);
        worker.onerror=e=>reject(Error(e.message));
      });
      if((await receive()).status!=='ready')throw Error('load');
      window.scan=async([offset,rows])=>{
        const out=[];
        for(const [j,base64] of rows.entries()){
          const id=offset+j;
          const file=new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],{type:'image/png'});
          const canvas=await picture(file,true);
          const {width:w,height:h}=canvas;
          const {data}=canvas.getContext('2d').getImageData(0,0,w,h);
          const pixels=normalize(photoMask(data,w,h),w,h);
          const next=receive();
          worker.postMessage({id,pixels,script:'all'});
          const r=await next;
          if(r.id!==id||r.ranked.length!==5)throw Error('result');
          if(id%50===0){
            const a=await recognize(file);
            if(a.candidates.join()!==r.ranked.join())throw Error('API mismatch');
          }
          out.push(r.ranked);
        }
        return out;
      };
    }""")
    files = list(pngs())
    results = []
    for i in range(start, stop, 8):
        results.extend(
            page.evaluate("rows=>window.scan(rows)", [i, files[i : min(i + 8, stop)]])
        )
        if i % 80 == 0:
            print(i, flush=True)
    assert len(results) == stop - start
    return results


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--resume", action="store_true")
    ap.add_argument(
        "--previous",
        action="store_true",
        help="Run on the preceding SDK unpacked under cache/final.",
    )
    args = ap.parse_args()
    target = (
        Path("cache/final/kana-single") if args.previous else ROOT / "sdk/kana-single"
    )
    stem = "old-png" if args.previous else "png"
    data = []
    for start in range(0, 584, 80):
        stop = min(start + 80, 584)
        name = ROOT / f"{stem}-{start}.json"
        if not args.resume or not name.exists():

            def batch(page, name=name, start=start, stop=stop):
                name.write_text(
                    json.dumps(check(page, start, stop), ensure_ascii=False)
                )

            run_browser(batch, target)
        rows = json.loads(name.read_text())
        assert len(rows) == stop - start
        data.extend(rows)
    assert len(data) == 584
    (ROOT / ("png.short" if args.previous else "png.ranked")).write_text(
        json.dumps(data, ensure_ascii=False)
    )

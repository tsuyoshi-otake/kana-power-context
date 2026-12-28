// Display and crop in original pixel coordinates, independently of zoom.
const $ = (id) => document.getElementById(id);
export function preview(onPick, onCrop, notify) {
  const photo = $('photo'),
    overlay = $('overlay'),
    viewport = $('viewport');
  const ctx = photo.getContext('2d', { willReadFrequently: true });
  const pen = overlay.getContext('2d');
  let boxes = [],
    active = null,
    zoom = 1,
    cropping = false,
    anchor = null;
  const hint = '画像をドラッグ、または Ctrl+V / ⌘+V で貼り付け';
  function fit() {
    const pad = parseFloat(getComputedStyle(viewport).padding) * 2;
    const scale =
      Math.min(
        (viewport.clientWidth - pad) / photo.width,
        (viewport.clientHeight - pad) / photo.height,
      ) * zoom;
    $('sheet').style.width = photo.width * scale + 'px';
    $('sheet').style.height = photo.height * scale + 'px';
    $('fit').textContent = zoom === 1 ? '全体' : Math.round(zoom * 100) + '%';
    $('less').disabled = zoom === 1;
    $('more').disabled = zoom === 4;
  }
  function changeZoom(next) {
    const x = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
    const y = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
    zoom = next;
    fit();
    viewport.scrollLeft = viewport.scrollWidth * x - viewport.clientWidth / 2;
    viewport.scrollTop = viewport.scrollHeight * y - viewport.clientHeight / 2;
  }
  $('more').onclick = () => changeZoom(Math.min(4, zoom * 2));
  $('less').onclick = () => changeZoom(Math.max(1, zoom / 2));
  $('fit').onclick = () => changeZoom(1);
  new ResizeObserver(fit).observe(viewport);
  function paint() {
    pen.clearRect(0, 0, photo.width, photo.height);
    const unit = Math.max(1, photo.width / 540);
    if ($('frames').checked) {
      pen.lineWidth = unit;
      pen.strokeStyle = '#1c847f95';
      for (const { x, y, width, height } of boxes) pen.strokeRect(x - 1, y - 1, width + 2, height + 2);
    }
    if (active) {
      const { x, y, width, height } = active,
        pad = Math.max(3, height * 0.08);
      pen.fillStyle = '#3fa78b29';
      pen.strokeStyle = '#168576';
      pen.lineWidth = unit * 1.7;
      pen.beginPath();
      pen.roundRect(x - pad, y - pad, width + 2 * pad, height + 2 * pad, pad);
      pen.fill();
      pen.stroke();
    }
  }
  $('frames').onchange = paint;
  function cropMode(value) {
    cropping = value;
    anchor = null;
    $('crop').setAttribute('aria-pressed', String(value));
    $('drop').classList.toggle('cropping', value);
    $('help').textContent = value
      ? '残したい範囲をドラッグしてください。もう一度「切り抜き」で解除できます。'
      : hint;
    paint();
  }
  $('crop').onclick = () => cropMode(!cropping);
  function point(e) {
    const rect = overlay.getBoundingClientRect();
    const at = (v, length) => Math.max(0, Math.min(length, Math.round(v * length)));
    return {
      x: at((e.clientX - rect.left) / rect.width, photo.width),
      y: at((e.clientY - rect.top) / rect.height, photo.height),
    };
  }
  function bounds(e) {
    const { x, y } = point(e);
    return {
      x: Math.min(x, anchor.x),
      y: Math.min(y, anchor.y),
      width: Math.abs(x - anchor.x),
      height: Math.abs(y - anchor.y),
    };
  }
  overlay.onpointerdown = (e) => {
    if (!cropping || !e.isPrimary) return;
    anchor = point(e);
    overlay.setPointerCapture(e.pointerId);
  };
  overlay.onpointermove = (e) => {
    if (!anchor || !e.isPrimary) return;
    const { x, y, width, height } = bounds(e);
    pen.fillStyle = '#15282177';
    pen.clearRect(0, 0, photo.width, photo.height);
    pen.fillRect(0, 0, photo.width, photo.height);
    pen.clearRect(x, y, width, height);
    pen.strokeStyle = '#0e7f6d';
    pen.lineWidth = Math.max(2, photo.width / 320);
    pen.strokeRect(x, y, width, height);
  };
  overlay.onpointercancel = () => cropMode(false);
  overlay.onpointerup = (e) => {
    if (!e.isPrimary || !anchor) return;
    const { x, y, width, height } = bounds(e);
    cropMode(false);
    if (width < 32 || height < 32) {
      notify('範囲をもう少し大きくしてください。');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(photo, -x, -y);
    onCrop(canvas);
  };
  overlay.onclick = (e) => {
    if (cropping || !boxes.length) return;
    const { x, y } = point(e);
    let best,
      dist = Infinity;
    for (const box of boxes) {
      const dx = Math.max(box.x - x, 0, x - box.x - box.width);
      const dy = Math.max(box.y - y, 0, y - box.y - box.height);
      const d = dx * dx + dy * dy;
      if (d < dist) {
        dist = d;
        best = box;
      }
    }
    if (best && dist <= Math.max(8, best.height * 0.42) ** 2) onPick(best);
  };
  return {
    set(source) {
      photo.width = overlay.width = source.width;
      photo.height = overlay.height = source.height;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, photo.width, photo.height);
      ctx.drawImage(source, 0, 0);
      boxes = [];
      active = null;
      cropMode(false);
      changeZoom(1);
    },
    negative() {
      const canvas = document.createElement('canvas');
      canvas.width = photo.width;
      canvas.height = photo.height;
      const pixels = ctx.getImageData(0, 0, photo.width, photo.height);
      const d = pixels.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 255 - d[i];
        d[i + 1] = 255 - d[i + 1];
        d[i + 2] = 255 - d[i + 2];
      }
      canvas.getContext('2d').putImageData(pixels, 0, 0);
      return canvas;
    },
    rotate() {
      const canvas = document.createElement('canvas');
      canvas.width = photo.height;
      canvas.height = photo.width;
      const context = canvas.getContext('2d');
      context.translate(canvas.width, 0);
      context.rotate(Math.PI / 2);
      context.drawImage(photo, 0, 0);
      return canvas;
    },
    image: () => ctx.getImageData(0, 0, photo.width, photo.height),
    setBoxes(list) {
      boxes = list;
      active = null;
      paint();
    },
    select(box) {
      active = box;
      paint();
    },
  };
}

export async function picture(blob) {
  if (!blob || !blob.type.startsWith('image/') || blob.type === 'image/svg+xml') throw new Error('形式');
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    const factor = Math.min(
      1,
      2800 / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(6400000 / (bitmap.width * bitmap.height)),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * factor);
    canvas.height = Math.round(bitmap.height * factor);
    if (canvas.width < 32 || canvas.height < 32) throw new Error('サイズ');
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

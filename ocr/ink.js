// Store pen paths in paper pixels. Undo never needs a full-page bitmap.
export function inkHistory() {
  const entries = [];
  let cursor = 0;
  return {
    push(action) {
      entries.length = cursor;
      entries.push(action);
      cursor++;
    },
    undo() {
      if (cursor) cursor--;
    },
    redo() {
      if (cursor < entries.length) cursor++;
    },
    get canUndo() {
      return cursor > 0;
    },
    get canRedo() {
      return cursor < entries.length;
    },
    get hasPen() {
      for (let i = cursor - 1; i >= 0; i--) {
        if (entries[i].type === 'clear') break;
        if (entries[i].type === 'pen') return true;
      }
      return false;
    },
    paths() {
      let first = cursor;
      while (first && entries[first - 1].type !== 'clear') first--;
      return entries.slice(first, cursor);
    },
  };
}

export function paperPoint({ clientX, clientY }, rect, paper) {
  return {
    x: ((clientX - rect.left) * paper.width) / rect.width,
    y: ((clientY - rect.top) * paper.height) / rect.height,
  };
}

// A single press (e.g. a dot) must leave ink even without a move event.
export function paintSegment(ctx, path, i) {
  const a = path.points[i - 1],
    b = path.points[i];
  ctx.globalCompositeOperation = path.type === 'eraser' ? 'destination-out' : 'source-over';
  ctx.beginPath();
  if (!a) {
    ctx.arc(b.x, b.y, path.width / 2, 0, 2 * Math.PI);
    ctx.fill();
  } else {
    ctx.lineWidth = path.width;
    ctx.lineCap = 'round';
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

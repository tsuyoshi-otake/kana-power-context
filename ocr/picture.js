// Decode once, apply the camera orientation and composite alpha on white.
// Always return fresh pixels so transferring them cannot detach a caller's image.
export async function picture(source, single = false) {
  if (
    !source ||
    (source instanceof Blob &&
      (!source.type.startsWith('image/') || source.type.split(';')[0] === 'image/svg+xml'))
  )
    throw new TypeError('JPEG・PNGなどの画像か、描画済みのCanvasを指定してください。');
  let bitmap;
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch (e) {
    throw new Error('画像を読み込めません。画像の形式と読み込み状態を確認してください。', {
      cause: e,
    });
  }
  try {
    const factor = Math.min(
      1,
      (single ? 1600 : 2800) / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(6400000 / (bitmap.width * bitmap.height)),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * factor);
    canvas.height = Math.round(bitmap.height * factor);
    const min = single ? 1 : 32;
    if (canvas.width < min || canvas.height < min)
      throw new RangeError('画像が小さすぎます。余白を含めてください。');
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

import { original } from '../web/handwriting.js';

// A layout exercise assembled from individual Omniglot scans, not a continuous manuscript.
export const memoRows = [
  ['0493_13', '0489_19', '0522_03', '0512_01', '0628_05', '0629_08'],
  ['0614_14', '0625_16', '0614_11', '0507_20', '0636_17', '0610_12', '0607_14'],
  ['0620_19', '0627_10', '0507_09', '0611_07', '0602_03', '0642_16'],
  ['0519_08', '0493_11', '0535_08', '0507_02', '0636_19', '0629_06', '0642_05'],
];

export async function handwritingMemo(vertical = false) {
  const scans = await Promise.all(
    memoRows.flat().map(async (id) => {
      const im = new Image();
      im.src = original(id);
      await im.decode();
      return im;
    }),
  );
  const page = document.createElement('canvas');
  page.width = vertical ? 650 : 820;
  page.height = vertical ? 820 : 650;
  const ctx = page.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.globalCompositeOperation = 'multiply';
  let i = 0;
  for (const [row, letters] of memoRows.entries()) {
    for (let col = 0; col < letters.length; col++) {
      const x = 48 + col * 101 + Math.round(7 * Math.sin(i * 2));
      const y = 48 + row * 149 + Math.round(7 * Math.cos(i * 3));
      if (vertical) ctx.drawImage(scans[i++], page.width - y - scans[0].width, x);
      else ctx.drawImage(scans[i++], x, y);
    }
  }
  return page;
}

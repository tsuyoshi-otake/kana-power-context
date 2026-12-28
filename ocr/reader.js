import { openModels } from '../web/models.js';
import { loadLineModels } from '../web/language.js?lines=1';
import { loadVision, rank } from '../web/vision.js';
import { decodeLine } from './sequence.js';
import { crop, originalBox } from './layout.js';

export async function createReader(read) {
  const models = await openModels(read, true);
  const [vision, language] = await Promise.all([loadVision(models), loadLineModels(models)]);
  const { symbols } = language;
  function predict(page, box) {
    if (box.mark) return [{ id: symbols.indexOf(box.mark), score: 0 }];
    const pixels = crop(page, box);
    if (!pixels) return [{ id: language.unknown, score: 0 }];
    return rank(vision(pixels.big, pixels.small, true))
      .filter((x) => symbols[x.id] !== 'REJECT')
      .slice(0, 10);
  }
  const letter = ({ id }) => symbols[id] ?? '□';
  return (page, boxes, progress = () => {}) => {
    const rows = boxes.map((box) => {
      const candidates = predict(page, box);
      progress();
      return candidates;
    });
    const ranked = decodeLine(rows, language);
    return boxes.map((box, i) => ({
      ...originalBox(page, box),
      plain: letter(rows[i][0]),
      choices: ranked[i].slice(0, 5).map(letter),
    }));
  };
}

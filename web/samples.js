// Original pen paths in a 320 × 320 writing square. Samples go through the
// same pixel preprocessing and model as strokes drawn with a pointer.
export const samples = {
  あ: [
    'M67 94 Q101 103 143 94 Q178 88 226 73',
    'M148 37 C137 68 123 142 126 177 Q128 216 148 245',
    'M200 117 C190 163 137 223 84 239 C47 251 45 222 58 199 C84 156 162 130 212 143 C289 164 274 246 184 267',
  ],
  山: [
    'M155 44 Q156 134 155 244',
    'M67 119 Q67 182 68 248 Q155 242 250 241',
    'M252 114 Q249 185 250 262',
  ],
  シ: ['M94 62 Q120 70 138 85', 'M57 126 Q77 129 106 148', 'M87 254 C150 230 219 174 261 100'],
  の: [
    'M161 86 C157 149 112 235 84 232 C57 228 42 181 60 139 C83 87 145 62 200 82 C270 105 299 213 180 258',
  ],
  永: [
    'M147 37 Q172 45 188 60',
    'M103 103 L160 91 Q163 188 160 269 L124 249',
    'M51 161 L116 145 Q94 200 40 234',
    'M243 105 Q208 139 176 151',
    'M164 136 Q213 207 277 231',
  ],
};
export function drawSample(ctx, name, length = ctx.canvas.width) {
  ctx.save();
  ctx.scale(length / 320, length / 320);
  ctx.lineWidth = 10.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#203431';
  if (name === 'rough') {
    // Two rapid strokes with a rightward slant. Only the resulting pixels
    // reach the recognizer, exactly as for the other examples.
    ctx.transform(1, -0.1, -0.48, 1, 76.8, 16);
    ctx.stroke(
      new Path2D(
        'M53 120 L135 80 L32 232 M129 37 Q81 122 109 259 C106 113 223 85 246 110 C305 203 174 274 161 224 Q170 185 283 262',
      ),
    );
  } else for (const path of samples[name]) ctx.stroke(new Path2D(path));
  ctx.restore();
}

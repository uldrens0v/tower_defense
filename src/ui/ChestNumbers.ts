import type Phaser from 'phaser';

const glyphs: Record<string, readonly number[]> = {
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31],
  '3': [30, 1, 1, 14, 1, 1, 30],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 16, 30, 1, 1, 30],
  '6': [14, 16, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 1, 14],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '-': [0, 0, 0, 31, 0, 0, 0],
  'X': [17, 17, 10, 4, 10, 17, 17],
  '/': [1, 1, 2, 4, 8, 16, 16],
  '^': [4, 10, 17, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '.': [0, 0, 0, 0, 0, 6, 6],
  '|': [4, 4, 4, 4, 4, 4, 4],
};

function widthOf(value: string): number {
  return Math.max(0, [...value].reduce((width, character) => width + (character === ' ' ? 3 : 6), 0) - 1);
}

export function paintChestNumbers(
  display: Phaser.GameObjects.Graphics, value: string, centerX: number, centerY: number,
  maxWidth: number, preferredSize: number, wrap = false,
): void {
  const text = value.replaceAll('*', 'X');
  const width = widthOf(text);
  let lines = [text];
  let pixel = Math.max(1, Math.min(preferredSize, Math.floor(maxWidth / Math.max(1, width))));
  if (wrap && pixel < preferredSize) {
    const breaks = [...text.matchAll(/ /g)].map(({index}) => index).filter(index => index > 0);
    const middle = breaks.reduce((closest, index) =>
      Math.abs(index - text.length / 2) < Math.abs(closest - text.length / 2) ? index : closest, 0);
    if (middle > 0) {
      const pair = [text.slice(0, middle), text.slice(middle + 1)];
      const size = Math.min(2, Math.floor(maxWidth / Math.max(...pair.map(widthOf))));
      if (size >= pixel) {
        lines = pair;
        pixel = size;
      }
    }
  }

  display.clear();
  display.fillStyle(0xffffff);
  const height = (lines.length * 9 - 2) * pixel;
  const top = Math.round(centerY - height / 2);
  lines.forEach((line, index) => {
    let x = Math.round(centerX - widthOf(line) * pixel / 2);
    const y = top + index * 9 * pixel;
    for (const character of line) {
      const glyph = glyphs[character];
      if (glyph) {
        glyph.forEach((row, rowIndex) => {
          for (let column = 0; column < 5; column++) {
            if (row & (16 >> column)) display.fillRect(x + column * pixel, y + rowIndex * pixel, pixel, pixel);
          }
        });
      }
      x += (character === ' ' ? 3 : 6) * pixel;
    }
  });
}

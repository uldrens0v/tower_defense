import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PIXEL_FONT } from '../core/Constants';

export const retro = {
  backdrop: 0x0a0a16,
  panel: 0x1a1a2e,
  button: 0x333355,
  hover: 0x444466,
  line: 0x666688,
  jade: 0x44cc44,
  amber: 0xffcc00,
  rose: 0xff4444,
  ink: '#fff8ef',
  muted: '#b8b8cf',
  ui: PIXEL_FONT,
  code: PIXEL_FONT,
};

export function drawFrame(
  graphics: Phaser.GameObjects.Graphics, x: number, y: number, width: number, height: number,
  accent = retro.line, fill = retro.panel,
): void {
  const step = Math.min(5, width / 4, height / 4);
  const half = Math.max(1, Math.floor(step / 2));
  const points = [
    { x: x + step, y }, { x: x + width - step, y },
    { x: x + width - step, y: y + half }, { x: x + width - half, y: y + half },
    { x: x + width - half, y: y + step }, { x: x + width, y: y + step },
    { x: x + width, y: y + height - step }, { x: x + width - half, y: y + height - step },
    { x: x + width - half, y: y + height - half }, { x: x + width - step, y: y + height - half },
    { x: x + width - step, y: y + height }, { x: x + step, y: y + height },
    { x: x + step, y: y + height - half }, { x: x + half, y: y + height - half },
    { x: x + half, y: y + height - step }, { x, y: y + height - step },
    { x, y: y + step }, { x: x + half, y: y + step },
    { x: x + half, y: y + half }, { x: x + step, y: y + half },
  ];
  graphics.fillStyle(0x05050e, 0.78);
  graphics.fillRect(x + half, y + half, width, height);
  graphics.fillStyle(fill);
  graphics.fillPoints(points, true);
  graphics.lineStyle(1, accent);
  graphics.strokePoints(points, true);
  graphics.fillStyle(accent, 0.48);
  graphics.fillRect(x + step + 3, y + 3, Math.max(0, width - (step + 3) * 2), 1);
}

export function drawBackdrop(scene: Phaser.Scene, parent: Phaser.GameObjects.Container): void {
  const graphics = scene.add.graphics();
  graphics.fillStyle(retro.backdrop, 0.98);
  graphics.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  graphics.fillStyle(0x26263f);
  for (const y of [0, GAME_HEIGHT - 3]) graphics.fillRect(0, y, GAME_WIDTH, 3);
  graphics.fillStyle(0x202035, 0.6);
  for (let x = 8; x < GAME_WIDTH; x += 12) {
    graphics.fillRect(x, 5, 2, 2);
    graphics.fillRect(x + 4, GAME_HEIGHT - 7, 2, 2);
  }
  graphics.setInteractive(new Phaser.Geom.Rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT), Phaser.Geom.Rectangle.Contains);
  parent.add(graphics);
}

export function addRetroButton(
  scene: Phaser.Scene, parent: Phaser.GameObjects.Container, x: number, y: number,
  width: number, label: string, press: () => void, primary = false,
): void {
  const height = 42;
  const plate = scene.add.graphics();
  const paint = (active: boolean) => {
    plate.clear();
    drawFrame(plate, x - width / 2, y - height / 2, width, height,
      primary || active ? retro.amber : retro.line, active ? retro.hover : retro.button);
  };
  paint(false);
  const title = scene.add.text(x, y, label, {
    fontFamily: retro.ui, fontSize: '16px', fontStyle: 'bold', color: retro.ink,
    wordWrap: { width: width - 18 }, align: 'center',
  }).setOrigin(0.5);
  const hit = scene.add.rectangle(x, y, width, height).setAlpha(0.01).setInteractive({ useHandCursor: true });
  hit.on('pointerover', () => paint(true));
  hit.on('pointerout', () => paint(false));
  hit.on('pointerdown', press);
  parent.add([plate, title, hit]);
}

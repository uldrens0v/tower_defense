import Phaser from 'phaser';
import { drawFrame, retro } from '../ui/RetroUI';

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PreloadScene' });
  }

  create(): void {
    const { width, height } = this.cameras.main;
    const centerX = width / 2;
    const centerY = height / 2;
    const background = this.add.graphics();
    background.fillStyle(retro.backdrop);
    background.fillRect(0, 0, width, height);
    drawFrame(background, centerX - 220, centerY - 103, 440, 206, retro.amber);

    this.add.text(centerX, centerY - 58, 'TOWER DEFENSE', {
      color: retro.ink, fontFamily: retro.code, fontStyle: 'bold', fontSize: '32px',
    }).setOrigin(0.5);
    this.add.text(centerX, centerY - 22, 'Preparando el campo de batalla', {
      color: retro.muted, fontFamily: retro.ui, fontSize: '15px',
    }).setOrigin(0.5);
    const progress = this.add.graphics();
    const percent = this.add.text(centerX, centerY + 53, '0 %', {
      color: '#ffcc00', fontFamily: retro.code, fontSize: '13px',
    }).setOrigin(0.5);

    this.tweens.addCounter({
      from: 0,
      to: 100,
      duration: 800,
      onUpdate: tween => {
        const value = tween.getValue() ?? 0;
        progress.clear();
        for (let i = 0; i < 20; i++) {
          progress.fillStyle(value >= (i + 1) * 5 ? retro.amber : retro.button);
          progress.fillRect(centerX - 150 + i * 15, centerY + 17, 12, 12);
        }
        percent.setText(`${Math.floor(value)} %`);
      },
      onComplete: () => this.scene.start('GameScene'),
    });
  }
}

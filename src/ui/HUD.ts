import Phaser from 'phaser';
import { GAME_WIDTH, MAP_OFFSET_Y, MAP_HEIGHT, PIXEL_FONT } from '../core/Constants';
import { eventBus } from '../core/EventBus';
import { drawFrame, retro } from './RetroUI';

export interface WaveEnemyCount {
  enemyId: string;
  name: string;
  total: number;
  alive: number;
}

export class HUD {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private wallHPBar: Phaser.GameObjects.Graphics;
  private wallHPText: Phaser.GameObjects.Text;
  private waveText: Phaser.GameObjects.Text;
  private timerText: Phaser.GameObjects.Text;
  private goldText: Phaser.GameObjects.Text;
  private crystalText: Phaser.GameObjects.Text;
  private formationBtn: Phaser.GameObjects.Text | null = null;
  private characterPortraits: Phaser.GameObjects.Container;

  // Wave tooltip
  private waveTooltip: Phaser.GameObjects.Container | null = null;
  private waveEnemyCounts: WaveEnemyCount[] = [];
  private totalWaves = 0;

  private wallHP = 100;
  private wallMaxHP = 100;
  private currentWave = 0;
  private gold = 0;
  private crystals = 0;
  waveTimer = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.container = scene.add.container(0, 0).setDepth(100);

    const stats = scene.add.graphics();
    for (const [x, width] of [[8, 118], [133, 140], [280, 141]]) {
      drawFrame(stats, x, 4, width, MAP_OFFSET_Y - 8, retro.line, retro.panel);
    }
    this.container.add(stats);

    this.wallHPBar = scene.add.graphics();
    this.wallHPText = scene.add.text(203, 5, '', {
      fontSize: '15px', color: retro.ink, fontFamily: PIXEL_FONT, fontStyle: 'bold',
    }).setOrigin(0.5, 0);
    this.container.add([this.wallHPBar, this.wallHPText]);

    this.waveText = scene.add.text(18, 8, 'Ronda 0', {
      fontSize: '16px', color: '#ffcc00', fontFamily: PIXEL_FONT, fontStyle: 'bold',
    }).setInteractive({ useHandCursor: true });
    this.waveText.on('pointerover', () => this.showWaveTooltip());
    this.waveText.on('pointerout', () => this.hideWaveTooltip());
    this.timerText = scene.add.text(18, 25, '', {
      fontSize: '11px', color: retro.muted, fontFamily: PIXEL_FONT,
    });
    this.container.add([this.waveText, this.timerText]);

    this.goldText = scene.add.text(290, 5, 'Oro 0', {
      fontSize: '14px', color: '#ffcc00', fontFamily: PIXEL_FONT, fontStyle: 'bold',
    });
    this.crystalText = scene.add.text(290, 22, 'Gemas 0', {
      fontSize: '13px', color: '#88ddff', fontFamily: PIXEL_FONT,
    });
    this.container.add([this.goldText, this.crystalText]);
    this.characterPortraits = scene.add.container(10, MAP_OFFSET_Y + MAP_HEIGHT + 40).setDepth(100);

    this.drawWallHP();
    this.setupEvents();
  }

  private setupEvents(): void {
    eventBus.on('wall:damaged', (hp: unknown, maxHP: unknown) => {
      if (typeof hp !== 'number' || !Number.isFinite(hp)
        || typeof maxHP !== 'number' || !Number.isFinite(maxHP) || maxHP <= 0) return;
      const prevHP = this.wallHP;
      this.wallHP = hp;
      this.wallMaxHP = maxHP;
      this.drawWallHP();
      if (this.wallHP < prevHP) {
        this.wallHPText.setColor('#ff4444');
        this.scene.time.delayedCall(300, () => {
          this.wallHPText.setColor(retro.ink);
        });
      }
    });

    eventBus.on('wave:start', (wave: unknown) => {
      this.currentWave = wave as number;
      this.waveText.setText(`Ronda ${this.currentWave}/${this.totalWaves}`);
    });

    eventBus.on('resources:update', (gold: unknown, crystals: unknown) => {
      this.gold = gold as number;
      this.crystals = crystals as number;
      this.goldText.setText(`Oro ${this.gold.toLocaleString('es-ES')}`);
      this.crystalText.setText(`Gemas ${this.crystals.toLocaleString('es-ES')}`);
    });
  }

  setTotalWaves(total: number, upcomingWave: number = 1): void {
    this.totalWaves = total;
    this.currentWave = upcomingWave;
    this.waveText.setText(`Ronda ${upcomingWave}/${this.totalWaves}`);
  }

  setWaveEnemies(enemies: WaveEnemyCount[]): void {
    this.waveEnemyCounts = enemies;
    if (this.waveTooltip) {
      this.hideWaveTooltip();
      this.showWaveTooltip();
    }
  }

  onEnemyKilled(enemyId: string): void {
    const entry = this.waveEnemyCounts.find(e => e.enemyId === enemyId);
    if (entry && entry.alive > 0) {
      entry.alive--;
      if (this.waveTooltip) {
        this.hideWaveTooltip();
        this.showWaveTooltip();
      }
    }
  }

  private showWaveTooltip(): void {
    this.hideWaveTooltip();

    const alive = this.waveEnemyCounts.filter(e => e.alive > 0);
    if (alive.length === 0 && this.waveEnemyCounts.length === 0) return;

    this.waveTooltip = this.scene.add.container(0, 0).setDepth(210);

    const tooltipX = 8;
    const tooltipY = MAP_OFFSET_Y + 4;
    const rowH = 28;
    const tooltipW = 180;
    const padding = 6;

    const rows = alive.length > 0 ? alive : [{ enemyId: '', name: 'Sin enemigos', total: 0, alive: 0 }];
    const tooltipH = rows.length * rowH + padding * 2;

    const bg = this.scene.add.graphics();
    bg.fillStyle(0x111122, 0.95);
    bg.fillRect(tooltipX, tooltipY, tooltipW, tooltipH);
    bg.lineStyle(2, 0xffcc00);
    bg.strokeRect(tooltipX, tooltipY, tooltipW, tooltipH);
    this.waveTooltip.add(bg);

    rows.forEach((entry, i) => {
      const ry = tooltipY + padding + i * rowH;
      if (entry.enemyId) {
        const spriteKey = this.scene.textures.exists(entry.enemyId) ? entry.enemyId : 'character-placeholder';
        const sprite = this.scene.add.sprite(tooltipX + 16, ry + rowH / 2, spriteKey)
          .setScale(0.6).setDepth(211);
        if (this.scene.anims.exists(entry.enemyId + '_walk')) sprite.play(entry.enemyId + '_walk');
        this.waveTooltip!.add(sprite);

        const countColor = entry.alive <= 0 ? '#444444' : '#ffffff';
        const txt = this.scene.add.text(tooltipX + 34, ry + rowH / 2, `${entry.name} x${entry.alive}`, {
          fontSize: '13px', color: countColor, fontFamily: PIXEL_FONT,
        }).setOrigin(0, 0.5);
        this.waveTooltip!.add(txt);
      } else {
        const txt = this.scene.add.text(tooltipX + tooltipW / 2, ry + rowH / 2, entry.name, {
          fontSize: '13px', color: '#888888', fontFamily: PIXEL_FONT,
        }).setOrigin(0.5);
        this.waveTooltip!.add(txt);
      }
    });
  }

  private hideWaveTooltip(): void {
    if (this.waveTooltip) {
      this.waveTooltip.destroy();
      this.waveTooltip = null;
    }
  }

  showFormationButton(onPress: () => void): void {
    if (this.formationBtn) return;
    this.formationBtn = this.scene.add.text(GAME_WIDTH - 40, 50, '[F]', {
      fontSize: '16px', color: '#44ff44', fontFamily: PIXEL_FONT,
      backgroundColor: '#333333', padding: { x: 8, y: 4 },
    }).setInteractive().setDepth(100);
    this.formationBtn.on('pointerdown', onPress);
  }

  hideFormationButton(): void {
    if (this.formationBtn) {
      this.formationBtn.destroy();
      this.formationBtn = null;
    }
  }

  updateTimer(seconds: number): void {
    this.waveTimer = seconds;
    this.timerText.setText(seconds > 0 ? `Sig: ${Math.ceil(seconds)}s` : '');
  }

  updateCharacterPortraits(characters: { name: string; hp: number; maxHP: number; rarity: string }[]): void {
    this.characterPortraits.removeAll(true);
    characters.forEach((char, i) => {
      const x = i * 70;
      const bg = this.scene.add.graphics();
      bg.fillStyle(0x333333, 0.8);
      bg.fillRect(x, -30, 60, 28);

      const hpPct = char.hp / char.maxHP;
      const hpBar = this.scene.add.graphics();
      hpBar.fillStyle(hpPct > 0.3 ? 0x44cc44 : 0xff4444);
      hpBar.fillRect(x + 2, -10, 56 * hpPct, 6);

      const nameText = this.scene.add.text(x + 30, -25, char.name.slice(0, 6), {
        fontSize: '12px', color: '#ffffff', fontFamily: PIXEL_FONT,
      }).setOrigin(0.5, 0);
      this.characterPortraits.add([bg, hpBar, nameText]);
    });
  }

  private drawWallHP(): void {
    this.wallHPBar.clear();
    const barX = 144;
    const barWidth = 118;
    const percent = Phaser.Math.Clamp(this.wallHP / Math.max(1, this.wallMaxHP), 0, 1);

    this.wallHPBar.fillStyle(0x3e3e55);
    this.wallHPBar.fillRoundedRect(barX, 28, barWidth, 5, 2);
    const color = percent > 0.5 ? 0x44cc44 : percent > 0.2 ? 0xffaa00 : 0xff4444;
    this.wallHPBar.fillStyle(color);
    this.wallHPBar.fillRect(barX, 28, barWidth * percent, 5);
    this.wallHPText.setText(`Muralla ${this.wallHP}/${this.wallMaxHP}`);
  }

  hide(): void {
    this.container.setVisible(false);
    this.characterPortraits.setVisible(false);
    if (this.formationBtn) this.formationBtn.setVisible(false);
    this.hideWaveTooltip();
  }

  show(): void {
    this.container.setVisible(true);
    this.characterPortraits.setVisible(true);
    if (this.formationBtn) this.formationBtn.setVisible(true);
  }

  destroy(): void {
    this.container.destroy();
    this.characterPortraits.destroy();
    if (this.formationBtn) this.formationBtn.destroy();
  }
}

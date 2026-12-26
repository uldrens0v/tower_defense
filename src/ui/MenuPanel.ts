import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../core/Constants';
import { eventBus } from '../core/EventBus';
import { drawBackdrop, drawFrame, retro } from './RetroUI';

interface MenuButton {
  text: string;
  event: string;
  y: number;
  disabledCheck?: () => boolean;
}

export class MenuPanel {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private visible = false;
  private buttonElements: {
    bg: Phaser.GameObjects.Graphics;
    text: Phaser.GameObjects.Text;
    hit: Phaser.GameObjects.Rectangle;
    btn: MenuButton;
  }[] = [];

  // External state checks — set by GameScene
  hasTowers: () => boolean = () => false;
  isRoundActive: () => boolean = () => false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.container = scene.add.container(0, 0).setDepth(200).setVisible(false);
    this.buildPanel();

    // ESC to toggle
    scene.input.keyboard?.on('keydown-ESC', () => {
      if (this.visible) this.hide();
      else eventBus.emit('menu:escPressed');
    });
  }

  private buildPanel(): void {
    drawBackdrop(this.scene, this.container);

    const center = GAME_WIDTH / 2;
    const panelY = (GAME_HEIGHT - 390) / 2;
    const panel = this.scene.add.graphics();
    drawFrame(panel, center - 215, panelY, 430, 390, retro.jade);
    this.container.add(panel);

    const title = this.scene.add.text(center, panelY + 22, 'Puesto de mando', {
      fontSize: '29px', color: retro.ink, fontFamily: retro.ui, fontStyle: 'bold',
    }).setOrigin(0.5, 0);
    const subtitle = this.scene.add.text(center, panelY + 61, 'Prepara la defensa entre rondas', {
      fontSize: '13px', color: retro.muted, fontFamily: retro.code,
    }).setOrigin(0.5, 0);
    this.container.add([title, subtitle]);

    // Buttons
    const buttons: MenuButton[] = [
      { text: 'Entrar al calabozo', event: 'menu:dungeon', y: panelY + 100, disabledCheck: () => this.isRoundActive() },
      { text: 'Mejorar torres', event: 'menu:upgrade_towers', y: panelY + 154, disabledCheck: () => !this.hasTowers() },
      { text: 'Colección', event: 'menu:collection', y: panelY + 208 },
      { text: 'Continuar', event: 'menu:continue', y: panelY + 300 },
    ];

    for (const btn of buttons) {
      const btnBg = this.scene.add.graphics();
      this.container.add(btnBg);

      const btnText = this.scene.add.text(GAME_WIDTH / 2, btn.y + 20, btn.text, {
        fontSize: '16px', color: retro.ink, fontFamily: retro.ui, fontStyle: 'bold',
      }).setOrigin(0.5);
      this.container.add(btnText);

      const hit = this.scene.add.rectangle(GAME_WIDTH / 2, btn.y + 20, 320, 40)
        .setInteractive({ useHandCursor: true }).setAlpha(0.01);

      hit.on('pointerover', () => {
        const disabled = btn.disabledCheck?.() ?? false;
        if (disabled) return;
        btnBg.clear();
        drawFrame(btnBg, center - 160, btn.y, 320, 40, retro.jade, retro.hover);
        btnText.setColor('#ffffff');
      });
      hit.on('pointerout', () => {
        this.paintButton(btnBg, btnText, btn);
      });
      hit.on('pointerdown', () => {
        const disabled = btn.disabledCheck?.() ?? false;
        if (disabled) return;

        if (btn.event === 'menu:continue') {
          this.hide(); // emits game:resume
        } else {
          // Hide panel without resuming — submenu handles resume on close
          this.visible = false;
          this.container.setVisible(false);
        }
        eventBus.emit(btn.event);
      });
      this.container.add(hit);

      this.buttonElements.push({ bg: btnBg, text: btnText, hit, btn });
    }
  }

  private paintButton(bg: Phaser.GameObjects.Graphics, text: Phaser.GameObjects.Text, button: MenuButton): void {
    const disabled = button.disabledCheck?.() ?? false;
    const primary = button.event === 'menu:continue';
    bg.clear();
    drawFrame(bg, GAME_WIDTH / 2 - 160, button.y, 320, 40,
      primary ? retro.jade : retro.line, disabled ? retro.panel : retro.button);
    text.setColor(disabled ? '#9aaba9' : retro.ink);
  }

  private refreshButtons(): void {
    for (const { bg, text, btn } of this.buttonElements) this.paintButton(bg, text, btn);
  }

  show(): void {
    this.visible = true;
    this.refreshButtons();
    this.container.setVisible(true);
    eventBus.emit('game:pause');
  }

  hide(): void {
    this.visible = false;
    this.container.setVisible(false);
    eventBus.emit('game:resume');
  }

  isVisible(): boolean {
    return this.visible;
  }

  destroy(): void {
    this.container.destroy();
  }
}

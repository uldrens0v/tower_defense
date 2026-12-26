import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, IS_MOBILE } from '../core/Constants';
import { eventBus } from '../core/EventBus';
import type { BaseStats, CharacterData, CharacterInstance } from '../entities/characters/CharacterData';
import { RARITY_CONFIG, type RarityTier } from '../systems/rng/RaritySystem';
import { addRetroButton, drawBackdrop, drawFrame, retro } from './RetroUI';

type SheetTab = 'Atributos' | 'Habilidades' | 'Equipo';
type UltimateCharge = { charge: number; cooldown: number; active: boolean };

const rarityOrder: RarityTier[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'unique'];
const types = { ground: 'Tierra', aerial: 'Aéreo', support: 'Apoyo', commander: 'Comandante' };
const attributes: [keyof BaseStats, string][] = [
  ['hp', 'Vida'], ['attack', 'Ataque'], ['defense', 'Defensa'],
  ['attackSpeed', 'Vel. de ataque'], ['range', 'Alcance'], ['moveSpeed', 'Movimiento'],
];

export class CollectionUI {
  private readonly scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private detailContainer: Phaser.GameObjects.Container | null = null;
  private ultimateProgress = new Map<string, number>();
  private ownedInstances = new Map<string, CharacterInstance>();
  private ultimateCharges = new Map<string, UltimateCharge>();
  private readonly listWidth = IS_MOBILE ? 364 : 446;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.container = scene.add.container(0, 0).setDepth(260).setVisible(false);
    this.scene.input.keyboard?.on('keydown-ESC', this.closeIfVisible, this);
  }

  show(
    allCharacters: CharacterData[], ownedIds: Set<string>, ultimateProgress: Map<string, number>,
    ownedInstances?: Map<string, CharacterInstance>, ultimateCharges?: Map<string, UltimateCharge>,
  ): void {
    this.container.removeAll(true);
    this.detailContainer?.destroy();
    this.detailContainer = null;
    this.ultimateProgress = ultimateProgress;
    this.ownedInstances = ownedInstances ?? new Map();
    this.ultimateCharges = ultimateCharges ?? new Map();
    drawBackdrop(this.scene, this.container);

    const listX = 22;
    const title = this.scene.add.text(listX, 15, 'Colección', {
      fontSize: '28px', color: retro.ink, fontFamily: retro.ui, fontStyle: 'bold',
    });
    const ownedCount = allCharacters.filter(char => ownedIds.has(char.id)).length;
    const summary = this.scene.add.text(GAME_WIDTH - 22, 27, `${ownedCount}/${allCharacters.length} desbloqueados`, {
      fontSize: '15px', color: retro.muted, fontFamily: retro.code,
    }).setOrigin(1, 0);
    this.container.add([title, summary]);

    const sorted = [...allCharacters].sort((a, b) => rarityOrder.indexOf(a.rarity) - rarityOrder.indexOf(b.rarity));
    const gap = 6;
    const columns = 3;
    const cardW = (this.listWidth - gap * (columns - 1)) / columns;
    const cardH = Math.min(51, Math.floor((GAME_HEIGHT - 129) / Math.ceil(sorted.length / columns)) - gap);

    sorted.forEach((char, index) => {
      const owned = ownedIds.has(char.id);
      const rarity = RARITY_CONFIG[char.rarity];
      const x = listX + index % columns * (cardW + gap);
      const y = 63 + Math.floor(index / columns) * (cardH + gap);
      const frame = this.scene.add.graphics();
      const paint = (active: boolean) => {
        frame.clear();
        drawFrame(frame, x, y, cardW, cardH, owned ? rarity.color : retro.line, active ? retro.hover : retro.panel);
      };
      paint(false);
      this.container.add(frame);
      const spriteKey = this.scene.textures.exists(char.id) ? char.id : 'character-placeholder';
      const portrait = this.scene.add.sprite(x + 16, y + cardH / 2, spriteKey).setScale(0.65).setAlpha(owned ? 1 : 0.25);
      const name = this.scene.add.text(x + 32, y + 9, owned ? char.name : 'Sin descubrir', {
        fontSize: IS_MOBILE ? '11px' : '13px', color: retro.ink, fontFamily: retro.ui, fontStyle: 'bold',
      });
      if (name.width > cardW - 35) name.setFontSize(Math.max(9, Math.floor(Number.parseFloat(String(name.style.fontSize)) * (cardW - 35) / name.width)));
      const meta = this.scene.add.text(x + 32, y + cardH - 16, rarity.label, {
        fontSize: '10px', color: retro.muted, fontFamily: retro.code,
      });
      this.container.add([portrait, name, meta]);

      if (!owned) return;
      const hit = this.scene.add.rectangle(x + cardW / 2, y + cardH / 2, cardW, cardH)
        .setAlpha(0.01).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => this.showDetail(char));
      hit.on('pointerover', () => paint(true));
      hit.on('pointerout', () => paint(false));
      this.container.add(hit);
    });

    addRetroButton(this.scene, this.container, GAME_WIDTH / 2, GAME_HEIGHT - 30, 180, 'Volver', () => this.hide());
    this.container.setVisible(true);

    const first = sorted.find(char => ownedIds.has(char.id));
    if (first) this.showDetail(first);
  }

  private showDetail(char: CharacterData, tab: SheetTab = 'Atributos'): void {
    this.detailContainer?.destroy();
    const sheet = this.scene.add.container(0, 0).setDepth(261);
    this.detailContainer = sheet;

    const x = this.listWidth + 36;
    const width = GAME_WIDTH - x - 22;
    const rarity = RARITY_CONFIG[char.rarity];
    const instance = this.ownedInstances.get(char.id);
    const frame = this.scene.add.graphics();
    drawFrame(frame, x, 63, width, GAME_HEIGHT - 121, rarity.color);
    sheet.add(frame);

    const spriteKey = this.scene.textures.exists(char.id) ? char.id : 'character-placeholder';
    sheet.add(this.scene.add.sprite(x + 39, 101, spriteKey).setScale(1.6));
    this.addLine(sheet, x + 72, 81, char.name, '22px', retro.ink, width - 94);
    this.addLine(sheet, x + 72, 111, `${rarity.label} / ${types[char.type]} / ×${rarity.statMultiplier}`, '13px', retro.muted);

    const tabs: SheetTab[] = ['Atributos', 'Habilidades', 'Equipo'];
    const tabWidth = Math.min(134, (width - 52) / tabs.length);
    tabs.forEach((choice, index) => {
      addRetroButton(this.scene, sheet, x + 20 + tabWidth / 2 + index * (tabWidth + 6), 155, tabWidth, choice,
        () => this.showDetail(char, choice), choice === tab);
    });

    const left = x + 20;
    const area = width - 40;
    switch (tab) {
      case 'Atributos':
        this.drawAttributes(sheet, left, area, char, instance);
        break;
      case 'Habilidades':
        this.drawSkills(sheet, left, area, char);
        break;
      case 'Equipo':
        this.drawEquipment(sheet, left, area, char, instance);
        break;
    }
  }

  private drawAttributes(
    sheet: Phaser.GameObjects.Container, x: number, width: number, char: CharacterData, instance?: CharacterInstance,
  ): void {
    const stats = instance?.getFinalStats() ?? char.baseStats;
    if (instance) {
      const xp = instance.level < char.maxLevel ? `  /  XP ${instance.currentXP} de ${instance.xpToNextLevel()}` : '';
      this.addLine(sheet, x, 194, `Nivel ${instance.level} de ${char.maxLevel}${xp}`, '15px', '#88ee77');
    }
    const panels = this.scene.add.graphics();
    const tile = (width - 16) / 3;
    sheet.add(panels);
    attributes.forEach(([key, label], index) => {
      const columnX = x + index % 3 * (tile + 8);
      const y = 228 + Math.floor(index / 3) * 74;
      drawFrame(panels, columnX, y, tile, 65);
      this.addLine(sheet, columnX + 10, y + 6, label, '13px', retro.muted);
      this.addLine(sheet, columnX + 10, y + 23, stats[key].toLocaleString('es-ES'), '22px', retro.ink);
      this.addLine(sheet, columnX + 10, y + 47, `+${char.statGrowthPerLevel[key]} por nivel`, '10px', '#88ee77');
    });
  }

  private drawSkills(sheet: Phaser.GameObjects.Container, x: number, width: number, char: CharacterData): void {
    let y = 197;
    if (char.passiveSkill) {
      this.addLine(sheet, x, y, `Pasiva / ${char.passiveSkill.name}`, '16px', '#88ee77', width);
      const description = this.addLine(sheet, x, y + 25, char.passiveSkill.description, '14px', retro.ink, width);
      y = description.y + description.height + 16;
    }
    if (char.ultimateSkill) {
      const ult = char.ultimateSkill;
      const title = this.addLine(sheet, x, y, `Definitiva / ${ult.name}`, '16px', '#ffcc00', width);
      const desc = this.addLine(sheet, x, title.y + title.height + 5, ult.description, '14px', retro.ink, width);
      const details = this.addLine(sheet, x, desc.y + desc.height + 8,
        `Daño ${ult.damage} / Radio ${ult.aoeRadius} / ${ult.cooldown}s / Nivel ${ult.minLevel}`, '13px', retro.muted, width);
      const charge = this.ultimateCharges.get(char.id);
      if (charge) {
        this.addLine(sheet, x, details.y + details.height + 10, charge.active ? 'Definitiva activa'
          : `Carga ${Math.floor(charge.charge)} de ${charge.cooldown}s`, '14px', '#88ee77', width);
      }
    }
    if (!char.passiveSkill && !char.ultimateSkill) {
      this.addLine(sheet, x, y, 'Este personaje solo usa su ataque básico.', '15px', retro.muted, width);
    }
  }

  private drawEquipment(
    sheet: Phaser.GameObjects.Container, x: number, width: number, char: CharacterData, instance?: CharacterInstance,
  ): void {
    let y = 197;
    if (char.requiredEquipment.length) {
      const progress = this.ultimateProgress.get(char.id) ?? 0;
      const needed = this.addLine(sheet, x, y, `Equipo para la definitiva: ${Math.floor(progress * 100)} %`, '16px', '#ffcc00', width);
      const required = this.addLine(sheet, x, needed.y + needed.height + 5, char.requiredEquipment.join(' / '), '13px', retro.muted, width);
      y = required.y + required.height + 16;
    }
    const equipment = instance?.equipment ?? [];
    const detail = equipment.length
      ? equipment.map(item => `${item.itemId} / ${item.buffActive ? 'Activo' : 'Inactivo'}`).join('\n')
      : 'Sin objetos equipados';
    this.addLine(sheet, x, y, detail, '14px', retro.ink, width);
  }

  private addLine(
    parent: Phaser.GameObjects.Container, x: number, y: number, value: string, size: string,
    color: string, width?: number,
  ): Phaser.GameObjects.Text {
    const line = this.scene.add.text(x, y, value, {
      fontSize: size, color, fontFamily: retro.ui, wordWrap: width ? { width } : undefined,
    });
    parent.add(line);
    return line;
  }

  private closeIfVisible(): void {
    if (this.container.visible) this.hide();
  }

  hide(): void {
    this.container.setVisible(false);
    this.detailContainer?.destroy();
    this.detailContainer = null;
    eventBus.emit('collection:closed');
  }

  destroy(): void {
    this.scene.input.keyboard?.off('keydown-ESC', this.closeIfVisible, this);
    this.container.destroy();
    this.detailContainer?.destroy();
  }
}

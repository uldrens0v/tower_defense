import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from '../core/Constants';
import { eventBus } from '../core/EventBus';
import type { DungeonData, DungeonRoom, RoomType } from '../systems/dungeon/DungeonGenerator';
import { addRetroButton, drawBackdrop, drawFrame, retro } from './RetroUI';

const roomTypes: Record<RoomType, { label: string; glyph: string; color: number }> = {
  combat: { label: 'Combate', glyph: '⚔', color: 0xcc4444 },
  chest: { label: 'Cofre', glyph: '📦', color: 0xffcc00 },
  elite: { label: 'Élite', glyph: '💀', color: 0xaa44ff },
  boss: { label: 'Jefe', glyph: '👹', color: 0xff2222 },
  rest: { label: 'Descanso', glyph: '🏕', color: 0x44cc44 },
};

export class DungeonUI {
  private readonly scene: Phaser.Scene;
  private readonly readVitals: () => { hp: number; maxHP: number; gold: number };
  private container: Phaser.GameObjects.Container;
  dungeonData: DungeonData | null = null;
  private vitals: Phaser.GameObjects.Text | null = null;
  private mapX = 0;
  private mapY = 0;
  private scale = 1;

  constructor(
    scene: Phaser.Scene,
    readVitals: () => { hp: number; maxHP: number; gold: number },
  ) {
    this.scene = scene;
    this.readVitals = readVitals;
    this.container = scene.add.container(0, 0).setDepth(260).setVisible(false);
  }

  show(dungeon: DungeonData): void {
    this.dungeonData = dungeon;
    this.render(dungeon);
  }

  refreshVitals(): void {
    if (!this.vitals?.active) return;
    const { hp, maxHP, gold } = this.readVitals();
    this.vitals.setText(`Muralla ${hp}/${maxHP}    Oro ${gold.toLocaleString('es-ES')}`);
  }

  private render(dungeon: DungeonData): void {
    this.container.removeAll(true);
    drawBackdrop(this.scene, this.container);

    const inset = 24;
    const width = GAME_WIDTH - 2 * inset;
    const mapWidth = Math.round(width * 0.68);
    const mapHeight = GAME_HEIGHT - 146;
    const mapTop = 67;
    const sideX = inset + mapWidth + 12;
    const sideWidth = GAME_WIDTH - sideX - inset;
    const panels = this.scene.add.graphics();
    drawFrame(panels, inset, mapTop, mapWidth, mapHeight, retro.amber, 0x111122);
    drawFrame(panels, sideX, mapTop, sideWidth, mapHeight);
    this.container.add(panels);

    const title = this.scene.add.text(inset, 18, 'Calabozo', {
      fontSize: '28px', color: '#ffcc00', fontFamily: retro.ui, fontStyle: 'bold',
    });
    this.vitals = this.scene.add.text(GAME_WIDTH - inset, 29, '', {
      fontSize: '16px', color: '#ffcc00', fontFamily: retro.code,
    }).setOrigin(1, 0);
    this.container.add([title, this.vitals]);
    this.refreshVitals();

    const cleared = dungeon.rooms.filter(room => room.cleared).length;
    const sidebarTitle = this.scene.add.text(sideX + 16, mapTop + 17, 'Salas del calabozo', {
      fontSize: '18px', color: retro.ink, fontFamily: retro.ui, fontStyle: 'bold',
    });
    const status = this.scene.add.text(sideX + 16, mapTop + 47, `${cleared} de ${dungeon.rooms.length} exploradas\nDificultad ${dungeon.difficulty}`, {
      fontSize: '14px', color: retro.muted, fontFamily: retro.code, lineSpacing: 4,
    });
    this.container.add([sidebarTitle, status]);

    Object.values(roomTypes).forEach(({ label, glyph, color }, index) => {
      const row = mapTop + 110 + index * 36;
      panels.fillStyle(color);
      panels.fillRect(sideX + 16, row + 3, 5, 18);
      const symbol = this.scene.add.text(sideX + 39, row + 12, glyph, {
        fontSize: '17px', color: retro.ink, fontFamily: retro.code,
      }).setOrigin(0.5);
      const text = this.scene.add.text(sideX + 59, row + 12, label, {
        fontSize: '16px', color: retro.ink, fontFamily: retro.ui,
      }).setOrigin(0, 0.5);
      this.container.add([symbol, text]);
    });

    const maxX = Math.max(1, ...dungeon.rooms.map(room => room.x + room.width));
    const maxY = Math.max(1, ...dungeon.rooms.map(room => room.y + room.height));
    this.scale = Math.min((mapWidth - 30) / maxX, (mapHeight - 30) / maxY);
    this.mapX = inset + (mapWidth - maxX * this.scale) / 2;
    this.mapY = mapTop + (mapHeight - maxY * this.scale) / 2;

    const paths = this.scene.add.graphics();
    for (const room of dungeon.rooms) {
      for (const connectionId of room.connections) {
        const adjacent = dungeon.rooms[connectionId];
        if (!adjacent || adjacent.id <= room.id) continue;
        const cleared = room.cleared && adjacent.cleared;
        paths.lineStyle(3, cleared ? 0x44aa44 : room.cleared || adjacent.cleared ? 0x888888 : 0x444444);
        paths.lineBetween(
          this.mapX + (room.x + room.width / 2) * this.scale,
          this.mapY + (room.y + room.height / 2) * this.scale,
          this.mapX + (adjacent.x + adjacent.width / 2) * this.scale,
          this.mapY + (adjacent.y + adjacent.height / 2) * this.scale,
        );
      }
    }
    this.container.add(paths);
    dungeon.rooms.forEach(room => this.drawRoom(room, dungeon));

    addRetroButton(this.scene, this.container, GAME_WIDTH / 2, GAME_HEIGHT - 39, 200, 'Volver', () => this.hide());
    this.container.setVisible(true);
  }

  private drawRoom(room: DungeonRoom, dungeon: DungeonData): void {
    const x = this.mapX + room.x * this.scale;
    const y = this.mapY + room.y * this.scale;
    const w = room.width * this.scale;
    const h = room.height * this.scale;
    const kind = roomTypes[room.type];
    const available = !room.cleared && (room.id === 0 || room.connections.some(id => dungeon.rooms[id]?.cleared));
    const plate = this.scene.add.graphics();
    const paint = (hovered: boolean) => {
      plate.clear();
      plate.fillStyle(room.cleared ? 0x333333 : kind.color, room.cleared ? 0.56 : hovered ? 1 : available ? 0.79 : 0.23);
      plate.fillRect(x, y, w, h);
      const border = hovered ? 0xffff44 : room.cleared ? 0x44aa44 : available ? 0xffffff : kind.color;
      plate.lineStyle(available ? 2 : 1, border, available ? 0.94 : 0.58);
      plate.strokeRect(x, y, w, h);
      if (available) {
        plate.fillStyle(0xffffff, 0.35);
        plate.fillRect(x + 3, y + 4, Math.min(16, w - 6), 2);
      }
    };
    paint(false);
    const showCaption = w >= 58 && h >= 38;
    const iconSize = Math.max(12, Math.min(24, Math.floor(Math.min(w, h) * (showCaption ? 0.46 : 0.65))));
    const badge = this.scene.add.graphics();
    badge.fillStyle(0x111122, available ? 0.87 : 0.72);
    const iconY = y + h / 2 - (showCaption ? 7 : 0);
    const badgeSize = Math.min(iconSize + 6, w - 4, h - 4);
    badge.fillRect(x + w / 2 - badgeSize / 2, iconY - badgeSize / 2, badgeSize, badgeSize);
    const icon = this.scene.add.text(x + w / 2, iconY, kind.glyph, {
      fontSize: `${iconSize}px`, color: retro.ink, fontFamily: retro.code,
    }).setOrigin(0.5).setAlpha(room.cleared ? 0.58 : available ? 1 : 0.85);
    this.container.add([plate, badge, icon]);

    if (showCaption) {
      const caption = this.scene.add.text(x + w / 2, y + h / 2 + 11,
        room.cleared ? 'Limpia' : kind.label, {
          fontSize: '11px', color: retro.ink, fontFamily: retro.code,
          backgroundColor: '#111122', padding: {x: 4, y: 1},
        }).setOrigin(0.5);
      this.container.add(caption);
    }

    if (!available) return;
    const hit = this.scene.add.rectangle(x + w / 2, y + h / 2, w, h)
      .setAlpha(0.01).setInteractive({ useHandCursor: true });
    hit.on('pointerover', () => paint(true));
    hit.on('pointerout', () => paint(false));
    hit.on('pointerdown', () => {
      eventBus.emit('dungeon:enterRoom', room);
      this.scene.time.delayedCall(100, () => {
        if (this.container.visible) this.render(dungeon);
      });
    });
    this.container.add(hit);
  }

  hide(): void {
    this.container.setVisible(false);
    eventBus.emit('dungeon:exit');
  }

  isVisible(): boolean {
    return this.container.visible;
  }

  destroy(): void {
    this.container.destroy();
  }
}

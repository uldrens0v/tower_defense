import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, IS_MOBILE, PIXEL_FONT } from '../core/Constants';
import { drawBackdrop, drawFrame, retro } from './RetroUI';
import { paintChestNumbers } from './ChestNumbers';

// ── Random phrases for boss typing challenge ──
const PHRASES: string[] = [
  'En un lugar de la Mancha',
  'Caminante no hay camino',
  'La vida es sueno',
  'Poderoso caballero',
  'Verde que te quiero verde',
  'Ladran luego cabalgamos',
  'Mas vale mana que fuerza',
  'Cada uno es hijo de sus obras',
  'El valor esta en el corazon',
  'Quien busca el peligro perece',
];

// ── Detect touch device ──
function isTouchDevice(): boolean {
  return IS_MOBILE;
}

// ── Math Expression Generator ──
const R = () => Math.random();
const RI = (min: number, max: number) => Math.floor(R() * (max - min + 1)) + min;

function buildExpr(depth: number, difficulty: number): [string, number] {
  if (depth <= 0 || (depth === 1 && R() < 0.5)) {
    const maxN = Math.min(8 + difficulty * 4, 50);
    const n = RI(2, maxN);
    return [String(n), n];
  }

  if (difficulty >= 3 && R() < 0.25) {
    const base = RI(2, Math.min(5 + difficulty, 12));
    const exp = RI(2, 3);
    const val = Math.pow(base, exp);
    return [`${base}^${exp}`, val];
  }

  const ops = ['+', '-', '*'];
  if (R() < 0.3) ops.push('/');

  const op = ops[RI(0, ops.length - 1)];
  const [lExpr, lVal] = buildExpr(depth - 1, difficulty);
  let [rExpr, rVal] = buildExpr(depth - 1, difficulty);

  if (op === '/') {
    if (lVal === 0 || rVal === 0) return [lExpr, lVal];
    const divisors: number[] = [];
    const absL = Math.abs(lVal);
    for (let d = 2; d <= Math.min(absL, 20); d++) {
      if (absL % d === 0) divisors.push(d);
    }
    if (divisors.length === 0) return [lExpr, lVal];
    rVal = divisors[RI(0, divisors.length - 1)];
    rExpr = String(rVal);
  }

  let val: number;
  switch (op) {
    case '+': val = lVal + rVal; break;
    case '-': val = lVal - rVal; break;
    case '*': val = lVal * rVal; break;
    case '/': val = lVal / rVal; break;
    default: val = lVal + rVal;
  }

  return [`(${lExpr} ${op} ${rExpr})`, val];
}

function generateMathChallenge(difficulty: number): { expression: string; answer: number } {
  const depth = Math.min(2 + Math.floor(difficulty / 2), 5);

  for (let attempt = 0; attempt < 100; attempt++) {
    const [expr, val] = buildExpr(depth, difficulty);
    if (Number.isFinite(val) && Number.isInteger(val) && Math.abs(val) <= 5000 && expr.length >= 5) {
      return { expression: expr.startsWith('(') ? expr.slice(1, -1) : expr, answer: val };
    }
  }

  const a = RI(10, 30);
  const b = RI(2, 8);
  const c = RI(3, 12);
  return { expression: `${a} * ${b} - ${c}`, answer: a * b - c };
}

// ── Helper: create a virtual button ──
function addVirtualKey(
  scene: Phaser.Scene,
  container: Phaser.GameObjects.Container,
  x: number, y: number, w: number, h: number,
  label: string, onPress: () => void,
  color = retro.button, textColor = retro.ink, fontSize = '14px', chestDigit = false,
): void {
  const bg = scene.add.graphics();
  const paint = (active: boolean) => {
    bg.clear();
    drawFrame(bg, x, y, w, h, active ? retro.jade : retro.line, active ? retro.hover : color);
  };
  paint(false);
  const text = chestDigit ? scene.add.graphics() : scene.add.text(x + w / 2, y + h / 2, label, {
    fontSize, color: textColor, fontFamily: retro.code,
  }).setOrigin(0.5);
  if (text instanceof Phaser.GameObjects.Graphics) paintChestNumbers(text, label, x + w / 2, y + h / 2, w - 8, 2);
  const hit = scene.add.rectangle(x + w / 2, y + h / 2, w, h)
    .setInteractive({ useHandCursor: true }).setAlpha(0.01);
  hit.on('pointerdown', () => {
    paint(true);
    onPress();
  });
  hit.on('pointerup', () => paint(false));
  hit.on('pointerout', () => paint(false));
  container.add([bg, text, hit]);
}

// ══════════════════════════════════════════
// MATH CHALLENGE (Chest rooms)
// ══════════════════════════════════════════
export class MathChallenge {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private inputText = '';
  private inputDisplay: Phaser.GameObjects.Graphics;
  private onComplete: (success: boolean, challenge: MathChallenge) => void;
  private answer: number;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;

  constructor(scene: Phaser.Scene, difficulty: number, onComplete: (success: boolean, challenge: MathChallenge) => void) {
    this.scene = scene;
    this.onComplete = onComplete;
    this.container = scene.add.container(0, 0).setDepth(400);

    const { expression, answer } = generateMathChallenge(difficulty);
    this.answer = answer;

    const touch = isTouchDevice();
    const panelW = Math.min(640, GAME_WIDTH - 40);
    const panelH = touch ? 380 : 280;
    const px = (GAME_WIDTH - panelW) / 2;
    const py = (GAME_HEIGHT - panelH) / 2;

    // Overlay
    drawBackdrop(scene, this.container);

    // Panel
    const panel = scene.add.graphics();
    drawFrame(panel, px, py, panelW, panelH, 0xffcc00);
    this.container.add(panel);

    // Title
    const title = scene.add.text(GAME_WIDTH / 2, py + 12, 'Cofre sellado', {
      fontSize: '16px', color: '#ffcc00', fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(title);

    // Instructions
    const inst = scene.add.text(GAME_WIDTH / 2, py + 34, 'Resuelve la operación para abrirlo', {
      fontSize: '14px', color: retro.muted, fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(inst);

    const operation = scene.add.graphics();
    paintChestNumbers(operation, expression, GAME_WIDTH / 2, py + 72, panelW - 44, 3, true);
    this.container.add(operation);

    // Input box
    const inputBg = scene.add.graphics();
    inputBg.fillStyle(retro.button, 1);
    inputBg.fillRect(px + 100, py + 95, panelW - 200, 35);
    inputBg.lineStyle(2, retro.line);
    inputBg.strokeRect(px + 100, py + 95, panelW - 200, 35);
    this.container.add(inputBg);

    this.inputDisplay = scene.add.graphics().setPosition(GAME_WIDTH / 2, py + 112);
    this.container.add(this.inputDisplay);
    this.updateDisplay();

    // Warning
    const warning = scene.add.text(GAME_WIDTH / 2, py + 136, 'Si fallas, la muralla pierde 10 HP', {
      fontSize: '12px', color: '#ff6644', fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(warning);

    if (touch) {
      // Virtual numpad
      const numKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '0', '.'];
      const kw = 54, kh = 43, gap = 6;
      const gridW = 4 * kw + 3 * gap;
      const kx0 = GAME_WIDTH / 2 - gridW / 2;
      const ky0 = py + 155;

      numKeys.forEach((key, i) => {
        const col = i % 4;
        const row = Math.floor(i / 4);
        addVirtualKey(scene, this.container,
          kx0 + col * (kw + gap), ky0 + row * (kh + gap), kw, kh,
          key, () => this.onVirtualKey(key), retro.button, '#ffffff', '14px', true);
      });

      // Backspace and Enter buttons
      const actionY = ky0 + 3 * (kh + gap);
      addVirtualKey(scene, this.container,
        kx0, actionY, (gridW - gap) / 2, kh,
        '⌫', () => this.onVirtualKey('Backspace'), 0x553333, '#ff8888', '14px');
      addVirtualKey(scene, this.container,
        kx0 + (gridW + gap) / 2, actionY, (gridW - gap) / 2, kh,
        'OK ✓', () => this.onVirtualKey('Enter'), 0x335533, '#88ff88', '14px');
    } else {
      const hint = scene.add.text(GAME_WIDTH / 2, py + 155, 'Escribe el resultado y pulsa Intro', {
        fontSize: '13px', color: retro.muted, fontFamily: PIXEL_FONT,
      }).setOrigin(0.5, 0);
      this.container.add(hint);
    }

    // Keyboard input (works on both, but essential for desktop)
    this.keyHandler = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        this.submit();
      } else if (event.key === 'Backspace') {
        this.inputText = this.inputText.slice(0, -1);
        this.updateDisplay();
      } else if (event.key === 'Escape') {
        this.removeKeyHandler();
        this.onComplete(false, this);
      } else if (/^[0-9\-.]$/.test(event.key) && this.inputText.length < 10) {
        this.inputText += event.key;
        this.updateDisplay();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  private onVirtualKey(key: string): void {
    if (key === 'Enter') {
      this.submit();
    } else if (key === 'Backspace') {
      this.inputText = this.inputText.slice(0, -1);
      this.updateDisplay();
    } else if (this.inputText.length < 10) {
      this.inputText += key;
      this.updateDisplay();
    }
  }

  private updateDisplay(): void {
    paintChestNumbers(this.inputDisplay, this.inputText + '|', 0, 0, 300, 3);
  }

  private submit(): void {
    const userAnswer = parseFloat(this.inputText);
    const success = !isNaN(userAnswer) && Math.abs(userAnswer - this.answer) < 0.01;

    this.removeKeyHandler();

    this.container.removeAll(true);

    drawBackdrop(this.scene, this.container);

    const flash = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20,
      success ? '¡Correcto!' : 'La respuesta era', {
        fontSize: '16px', color: success ? '#88ee77' : '#ff7777', fontFamily: PIXEL_FONT,
      }).setOrigin(0.5).setDepth(401);
    this.container.add(flash);
    if (!success) {
      const solution = this.scene.add.graphics().setDepth(401);
      paintChestNumbers(solution, String(this.answer), GAME_WIDTH / 2, GAME_HEIGHT / 2 + 11, 280, 3);
      this.container.add(solution);
    }

    this.scene.time.delayedCall(800, () => {
      this.onComplete(success, this);
    });
  }

  showResult(title: string, lines: string[], autoCloseMs = 2000): void {
    this.container.removeAll(true);

    drawBackdrop(this.scene, this.container);

    const text = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, `${title}\n\n${lines.join('\n')}`, {
      fontSize: '14px', color: '#ffcc00', fontFamily: PIXEL_FONT,
      backgroundColor: '#000000cc', padding: { x: 25, y: 18 },
      align: 'center',
    }).setOrigin(0.5).setDepth(401);
    this.container.add(text);

    this.scene.time.delayedCall(autoCloseMs, () => this.destroy());
  }

  private removeKeyHandler(): void {
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
  }

  destroy(): void {
    this.removeKeyHandler();
    this.container.destroy();
  }
}

// ══════════════════════════════════════════
// TYPING CHALLENGE (Boss rooms)
// ══════════════════════════════════════════
export class TypingChallenge {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private targetPhrase: string;
  private typedText = '';
  private charTexts: Phaser.GameObjects.Text[] = [];
  private timerText!: Phaser.GameObjects.Text;
  private timeLeft: number;
  private timerEvent: Phaser.Time.TimerEvent | null = null;
  private onComplete: (success: boolean, challenge: TypingChallenge) => void;
  private keyHandler: ((event: KeyboardEvent) => void) | null = null;
  private finished = false;

  constructor(scene: Phaser.Scene, onComplete: (success: boolean, challenge: TypingChallenge) => void) {
    this.scene = scene;
    this.onComplete = onComplete;
    this.container = scene.add.container(0, 0).setDepth(400);

    const touch = isTouchDevice();
    // Shorter phrases for touch, more time
    this.targetPhrase = PHRASES[Math.floor(Math.random() * PHRASES.length)];
    this.timeLeft = touch ? 20 : 10;

    // Overlay
    drawBackdrop(scene, this.container);

    // Panel
    const panelW = Math.min(GAME_WIDTH - 48, 810);
    const panelH = touch ? Math.min(GAME_HEIGHT - 32, 424) : 282;
    const px = (GAME_WIDTH - panelW) / 2;
    const py = (GAME_HEIGHT - panelH) / 2;

    const panel = scene.add.graphics();
    drawFrame(panel, px, py, panelW, panelH, 0xff4444);
    this.container.add(panel);

    // Title
    const title = scene.add.text(GAME_WIDTH / 2, py + 8, 'Duelo contra el jefe', {
      fontSize: '16px', color: '#ff7777', fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(title);

    // Timer
    this.timerText = scene.add.text(GAME_WIDTH / 2, py + 30, `${this.timeLeft.toFixed(1)}s`, {
      fontSize: '20px', color: '#ff8844', fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(this.timerText);

    // Target phrase
    const phraseY = py + 60;
    const fontSize = touch ? 14 : 16;

    const phraseBg = scene.add.graphics();
    phraseBg.fillStyle(retro.backdrop, 0.9);
    phraseBg.fillRect(px + 10, phraseY - 5, panelW - 20, 26);
    this.container.add(phraseBg);

    const phrase = [...this.targetPhrase].map(character => scene.add.text(0, phraseY, character, {
      fontSize: `${fontSize}px`, color: retro.muted, fontFamily: PIXEL_FONT,
    }));
    const totalWidth = phrase.reduce((sum, character) => sum + character.width + 1, 0) - 1;
    let charX = (GAME_WIDTH - totalWidth) / 2;
    for (const character of phrase) {
      character.setX(charX);
      charX += character.width + 1;
    }
    this.charTexts.push(...phrase);
    this.container.add(phrase);

    if (touch) {
      // Virtual QWERTY keyboard
      const rows = [
        'qwertyuiop',
        'asdfghjkl',
        'zxcvbnm',
      ];
      const kw = 49, kh = 44, gap = 5;
      const kbY = py + 100;

      rows.forEach((row, ri) => {
        const rowW = row.length * (kw + gap) - gap;
        const rx = GAME_WIDTH / 2 - rowW / 2;
        const ry = kbY + ri * (kh + gap);
        for (let ci = 0; ci < row.length; ci++) {
          const ch = row[ci];
          addVirtualKey(scene, this.container,
            rx + ci * (kw + gap), ry, kw, kh,
            ch, () => this.onVirtualKey(ch), retro.button, '#ffffff', '12px');
        }
      });

      // Space, backspace row
      const lastRowY = kbY + 3 * (kh + gap);
      const spaceW = 245;
      const actionWidth = spaceW + 90 + gap;
      addVirtualKey(scene, this.container,
        GAME_WIDTH / 2 - actionWidth / 2, lastRowY, spaceW, kh,
        'espacio', () => this.onVirtualKey(' '), retro.hover, retro.muted, '11px');

      addVirtualKey(scene, this.container,
        GAME_WIDTH / 2 + actionWidth / 2 - 90, lastRowY, 90, kh,
        '⌫', () => this.onVirtualKey('Backspace'), 0x553333, '#ff8888', '13px');

      // Special chars row (accents, punctuation)
      const specialY = lastRowY + kh + gap;
      const specials = ['á', 'é', 'í', 'ó', 'ú', 'ñ', ',', '.'];
      const specW = specials.length * (kw + gap) - gap;
      const specX = GAME_WIDTH / 2 - specW / 2;
      specials.forEach((ch, i) => {
        addVirtualKey(scene, this.container,
          specX + i * (kw + gap), specialY, kw, kh,
          ch, () => this.onVirtualKey(ch), 0x335544, '#ccffcc', '12px');
      });
    } else {
      const hint = scene.add.text(GAME_WIDTH / 2, py + panelH - 25, 'Escribe el texto exacto. Cada letra correcta cambia de color.', {
        fontSize: '12px', color: retro.muted, fontFamily: PIXEL_FONT,
      }).setOrigin(0.5, 0);
      this.container.add(hint);
    }

    // Timer countdown
    this.timerEvent = scene.time.addEvent({
      delay: 100,
      callback: () => {
        this.timeLeft -= 0.1;
        if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          this.finish(false);
        }
        this.timerText.setText(`${this.timeLeft.toFixed(1)}s`);
        if (this.timeLeft <= 3) {
          this.timerText.setColor('#ff2222');
        } else if (this.timeLeft <= 6) {
          this.timerText.setColor('#ff8844');
        }
      },
      loop: true,
    });

    // Keyboard input (desktop)
    this.keyHandler = (event: KeyboardEvent) => {
      if (this.finished) return;

      if (event.key === 'Backspace') {
        if (this.typedText.length > 0) {
          const idx = this.typedText.length - 1;
          if (idx < this.charTexts.length) {
            this.charTexts[idx].setColor(retro.muted);
          }
          this.typedText = this.typedText.slice(0, -1);
        }
      } else if (event.key === 'Escape') {
        this.finish(false);
      } else if (event.key.length === 1) {
        this.typedText += event.key;
        this.updateCharColors();

        if (this.typedText.length >= this.targetPhrase.length) {
          const success = this.typedText === this.targetPhrase;
          this.finish(success);
        }
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  private onVirtualKey(key: string): void {
    if (this.finished) return;

    if (key === 'Backspace') {
      if (this.typedText.length > 0) {
        const idx = this.typedText.length - 1;
        if (idx < this.charTexts.length) {
          this.charTexts[idx].setColor(retro.muted);
        }
        this.typedText = this.typedText.slice(0, -1);
      }
    } else {
      const expected = this.targetPhrase[this.typedText.length];
      this.typedText += key === expected?.toLowerCase() ? expected : key;
      this.updateCharColors();

      if (this.typedText.length >= this.targetPhrase.length) {
        const success = this.typedText === this.targetPhrase;
        this.finish(success);
      }
    }
  }

  private updateCharColors(): void {
    for (let i = 0; i < this.charTexts.length; i++) {
      if (i < this.typedText.length) {
        if (this.typedText[i] === this.targetPhrase[i]) {
          this.charTexts[i].setColor('#88ee77');
        } else {
          this.charTexts[i].setColor('#ff7777');
        }
      } else {
        this.charTexts[i].setColor(retro.muted);
      }
    }
  }

  private finish(success: boolean): void {
    if (this.finished) return;
    this.finished = true;

    if (this.timerEvent) {
      this.timerEvent.destroy();
      this.timerEvent = null;
    }

    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }

    this.container.removeAll(true);

    drawBackdrop(this.scene, this.container);

    const flash = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20,
      success ? '¡Jefe derrotado!' : 'No pudiste vencer al jefe...', {
        fontSize: '18px', color: success ? '#88ee77' : '#ff7777', fontFamily: PIXEL_FONT,
      }).setOrigin(0.5).setDepth(401);
    this.container.add(flash);

    this.scene.time.delayedCall(800, () => {
      this.onComplete(success, this);
    });
  }

  showResult(title: string, lines: string[], autoCloseMs = 2000): void {
    this.container.removeAll(true);

    drawBackdrop(this.scene, this.container);

    const text = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, `${title}\n\n${lines.join('\n')}`, {
      fontSize: '14px', color: '#ffcc00', fontFamily: PIXEL_FONT,
      backgroundColor: '#000000cc', padding: { x: 25, y: 18 },
      align: 'center',
    }).setOrigin(0.5).setDepth(401);
    this.container.add(text);

    this.scene.time.delayedCall(autoCloseMs, () => this.destroy());
  }

  destroy(): void {
    if (this.keyHandler) {
      window.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
    if (this.timerEvent) {
      this.timerEvent.destroy();
      this.timerEvent = null;
    }
    this.container.destroy();
  }
}

// ══════════════════════════════════════════
// MEMORY CHALLENGE (Combat / Elite rooms)
// ══════════════════════════════════════════

/** Sprite IDs used as card faces in the memory game */
const MEMORY_SPRITES = [
  'enemy_runner', 'enemy_tank', 'enemy_berserker', 'enemy_dark_mage',
  'enemy_healer', 'enemy_shield', 'enemy_golem', 'enemy_harpy',
  'enemy_wyvern', 'enemy_exploder', 'enemy_specter',
  'char_soldier', 'char_archer', 'char_knight', 'char_mage',
  'char_ranger', 'char_paladin', 'char_assassin', 'char_archmage',
];

interface MemoryCard {
  spriteId: string;
  index: number;
  flipped: boolean;
  matched: boolean;
  bg: Phaser.GameObjects.Graphics;
  sprite: Phaser.GameObjects.Sprite | null;
  hit: Phaser.GameObjects.Rectangle;
}

export class MemoryChallenge {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private cards: MemoryCard[] = [];
  private flippedCards: MemoryCard[] = [];
  private matchedPairs = 0;
  private totalPairs: number;
  private maxErrors: number;
  private errors = 0;
  private locked = false;
  private onComplete: (success: boolean, challenge: MemoryChallenge) => void;
  private errorsText!: Phaser.GameObjects.Text;
  private finished = false;

  constructor(
    scene: Phaser.Scene,
    difficulty: number,
    onComplete: (success: boolean, challenge: MemoryChallenge) => void,
  ) {
    this.scene = scene;
    this.onComplete = onComplete;
    this.container = scene.add.container(0, 0).setDepth(400);

    // Difficulty determines grid size
    // combat (diff 1-2): 3x4=6 pairs, elite (diff 3+): 4x4=8 pairs
    const isElite = difficulty >= 3;
    const cols = isElite ? 4 : 4;
    const rows = isElite ? 4 : 3;
    this.totalPairs = (cols * rows) / 2;
    this.maxErrors = this.totalPairs + 1;

    // Pick random sprite IDs for pairs
    const shuffled = [...MEMORY_SPRITES].sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, this.totalPairs);

    // Create pairs and shuffle
    const cardData = [...selected, ...selected].sort(() => Math.random() - 0.5);

    // UI
    const panelW = Math.min(560, GAME_WIDTH - 40);
    const panelH = isElite ? 480 : 420;
    const px = (GAME_WIDTH - panelW) / 2;
    const py = (GAME_HEIGHT - panelH) / 2;

    // Overlay
    drawBackdrop(scene, this.container);

    // Panel
    const panel = scene.add.graphics();
    drawFrame(panel, px, py, panelW, panelH, isElite ? 0xaa44ff : 0xff8844);
    this.container.add(panel);

    // Title
    const titleIcon = isElite ? '💀' : '⚔';
    const titleText = isElite ? 'Combate de élite' : 'Combate';
    const titleColor = isElite ? '#dba3ff' : '#ff8844';
    const title = scene.add.text(GAME_WIDTH / 2, py + 10, `${titleIcon} ${titleText}`, {
      fontSize: '16px', color: titleColor, fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(title);

    // Errors counter
    this.errorsText = scene.add.text(GAME_WIDTH / 2, py + 32, `Fallos: 0 / ${this.maxErrors}`, {
      fontSize: '13px', color: retro.muted, fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(this.errorsText);

    // Instructions
    const inst = scene.add.text(GAME_WIDTH / 2, py + 50, 'Encuentra todas las parejas', {
      fontSize: '12px', color: retro.muted, fontFamily: PIXEL_FONT,
    }).setOrigin(0.5, 0);
    this.container.add(inst);

    // Card grid
    const cardW = 64;
    const cardH = 72;
    const gap = 10;
    const gridW = cols * (cardW + gap) - gap;
    const gridX = (GAME_WIDTH - gridW) / 2;
    const gridY = py + 72;

    cardData.forEach((spriteId, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = gridX + col * (cardW + gap);
      const cy = gridY + row * (cardH + gap);

      const bg = scene.add.graphics();
      this.drawCardBack(bg, cx, cy, cardW, cardH);
      this.container.add(bg);

      const hit = scene.add.rectangle(cx + cardW / 2, cy + cardH / 2, cardW, cardH)
        .setInteractive().setAlpha(0.01);
      this.container.add(hit);

      const card: MemoryCard = {
        spriteId, index: i, flipped: false, matched: false,
        bg, sprite: null, hit,
      };

      hit.on('pointerover', () => {
        if (card.matched || card.flipped || this.locked) return;
        bg.clear();
        this.drawCardBack(bg, cx, cy, cardW, cardH, true);
      });
      hit.on('pointerout', () => {
        if (card.matched || card.flipped || this.locked) return;
        bg.clear();
        this.drawCardBack(bg, cx, cy, cardW, cardH);
      });
      hit.on('pointerdown', () => this.flipCard(card, cx, cy, cardW, cardH));

      this.cards.push(card);
    });
  }

  private drawCardBack(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, hover = false): void {
    g.fillStyle(hover ? retro.hover : retro.panel, 1);
    g.fillRoundedRect(x, y, w, h, 6);
    g.lineStyle(2, hover ? retro.jade : retro.line);
    g.strokeRoundedRect(x, y, w, h, 6);
    // Question mark
    g.fillStyle(hover ? retro.jade : retro.line);
    g.fillRoundedRect(x + w / 2 - 8, y + h / 2 - 10, 16, 20, 4);
  }

  private drawCardFace(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, matched: boolean): void {
    g.fillStyle(matched ? 0x224422 : retro.button, 1);
    g.fillRoundedRect(x, y, w, h, 6);
    g.lineStyle(2, matched ? 0x44aa44 : retro.jade);
    g.strokeRoundedRect(x, y, w, h, 6);
  }

  private flipCard(card: MemoryCard, cx: number, cy: number, cardW: number, cardH: number): void {
    if (this.locked || card.flipped || card.matched || this.finished) return;

    card.flipped = true;
    card.bg.clear();
    this.drawCardFace(card.bg, cx, cy, cardW, cardH, false);

    // Show sprite
    const textureKey = this.scene.textures.exists(card.spriteId) ? card.spriteId : 'character-placeholder';
    const sprite = this.scene.add.sprite(cx + cardW / 2, cy + cardH / 2, textureKey).setDepth(401);
    // Play animation if available
    const animKey = card.spriteId + '_walk';
    if (this.scene.anims.exists(animKey)) sprite.play(animKey);
    this.container.add(sprite);
    card.sprite = sprite;

    this.flippedCards.push(card);

    if (this.flippedCards.length === 2) {
      this.locked = true;
      const [a, b] = this.flippedCards;

      if (a.spriteId === b.spriteId) {
        // Match!
        a.matched = true;
        b.matched = true;
        this.matchedPairs++;

        // Green flash on matched cards
        this.scene.time.delayedCall(300, () => {
          // Redraw as matched
          const aPos = this.getCardPosition(a.index);
          const bPos = this.getCardPosition(b.index);
          a.bg.clear(); this.drawCardFace(a.bg, aPos.x, aPos.y, aPos.w, aPos.h, true);
          b.bg.clear(); this.drawCardFace(b.bg, bPos.x, bPos.y, bPos.w, bPos.h, true);

          this.flippedCards = [];
          this.locked = false;

          if (this.matchedPairs >= this.totalPairs) {
            this.finish(true);
          }
        });
      } else {
        // No match — count error
        this.errors++;
        this.errorsText.setText(`Fallos: ${this.errors} / ${this.maxErrors}`);
        if (this.errors >= this.maxErrors) {
          this.errorsText.setColor('#ff7777');
        }

        this.scene.time.delayedCall(700, () => {
          // Flip back
          [a, b].forEach(c => {
            c.flipped = false;
            if (c.sprite) { c.sprite.destroy(); c.sprite = null; }
            const pos = this.getCardPosition(c.index);
            c.bg.clear();
            this.drawCardBack(c.bg, pos.x, pos.y, pos.w, pos.h);
          });

          this.flippedCards = [];
          this.locked = false;

          if (this.errors >= this.maxErrors) {
            this.finish(false);
          }
        });
      }
    }
  }

  private getCardPosition(index: number): { x: number; y: number; w: number; h: number } {
    const isElite = this.totalPairs > 6;
    const cols = isElite ? 4 : 4;
    const cardW = 64;
    const cardH = 72;
    const gap = 10;
    const panelH = isElite ? 480 : 420;
    const py = (GAME_HEIGHT - panelH) / 2;
    const gridW = cols * (cardW + gap) - gap;
    const gridX = (GAME_WIDTH - gridW) / 2;
    const gridY = py + 72;

    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      x: gridX + col * (cardW + gap),
      y: gridY + row * (cardH + gap),
      w: cardW,
      h: cardH,
    };
  }

  private finish(success: boolean): void {
    if (this.finished) return;
    this.finished = true;
    this.locked = true;

    this.container.removeAll(true);

    drawBackdrop(this.scene, this.container);

    const flash = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20,
      success ? '¡Victoria! Todas las parejas encontradas' : 'Derrota... Demasiados intentos fallidos', {
        fontSize: '16px', color: success ? '#88ee77' : '#ff7777', fontFamily: PIXEL_FONT,
      }).setOrigin(0.5).setDepth(401);
    this.container.add(flash);

    this.scene.time.delayedCall(1200, () => {
      this.onComplete(success, this);
    });
  }

  showResult(title: string, lines: string[], autoCloseMs = 2500): void {
    this.container.removeAll(true);

    drawBackdrop(this.scene, this.container);

    const text = this.scene.add.text(GAME_WIDTH / 2, GAME_HEIGHT / 2, `${title}\n\n${lines.join('\n')}`, {
      fontSize: '14px', color: '#ffcc00', fontFamily: PIXEL_FONT,
      backgroundColor: '#000000cc', padding: { x: 25, y: 18 },
      align: 'center',
    }).setOrigin(0.5).setDepth(401);
    this.container.add(text);

    this.scene.time.delayedCall(autoCloseMs, () => this.destroy());
  }

  destroy(): void {
    this.container.destroy();
  }
}

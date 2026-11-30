import Phaser from 'phaser';
import { track } from '../analytics';
import { GAME_SETTINGS } from './settings';

type GameState = 'ready' | 'playing' | 'paused' | 'gameOver';
type GamePhase = 1 | 2;

/** Уклоняйся от падающих блоков и продержись как можно дольше. */
export class GameScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private obstacles: Phaser.GameObjects.Rectangle[] = [];
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private restartKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private pauseKey!: Phaser.Input.Keyboard.Key;
  private escapeKey!: Phaser.Input.Keyboard.Key;
  private scoreText!: Phaser.GameObjects.Text;
  private startText!: Phaser.GameObjects.Text;
  private phaseText!: Phaser.GameObjects.Text;
  private phaseBanner!: Phaser.GameObjects.Text;
  private pauseOverlay!: Phaser.GameObjects.Container;
  private elapsedMs = 0;
  private spawnTimerMs = 0;
  private score = 0;
  private gameState: GameState = 'ready';
  private phase: GamePhase = 1;
  private phaseBannerRemainingMs = 0;
  private runId = '';

  constructor() {
    super('GameScene');
  }

  create(): void {
    this.obstacles = [];
    this.elapsedMs = 0;
    this.spawnTimerMs = 0;
    this.score = 0;
    this.gameState = 'ready';
    this.phase = 1;
    this.phaseBannerRemainingMs = 0;

    const { width, height } = this.scale;
    const compact = width < 600;

    this.add
      .text(width / 2, 22, 'ПАДАЮЩИЕ БЛОКИ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '20px' : '28px',
        color: '#ffffff',
        fontStyle: 'bold',
      })
      .setOrigin(0.5, 0);

    this.add
      .text(width / 2, 62, 'Уклоняйся от блоков. Чем дольше держишься, тем быстрее они падают.', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '14px' : '17px',
        color: '#cbd5e1',
        wordWrap: { width: width - 32 },
      })
      .setOrigin(0.5, 0);

    this.add
      .text(width / 2, compact ? 106 : 88, 'Стрелки или WASD — движение · P / Esc — пауза', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '13px' : '15px',
        color: '#94a3b8',
      })
      .setOrigin(0.5, 0);

    this.player = this.add.rectangle(width / 2, height / 2, GAME_SETTINGS.playerSize, GAME_SETTINGS.playerSize, 0x38bdf8);

    this.scoreText = this.add.text(24, height - 48, 'Счёт: 0 сек.', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '18px' : '22px',
      color: '#ffffff',
      fontStyle: 'bold',
    });
    this.phaseText = this.add.text(width - 24, 24, 'ФАЗА 1', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '16px' : '20px',
      color: '#7dd3fc',
      fontStyle: 'bold',
    }).setOrigin(1, 0);
    this.phaseBanner = this.add.text(width / 2, height / 2 - 112, 'ФАЗА 2', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '28px' : '38px',
      color: '#facc15',
      fontStyle: 'bold',
      backgroundColor: '#0f172a',
      padding: { x: 20, y: 12 },
    }).setOrigin(0.5).setVisible(false);

    const pauseShade = this.add.rectangle(width / 2, height / 2, width, height, 0x020617, 0.78);
    const pauseLabel = this.add.text(width / 2, height / 2, 'ПАУЗА\nНажми P или Esc, чтобы продолжить', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '22px' : '30px',
      color: '#ffffff',
      align: 'center',
      lineSpacing: 12,
      backgroundColor: '#0f172a',
      padding: { x: 22, y: 18 },
    }).setOrigin(0.5);
    this.pauseOverlay = this.add.container(0, 0, [pauseShade, pauseLabel]).setVisible(false);

    if (!this.input.keyboard) {
      throw new Error('Keyboard input is unavailable.');
    }

    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
    this.restartKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.pauseKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.escapeKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);

    this.startText = this.add
      .text(width / 2, height / 2, 'Нажми клавишу движения, чтобы начать', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '16px' : '21px',
        color: '#ffffff',
        backgroundColor: '#0f172a',
        padding: { x: 18, y: 14 },
        wordWrap: { width: width - 32 },
      })
      .setOrigin(0.5);

    this.runId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  update(_time: number, delta: number): void {
    if (this.gameState === 'ready') {
      if (this.isMovementPressed() || this.spaceKey.isDown) this.startGame();
      else return;
    }

    if (this.gameState === 'gameOver') {
      if (Phaser.Input.Keyboard.JustDown(this.restartKey) || Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
        this.scene.restart();
      }
      return;
    }

    if (this.gameState === 'paused') {
      if (this.isPausePressed()) this.resumeGame();
      return;
    }

    if (this.isPausePressed()) {
      this.pauseGame();
      return;
    }

    const seconds = delta / 1000;
    this.elapsedMs += delta;
    this.score = Math.floor(this.elapsedMs / 1000);
    this.scoreText.setText(`Счёт: ${this.score} сек.`);
    this.updatePhase();
    this.updatePhaseBanner(delta);

    this.movePlayer(seconds);
    this.keepPlayerOnScreen();
    this.updateObstacles(seconds, delta);
  }

  private startGame(): void {
    if (this.gameState !== 'ready') return;
    this.gameState = 'playing';
    this.startText.destroy();
    track('game_start', { run_id: this.runId });
  }

  private pauseGame(): void {
    this.gameState = 'paused';
    this.pauseOverlay.setVisible(true);
  }

  private resumeGame(): void {
    this.gameState = 'playing';
    this.pauseOverlay.setVisible(false);
  }

  private isPausePressed(): boolean {
    const pausePressed = Phaser.Input.Keyboard.JustDown(this.pauseKey);
    const escapePressed = Phaser.Input.Keyboard.JustDown(this.escapeKey);
    return pausePressed || escapePressed;
  }

  private updatePhase(): void {
    if (this.phase === 2 || this.score < GAME_SETTINGS.phaseTwoScore) return;
    this.phase = 2;
    this.phaseText.setText('ФАЗА 2').setColor('#facc15');
    this.phaseBannerRemainingMs = GAME_SETTINGS.phaseBannerDurationMs;
    this.phaseBanner.setVisible(true);
  }

  private updatePhaseBanner(delta: number): void {
    if (this.phaseBannerRemainingMs <= 0) return;
    this.phaseBannerRemainingMs = Math.max(0, this.phaseBannerRemainingMs - delta);
    if (this.phaseBannerRemainingMs === 0) this.phaseBanner.setVisible(false);
  }

  private isMovementPressed(): boolean {
    return (
      this.cursors.left.isDown ||
      this.cursors.right.isDown ||
      this.cursors.up.isDown ||
      this.cursors.down.isDown ||
      this.wasd.left.isDown ||
      this.wasd.right.isDown ||
      this.wasd.up.isDown ||
      this.wasd.down.isDown
    );
  }

  private movePlayer(seconds: number): void {
    let dx = 0;
    let dy = 0;

    if (this.cursors.left.isDown || this.wasd.left.isDown) dx -= 1;
    if (this.cursors.right.isDown || this.wasd.right.isDown) dx += 1;
    if (this.cursors.up.isDown || this.wasd.up.isDown) dy -= 1;
    if (this.cursors.down.isDown || this.wasd.down.isDown) dy += 1;

    if (dx === 0 && dy === 0) return;

    const length = Math.hypot(dx, dy);
    this.player.x += (dx / length) * GAME_SETTINGS.playerSpeed * seconds;
    this.player.y += (dy / length) * GAME_SETTINGS.playerSpeed * seconds;
  }

  private keepPlayerOnScreen(): void {
    const half = this.player.width / 2;
    this.player.x = Phaser.Math.Clamp(this.player.x, half, this.scale.width - half);
    this.player.y = Phaser.Math.Clamp(this.player.y, 120 + half, this.scale.height - half);
  }

  private updateObstacles(seconds: number, delta: number): void {
    this.spawnTimerMs += delta;
    const baseSpawnDelay = Math.max(
      GAME_SETTINGS.minSpawnDelayMs,
      GAME_SETTINGS.firstSpawnDelayMs - this.score * GAME_SETTINGS.spawnAccelerationMs,
    );
    const spawnDelay = baseSpawnDelay * (this.phase === 2 ? GAME_SETTINGS.phaseTwoSpawnMultiplier : 1);

    if (this.spawnTimerMs >= spawnDelay) {
      this.spawnTimerMs = 0;
      this.spawnObstacle();
    }

    const baseObstacleSpeed = Math.min(
      GAME_SETTINGS.maxObstacleSpeed,
      GAME_SETTINGS.firstObstacleSpeed + this.score * GAME_SETTINGS.obstacleSpeedPerPoint,
    );
    const obstacleSpeed = baseObstacleSpeed * (this.phase === 2 ? GAME_SETTINGS.phaseTwoSpeedMultiplier : 1);
    for (let index = this.obstacles.length - 1; index >= 0; index -= 1) {
      const obstacle = this.obstacles[index];
      obstacle.y += obstacleSpeed * seconds;

      if (Phaser.Geom.Intersects.RectangleToRectangle(this.player.getBounds(), obstacle.getBounds())) {
        this.endGame();
        return;
      }

      if (obstacle.y - obstacle.height / 2 > this.scale.height) {
        obstacle.destroy();
        this.obstacles.splice(index, 1);
      }
    }
  }

  private spawnObstacle(): void {
    const half = GAME_SETTINGS.obstacleSize / 2;
    const x = Phaser.Math.Between(half, this.scale.width - half);
    const obstacle = this.add.rectangle(x, 126, GAME_SETTINGS.obstacleSize, GAME_SETTINGS.obstacleSize, 0xf97316);
    this.obstacles.push(obstacle);
  }

  private endGame(): void {
    this.gameState = 'gameOver';
    this.pauseOverlay.setVisible(false);
    track('game_over', { run_id: this.runId, score: this.score });

    const { width, height } = this.scale;
    const compact = width < 600;
    this.add.rectangle(width / 2, height / 2, width, height, 0x020617, 0.78);
    this.add
      .text(width / 2, height / 2 - 62, 'Столкновение!', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '28px' : '38px',
        color: '#ffffff',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);
    this.add
      .text(width / 2, height / 2 - 12, `Ты продержался ${this.score} сек.`, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '19px' : '24px',
        color: '#facc15',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, height / 2 + 48, 'Нажми R или ПРОБЕЛ, либо кликни здесь — заново', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '15px' : '18px',
        color: '#bae6fd',
        backgroundColor: '#0f172a',
        padding: { x: 16, y: 12 },
        wordWrap: { width: width - 32 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.restart());
  }
}

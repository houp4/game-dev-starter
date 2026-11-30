import Phaser from 'phaser';
import { track } from '../analytics';

const PLAYER_SPEED = 300;
const PLAYER_SIZE = 42;
const OBSTACLE_SIZE = 38;
const FIRST_SPAWN_DELAY_MS = 850;
const MIN_SPAWN_DELAY_MS = 360;
const SPAWN_ACCELERATION_MS = 8;
const FIRST_OBSTACLE_SPEED = 190;
const MAX_OBSTACLE_SPEED = 430;

/** Уклоняйся от падающих блоков и продержись как можно дольше. */
export class GameScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private obstacles: Phaser.GameObjects.Rectangle[] = [];
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private restartKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private scoreText!: Phaser.GameObjects.Text;
  private startText!: Phaser.GameObjects.Text;
  private elapsedMs = 0;
  private spawnTimerMs = 0;
  private score = 0;
  private started = false;
  private gameOver = false;
  private runId = '';

  constructor() {
    super('GameScene');
  }

  create(): void {
    this.obstacles = [];
    this.elapsedMs = 0;
    this.spawnTimerMs = 0;
    this.score = 0;
    this.started = false;
    this.gameOver = false;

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
      .text(width / 2, compact ? 106 : 88, 'Стрелки или WASD — движение', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '13px' : '15px',
        color: '#94a3b8',
      })
      .setOrigin(0.5, 0);

    this.player = this.add.rectangle(width / 2, height / 2, PLAYER_SIZE, PLAYER_SIZE, 0x38bdf8);

    this.scoreText = this.add.text(24, height - 48, 'Счёт: 0 сек.', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '18px' : '22px',
      color: '#ffffff',
      fontStyle: 'bold',
    });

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
    if (!this.started) {
      if (this.isMovementPressed() || this.spaceKey.isDown) this.startGame();
      else return;
    }

    if (this.gameOver) {
      if (Phaser.Input.Keyboard.JustDown(this.restartKey) || Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
        this.scene.restart();
      }
      return;
    }

    const seconds = delta / 1000;
    this.elapsedMs += delta;
    this.score = Math.floor(this.elapsedMs / 1000);
    this.scoreText.setText(`Счёт: ${this.score} сек.`);

    this.movePlayer(seconds);
    this.keepPlayerOnScreen();
    this.updateObstacles(seconds, delta);
  }

  private startGame(): void {
    if (this.started) return;
    this.started = true;
    this.startText.destroy();
    track('game_start', { run_id: this.runId });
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
    this.player.x += (dx / length) * PLAYER_SPEED * seconds;
    this.player.y += (dy / length) * PLAYER_SPEED * seconds;
  }

  private keepPlayerOnScreen(): void {
    const half = this.player.width / 2;
    this.player.x = Phaser.Math.Clamp(this.player.x, half, this.scale.width - half);
    this.player.y = Phaser.Math.Clamp(this.player.y, 120 + half, this.scale.height - half);
  }

  private updateObstacles(seconds: number, delta: number): void {
    this.spawnTimerMs += delta;
    const spawnDelay = Math.max(
      MIN_SPAWN_DELAY_MS,
      FIRST_SPAWN_DELAY_MS - this.score * SPAWN_ACCELERATION_MS,
    );

    if (this.spawnTimerMs >= spawnDelay) {
      this.spawnTimerMs = 0;
      this.spawnObstacle();
    }

    const obstacleSpeed = Math.min(MAX_OBSTACLE_SPEED, FIRST_OBSTACLE_SPEED + this.score * 5);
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
    const half = OBSTACLE_SIZE / 2;
    const x = Phaser.Math.Between(half, this.scale.width - half);
    const obstacle = this.add.rectangle(x, 126, OBSTACLE_SIZE, OBSTACLE_SIZE, 0xf97316);
    this.obstacles.push(obstacle);
  }

  private endGame(): void {
    this.gameOver = true;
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

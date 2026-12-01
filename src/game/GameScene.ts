import Phaser from 'phaser';
import { track } from '../analytics';
import { GAME_SETTINGS } from './settings';

type GameState = 'ready' | 'playing' | 'paused' | 'gameOver';
type GamePhase = 1 | 2 | 3;
type ObstacleType = 'block' | 'fast' | 'wide';
type FallingObstacle = {
  body: Phaser.GameObjects.Rectangle;
  speedMultiplier: number;
};
type LifePickup = {
  body: Phaser.GameObjects.Text;
};
const BEST_SCORE_STORAGE_KEY = 'falling-blocks-best-score';

/** Уклоняйся от падающих блоков и продержись как можно дольше. */
export class GameScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private playerGlow!: Phaser.GameObjects.Ellipse;
  private stageAccent!: Phaser.GameObjects.Rectangle;
  private obstacles: FallingObstacle[] = [];
  private lifePickups: LifePickup[] = [];
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private restartKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private pauseKey!: Phaser.Input.Keyboard.Key;
  private escapeKey!: Phaser.Input.Keyboard.Key;
  private scoreText!: Phaser.GameObjects.Text;
  private livesText!: Phaser.GameObjects.Text;
  private recordText!: Phaser.GameObjects.Text;
  private goalText!: Phaser.GameObjects.Text;
  private goalProgressFill!: Phaser.GameObjects.Rectangle;
  private startText!: Phaser.GameObjects.Text;
  private phaseText!: Phaser.GameObjects.Text;
  private phaseBanner!: Phaser.GameObjects.Container;
  private phaseBannerTitle!: Phaser.GameObjects.Text;
  private phaseBannerSubtitle!: Phaser.GameObjects.Text;
  private pauseOverlay!: Phaser.GameObjects.Container;
  private pauseOverlayText!: Phaser.GameObjects.Text;
  private touchPauseButton?: Phaser.GameObjects.Text;
  private audioContext: AudioContext | null = null;
  private elapsedMs = 0;
  private spawnTimerMs = 0;
  private score = 0;
  private lives: number = GAME_SETTINGS.startingLives;
  private lifePickupSpawnTimerMs = 0;
  private invulnerabilityRemainingMs = 0;
  private bestScore = 0;
  private goalTarget = GAME_SETTINGS.firstGoalSeconds;
  private stageThreeSpawnCount = 0;
  private goalProgressBarWidth = 0;
  private gameState: GameState = 'ready';
  private phase: GamePhase = 1;
  private phaseBannerRemainingMs = 0;
  private runId = '';

  constructor() {
    super('GameScene');
  }

  create(): void {
    this.obstacles = [];
    this.lifePickups = [];
    this.elapsedMs = 0;
    this.spawnTimerMs = 0;
    this.score = 0;
    this.lives = GAME_SETTINGS.startingLives;
    this.lifePickupSpawnTimerMs = 0;
    this.invulnerabilityRemainingMs = 0;
    this.gameState = 'ready';
    this.phase = 1;
    this.phaseBannerRemainingMs = 0;
    this.goalTarget = GAME_SETTINGS.firstGoalSeconds;
    this.stageThreeSpawnCount = 0;
    this.bestScore = this.loadBestScore();

    const { width, height } = this.scale;
    const compact = width < 600;
    this.createBackdrop(width, height);

    this.add
      .text(compact ? 16 : width / 2, 22, 'ПАДАЮЩИЕ БЛОКИ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '16px' : '28px',
        color: '#ffffff',
        fontStyle: 'bold',
      })
      .setOrigin(compact ? 0 : 0.5, 0);

    this.add
      .text(width / 2, 62, 'Уклоняйся от блоков. Чем дольше держишься, тем быстрее они падают.', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '14px' : '17px',
        color: '#cbd5e1',
        wordWrap: { width: width - 32 },
      })
      .setOrigin(0.5, 0);

    this.add
      .text(compact ? 16 : width / 2, compact ? 108 : 88, compact ? 'Экранные стрелки — движение · II — пауза' : 'Стрелки или WASD — движение · P / Esc — пауза', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '14px' : '16px',
        color: '#ffffff',
        fontStyle: 'bold',
        backgroundColor: '#1e3a5f',
        padding: { x: 10, y: 6 },
        wordWrap: { width: Math.max(100, width - (compact ? 88 : 48)) },
      })
      .setOrigin(compact ? 0 : 0.5, 0);

    this.playerGlow = this.add.ellipse(
      width / 2,
      height / 2,
      GAME_SETTINGS.playerSize + 18,
      GAME_SETTINGS.playerSize + 18,
      0x38bdf8,
      0.16,
    );
    this.player = this.add
      .rectangle(width / 2, height / 2, GAME_SETTINGS.playerSize, GAME_SETTINGS.playerSize, 0x38bdf8)
      .setStrokeStyle(2, 0x7dd3fc);
    this.stageAccent = this.add.rectangle(width / 2, compact ? 174 : 126, width - 48, 2, 0x38bdf8, 0.32);

    this.goalText = this.add.text(24, height - 99, `Цель: ${this.goalTarget} сек.`, {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '14px' : '16px',
      color: '#fef3c7',
      fontStyle: 'bold',
    });
    this.goalProgressBarWidth = Math.min(compact ? 120 : 260, width - 48);
    this.add.rectangle(24, height - 78, this.goalProgressBarWidth, 8, 0x334155).setOrigin(0, 0.5);
    this.goalProgressFill = this.add.rectangle(24, height - 78, 1, 8, 0xfacc15).setOrigin(0, 0.5);
    this.scoreText = this.add.text(24, height - 48, 'Счёт: 0 сек.', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '18px' : '22px',
      color: '#ffffff',
      fontStyle: 'bold',
    });
    this.livesText = this.add.text(24, height - 24, this.formatLives(), {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '14px' : '16px',
      color: '#fda4af',
      fontStyle: 'bold',
    });
    this.recordText = this.add.text(24, height - 72, `Рекорд: ${this.bestScore} сек.`, {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '14px' : '16px',
      color: '#cbd5e1',
    });
    this.phaseText = this.add.text(width - 24, 24, 'ЭТАП 1', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '16px' : '20px',
      color: '#7dd3fc',
      fontStyle: 'bold',
    }).setOrigin(1, 0);
    const phaseBannerY = Math.max(180, height / 2 - 80);
    const phaseBannerBackground = this.add
      .rectangle(width / 2, phaseBannerY, Math.min(width - 48, 620), compact ? 84 : 96, 0x0f172a, 0.96)
      .setStrokeStyle(2, 0xfacc15);
    this.phaseBannerTitle = this.add.text(width / 2, phaseBannerY - 14, 'ЭТАП 2 · УСКОРЕНИЕ', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '18px' : '30px',
      color: '#facc15',
      fontStyle: 'bold',
      wordWrap: { width: Math.max(100, width - 72) },
    }).setOrigin(0.5);
    this.phaseBannerSubtitle = this.add.text(width / 2, phaseBannerY + 22, 'НОВАЯ ЦЕЛЬ: 30 СЕКУНД', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '12px' : '18px',
      color: '#fef3c7',
      fontStyle: 'bold',
      wordWrap: { width: Math.max(100, width - 72) },
    }).setOrigin(0.5);
    this.phaseBanner = this.add
      .container(0, 0, [phaseBannerBackground, this.phaseBannerTitle, this.phaseBannerSubtitle])
      .setVisible(false);

    const pauseShade = this.add.rectangle(width / 2, height / 2, width, height, 0x020617, 0.78);
    this.pauseOverlayText = this.add.text(width / 2, height / 2, compact
      ? 'ПАУЗА\nНажми экранную кнопку или P / Esc'
      : 'ПАУЗА\nНажми P или Esc, чтобы продолжить', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: compact ? '18px' : '30px',
      color: '#ffffff',
      align: 'center',
      lineSpacing: 12,
      backgroundColor: '#0f172a',
      padding: { x: compact ? 12 : 22, y: 18 },
      wordWrap: { width: width - 32 },
    }).setOrigin(0.5);
    this.pauseOverlay = this.add.container(0, 0, [pauseShade, this.pauseOverlayText]).setVisible(false);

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
    this.input.keyboard.once('keydown', this.enablePhaseAudio, this);
    this.startText = this.add
      .text(width / 2, height / 2, compact ? 'Нажми экранную стрелку\nили коснись экрана, чтобы начать' : 'Нажми стрелку или WASD\nили кликни, чтобы начать', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '16px' : '21px',
        color: '#ffffff',
        backgroundColor: '#0369a1',
        fontStyle: 'bold',
        padding: { x: 18, y: 14 },
        wordWrap: { width: width - 32 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.startGame());

    if (compact) this.createTouchControls(width, height);

    this.runId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  private createTouchControls(width: number, height: number): void {
    const centerX = width - 72;
    const centerY = height - 104;
    this.touchPauseButton = this.add
      .text(centerX, centerY, 'Ⅱ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        color: '#ffffff',
        backgroundColor: '#1e3a5f',
        padding: { x: 10, y: 7 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        if (this.gameState === 'playing') this.pauseGame();
        else if (this.gameState === 'paused') this.resumeGame();
      });
    this.createDirectionButton(centerX, centerY - 44, '↑', this.cursors.up);
    this.createDirectionButton(centerX, centerY + 44, '↓', this.cursors.down);
    this.createDirectionButton(centerX - 44, centerY, '←', this.cursors.left);
    this.createDirectionButton(centerX + 44, centerY, '→', this.cursors.right);
  }

  private createBackdrop(width: number, height: number): void {
    const backdrop = this.add.graphics();
    backdrop.lineStyle(1, 0x334155, 0.2);
    for (let x = 56; x < width; x += 64) {
      backdrop.lineBetween(x, 126, x, height - 130);
    }
    for (let y = 190; y < height - 130; y += 64) {
      backdrop.lineBetween(24, y, width - 24, y);
    }
    backdrop.lineStyle(2, 0x38bdf8, 0.14);
    backdrop.strokeCircle(width - 88, height * 0.52, Math.min(72, width * 0.22));
    backdrop.strokeCircle(width - 88, height * 0.52, Math.min(112, width * 0.34));
  }

  private createDirectionButton(
    x: number,
    y: number,
    label: string,
    key: Phaser.Input.Keyboard.Key,
  ): void {
    const release = (): void => {
      key.isDown = false;
    };
    this.add
      .text(x, y, label, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '24px',
        color: '#ffffff',
        backgroundColor: '#1e3a5f',
        padding: { x: 10, y: 6 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        this.enablePhaseAudio();
        key.isDown = true;
        if (this.gameState === 'ready') this.startGame();
      })
      .on('pointerup', release)
      .on('pointerupoutside', release);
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
    this.updateBestScore();
    const phaseChanged = this.updatePhase();
    this.updateGoalProgress(phaseChanged);
    this.updatePhaseBanner(delta);

    this.movePlayer(seconds);
    this.keepPlayerOnScreen();
    this.playerGlow.setPosition(this.player.x, this.player.y);
    this.updateObstacles(seconds, delta);
    if (this.gameState !== 'playing') return;
    this.updateLifePickups(seconds, delta);
    this.updateHitFeedback(delta);
  }

  private startGame(): void {
    if (this.gameState !== 'ready') return;
    this.gameState = 'playing';
    this.startText.destroy();
    this.enablePhaseAudio();
    track('game_start', { run_id: this.runId });
  }

  private enablePhaseAudio(): void {
    if (typeof AudioContext === 'undefined') return;

    try {
      this.audioContext ??= new AudioContext();
      if (this.audioContext.state === 'suspended') void this.audioContext.resume().catch(() => undefined);
    } catch {
      this.audioContext = null;
    }
  }

  private loadBestScore(): number {
    try {
      const savedScore = Number(globalThis.localStorage.getItem(BEST_SCORE_STORAGE_KEY));
      return Number.isFinite(savedScore) ? Math.max(0, Math.floor(savedScore)) : 0;
    } catch {
      return 0;
    }
  }

  private updateBestScore(): void {
    if (this.score <= this.bestScore) return;
    this.bestScore = this.score;
    this.recordText.setText(`Рекорд: ${this.bestScore} сек.`);
    try {
      globalThis.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(this.bestScore));
    } catch {
      // The current run remains playable if browser storage is unavailable.
    }
  }

  private playPhaseCue(): void {
    const context = this.audioContext;
    if (!context || context.state !== 'running') return;

    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const volume = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(660, now);
    oscillator.frequency.linearRampToValueAtTime(880, now + 0.12);
    volume.gain.setValueAtTime(0.0001, now);
    volume.gain.linearRampToValueAtTime(0.08, now + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    oscillator.connect(volume);
    volume.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.3);
  }

  private pauseGame(): void {
    this.gameState = 'paused';
    this.pauseOverlay.setVisible(true);
    this.touchPauseButton?.setText('▶');
  }

  private resumeGame(): void {
    this.gameState = 'playing';
    this.pauseOverlay.setVisible(false);
    this.touchPauseButton?.setText('Ⅱ');
  }

  private isPausePressed(): boolean {
    const pausePressed = Phaser.Input.Keyboard.JustDown(this.pauseKey);
    const escapePressed = Phaser.Input.Keyboard.JustDown(this.escapeKey);
    return pausePressed || escapePressed;
  }

  private updatePhase(): boolean {
    const nextPhase: GamePhase = this.score >= GAME_SETTINGS.phaseThreeScore
      ? 3
      : this.score >= GAME_SETTINGS.phaseTwoScore
        ? 2
        : 1;
    if (nextPhase === this.phase) return false;

    this.phase = nextPhase;
    const phaseColor = nextPhase === 3 ? '#fb923c' : '#facc15';
    const phaseFill = nextPhase === 3 ? 0xfb923c : 0xfacc15;
    this.phaseText.setText(`ЭТАП ${nextPhase}`).setColor(phaseColor);
    this.player.setFillStyle(phaseFill).setStrokeStyle(2, phaseFill);
    this.playerGlow.setFillStyle(phaseFill, 0.18);
    this.stageAccent.setFillStyle(phaseFill, 0.38);
    this.playPhaseCue();
    return true;
  }

  private updateGoalProgress(phaseChanged: boolean): void {
    let completedGoal = false;
    if (this.score >= this.goalTarget) {
      completedGoal = true;
      this.goalTarget += this.goalTarget < GAME_SETTINGS.longGoalStartSeconds
        ? GAME_SETTINGS.regularGoalStepSeconds
        : GAME_SETTINGS.longGoalStepSeconds;
    }

    this.goalText.setText(`Цель: ${this.goalTarget} сек.`);
    const progressStart = this.goalTarget <= GAME_SETTINGS.longGoalStartSeconds
      ? this.goalTarget - GAME_SETTINGS.regularGoalStepSeconds
      : this.goalTarget - GAME_SETTINGS.longGoalStepSeconds;
    const progress = Phaser.Math.Clamp(
      (this.score - progressStart) / (this.goalTarget - progressStart),
      0,
      1,
    );
    this.goalProgressFill.setSize(Math.max(1, this.goalProgressBarWidth * progress), 8);

    if (!completedGoal && !phaseChanged) return;

    if (phaseChanged) {
      this.phaseBannerTitle.setText(this.phase === 2 ? 'ЭТАП 2 · УСКОРЕНИЕ' : 'ЭТАП 3 · ИСПЫТАНИЕ');
      const obstacleHint = this.phase === 2
        ? 'Розовый ромб быстрее блока'
        : 'Фиолетовая плита шире, но медленнее';
      this.phaseBannerSubtitle.setText(`${obstacleHint} · цель: ${this.goalTarget} сек.`);
    } else {
      this.phaseBannerTitle.setText('ЦЕЛЬ ВЫПОЛНЕНА');
      this.phaseBannerSubtitle.setText(`Следующая цель: ${this.goalTarget} сек.`);
    }
    this.phaseBannerRemainingMs = GAME_SETTINGS.phaseBannerDurationMs;
    this.phaseBanner.setVisible(true).setAlpha(0).setScale(0.94);
    this.tweens.add({
      targets: this.phaseBanner,
      alpha: 1,
      scale: 1,
      duration: 180,
      ease: 'Back.Out',
    });
  }

  private updatePhaseBanner(delta: number): void {
    if (this.phaseBannerRemainingMs <= 0) return;
    this.phaseBannerRemainingMs = Math.max(0, this.phaseBannerRemainingMs - delta);
    if (this.phaseBannerRemainingMs === 0) {
      this.phaseBanner.setVisible(false).setAlpha(1).setScale(1);
    }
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
    const spawnMultiplier = this.phase === 3
      ? GAME_SETTINGS.phaseThreeSpawnMultiplier
      : this.phase === 2
        ? GAME_SETTINGS.phaseTwoSpawnMultiplier
        : 1;
    const spawnDelay = baseSpawnDelay * spawnMultiplier;

    if (this.spawnTimerMs >= spawnDelay) {
      this.spawnTimerMs -= spawnDelay;
      this.spawnObstaclePattern();
    }

    const obstacleSpeed = this.obstacleFallSpeed();
    for (let index = this.obstacles.length - 1; index >= 0; index -= 1) {
      const obstacle = this.obstacles[index];
      obstacle.body.y += obstacleSpeed * obstacle.speedMultiplier * seconds;

      if (
        this.invulnerabilityRemainingMs <= 0 &&
        Phaser.Geom.Intersects.RectangleToRectangle(this.player.getBounds(), obstacle.body.getBounds())
      ) {
        this.lives -= 1;
        this.livesText.setText(this.formatLives());
        this.invulnerabilityRemainingMs = GAME_SETTINGS.hitInvulnerabilityMs;
        obstacle.body.destroy();
        this.obstacles.splice(index, 1);
        this.cameras.main.shake(100, 0.006);
        if (this.lives <= 0) {
          this.endGame();
          return;
        }
        continue;
      }

      if (obstacle.body.getBounds().top > this.scale.height) {
        obstacle.body.destroy();
        this.obstacles.splice(index, 1);
      }
    }
  }

  private updateLifePickups(seconds: number, delta: number): void {
    this.lifePickupSpawnTimerMs += delta;
    if (this.lifePickupSpawnTimerMs >= GAME_SETTINGS.lifePickupSpawnIntervalMs) {
      this.lifePickupSpawnTimerMs -= GAME_SETTINGS.lifePickupSpawnIntervalMs;
      if (this.lives < GAME_SETTINGS.maxLives) this.spawnLifePickup();
    }

    for (let index = this.lifePickups.length - 1; index >= 0; index -= 1) {
      const pickup = this.lifePickups[index];
      pickup.body.y += this.obstacleFallSpeed() * GAME_SETTINGS.lifePickupSpeedMultiplier * seconds;

      if (Phaser.Geom.Intersects.RectangleToRectangle(this.player.getBounds(), pickup.body.getBounds())) {
        this.lives = Math.min(GAME_SETTINGS.maxLives, this.lives + 1);
        this.livesText.setText(this.formatLives());
        this.tweens.killTweensOf(pickup.body);
        pickup.body.destroy();
        this.lifePickups.splice(index, 1);
        continue;
      }

      if (pickup.body.getBounds().top > this.scale.height) {
        this.tweens.killTweensOf(pickup.body);
        pickup.body.destroy();
        this.lifePickups.splice(index, 1);
      }
    }
  }

  private spawnLifePickup(): void {
    const body = this.add
      .text(
        Phaser.Math.Between(24, this.scale.width - 24),
        126,
        '♥',
        {
          fontFamily: 'Segoe UI Symbol, system-ui, sans-serif',
          fontSize: '32px',
          color: '#fb7185',
          stroke: '#fff1f2',
          strokeThickness: 2,
          shadow: { color: '#fb7185', blur: 12, fill: true },
        },
      )
      .setOrigin(0.5);
    this.tweens.add({ targets: body, scale: 1.12, duration: 420, yoyo: true, repeat: -1 });
    this.lifePickups.push({ body });
  }

  private obstacleFallSpeed(): number {
    const baseSpeed = Math.min(
      GAME_SETTINGS.maxObstacleSpeed,
      GAME_SETTINGS.firstObstacleSpeed + this.score * GAME_SETTINGS.obstacleSpeedPerPoint,
    );
    const phaseMultiplier = this.phase === 3
      ? GAME_SETTINGS.phaseThreeSpeedMultiplier
      : this.phase === 2
        ? GAME_SETTINGS.phaseTwoSpeedMultiplier
        : 1;
    return baseSpeed * phaseMultiplier;
  }

  private formatLives(): string {
    return `Жизни: ${'♥'.repeat(this.lives)}${'♡'.repeat(GAME_SETTINGS.maxLives - this.lives)}`;
  }

  private updateHitFeedback(delta: number): void {
    if (this.invulnerabilityRemainingMs <= 0) return;
    this.invulnerabilityRemainingMs = Math.max(0, this.invulnerabilityRemainingMs - delta);
    this.player.setAlpha(Math.floor(this.invulnerabilityRemainingMs / 100) % 2 === 0 ? 0.35 : 1);
    if (this.invulnerabilityRemainingMs === 0) this.player.setAlpha(1);
  }

  private spawnObstaclePattern(): void {
    if (this.phase === 3) {
      this.stageThreeSpawnCount += 1;
      if (this.stageThreeSpawnCount % GAME_SETTINGS.phaseThreePairEveryNSpawns === 0) {
        this.spawnObstaclePair();
        return;
      }
    }
    this.spawnObstacleAt(
      Phaser.Math.Between(GAME_SETTINGS.wideObstacleWidth / 2, this.scale.width - GAME_SETTINGS.wideObstacleWidth / 2),
      this.chooseObstacleType(),
    );
  }

  private spawnObstaclePair(): void {
    const leftPositions = [0.2, 0.4];
    const rightPositions = [0.6, 0.8];
    const leftX = this.scale.width * leftPositions[Phaser.Math.Between(0, leftPositions.length - 1)];
    const rightX = this.scale.width * rightPositions[Phaser.Math.Between(0, rightPositions.length - 1)];
    this.spawnObstacleAt(leftX, 'fast');
    this.spawnObstacleAt(rightX, 'wide');
  }

  private chooseObstacleType(): ObstacleType {
    if (this.phase === 1) return 'block';
    if (this.phase === 2) return Phaser.Math.Between(0, 3) === 0 ? 'fast' : 'block';
    return (['block', 'fast', 'wide'] as const)[Phaser.Math.Between(0, 2)];
  }

  private spawnObstacleAt(x: number, type: ObstacleType): void {
    const width = type === 'wide'
      ? GAME_SETTINGS.wideObstacleWidth
      : type === 'fast'
        ? GAME_SETTINGS.fastObstacleSize
        : GAME_SETTINGS.obstacleSize;
    const height = type === 'wide' ? GAME_SETTINGS.wideObstacleHeight : width;
    const half = width / 2;
    const safeX = Phaser.Math.Clamp(x, half, this.scale.width - half);
    const color = type === 'fast' ? 0xec4899 : type === 'wide' ? 0x8b5cf6 : 0xf97316;
    const outline = type === 'fast' ? 0xfbcfe8 : type === 'wide' ? 0xddd6fe : 0xffedd5;
    const body = this.add
      .rectangle(safeX, 126, width, height, color)
      .setStrokeStyle(2, outline);
    if (type === 'fast') body.setAngle(45);
    const speedMultiplier = type === 'fast'
      ? GAME_SETTINGS.fastObstacleSpeedMultiplier
      : type === 'wide'
        ? GAME_SETTINGS.wideObstacleSpeedMultiplier
        : 1;
    this.obstacles.push({ body, speedMultiplier });
  }

  private endGame(): void {
    this.gameState = 'gameOver';
    this.pauseOverlay.setVisible(false);
    this.phaseBanner.setVisible(false);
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
      .text(width / 2, height / 2 + 22, `Лучший результат: ${this.bestScore} сек.`, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '16px' : '20px',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);

    this.add
      .text(width / 2, height / 2 + 74, 'ИГРАТЬ СНОВА', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '18px' : '22px',
        color: '#082f49',
        fontStyle: 'bold',
        backgroundColor: '#38bdf8',
        padding: { x: 24, y: 16 },
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.scene.restart());
    this.add
      .text(width / 2, height / 2 + 132, compact ? 'или коснись кнопки' : 'или нажми R / ПРОБЕЛ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '14px' : '16px',
        color: '#bae6fd',
      })
      .setOrigin(0.5);
  }
}

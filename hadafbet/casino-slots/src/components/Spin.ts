import config from '../config';
import { clearColor } from '../helpers';
import options from '../options';
import type { Game } from '../scenes';
import { Sprite } from '.';

/** Shows the server result of a spin: balance, winning lines, win text and sounds. */
export class Spin {
  private scene: Game;

  constructor(scene: Game) {
    this.scene = scene;
    const result = options.pendingResult;
    options.pendingGrid = null;
    options.pendingResult = null;

    clearColor(scene);
    scene.audio.audioReels.stop();

    if (result) {
      if (typeof result.balance === 'number') {
        scene.setBalance(result.balance / 100);
      }
      const payout = result.payout / 100;
      options.win = payout;
      options.moneyWin = payout;
      if (payout > 0) {
        this.audioPlayWin();
        this.getLineArray(result.winningLines.map((win) => win.line));
        this.showWin(payout);
      } else {
        this.audioPlayLose();
      }
    }

    options.checkClick = false;
  }

  private getLineArray(lines: number[]) {
    if (!lines.length) return;
    for (const line of lines) {
      options.lineArray.push(
        new Sprite(
          this.scene,
          config.width / 2,
          config.height / 2,
          'line',
          `payline_${line}.png`,
        ),
      );
    }
  }

  /** Big win banner over the reels, removed on the next spin. */
  private showWin(payout: number) {
    this.scene.txtWin?.destroy();
    const text = this.scene.add.text(
      config.width / 2,
      config.height / 2 - 40,
      `WIN: ${payout.toFixed(2)} DZD`,
      {
        fontSize: '64px',
        color: '#ffe45c',
        fontFamily: 'PT Serif, serif',
        fontStyle: 'bold',
        stroke: '#4a1500',
        strokeThickness: 10,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        padding: { x: 26, y: 10 },
      },
    );
    text.setOrigin(0.5, 0.5).setDepth(100);
    this.scene.txtWin = text;
  }

  private audioPlayWin() {
    if (this.scene.audioMusicName === 'btn_music.png') {
      this.scene.audio.audioWin.play();
    }
  }

  private audioPlayLose() {
    if (this.scene.audioMusicName === 'btn_music.png') {
      this.scene.audio.audioLose.play();
    }
  }
}

import type { Game } from '../scenes';

/** Stops the win sound and removes the last win text before a new spin. */
export function removeTextWin(scene: Game) {
  scene.audioPlayButton();

  if (scene.audioMusicName === 'btn_music.png') {
    scene.audio.audioWin.stop();
    scene.audio.audioReels.play();
  }

  if (scene.txtWin) {
    scene.txtWin.destroy();
    scene.txtWin = undefined;
  }
}

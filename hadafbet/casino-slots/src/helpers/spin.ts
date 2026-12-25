import { requestSpin } from '../bridge';
import { Tween } from '../components/Tween';
import options from '../options';
import type { Game } from '../scenes';
import { setColor } from './color';
import { destroyLineArr } from './line';
import { removeTextWin } from './text';

/** Asks the HadafBet server for a result, then starts the reel animation with that result. */
export async function startSpin(scene: Game, auto = false): Promise<boolean> {
  if (options.checkClick) return false;

  const stake = options.coin * options.line;
  if (scene.valueMoney + 1e-9 < stake) {
    scene.showStatus('NOT ENOUGH BALANCE');
    return false;
  }

  options.checkClick = true;
  scene.showStatus('');
  setColor(scene);
  destroyLineArr();
  removeTextWin(scene);

  const coin = options.coin;
  const lines = options.line;

  try {
    const result = await requestSpin(coin, lines);
    options.pendingGrid = result.grid;
    options.pendingResult = result;
    if (auto) {
      scene.autoSpinTweens = new Tween(scene);
    } else {
      scene.baseSpinTweens = new Tween(scene);
    }
    return true;
  } catch {
    options.checkClick = false;
    scene.showStatus('SPIN FAILED - TRY AGAIN');
    return false;
  }
}

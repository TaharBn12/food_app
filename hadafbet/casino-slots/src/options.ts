import Phaser from 'phaser';

import type { Grid, SpinResult } from './bridge';
import type { Sprite } from './components';

export default {
  money: 0,
  txtSpin: 'SPIN',
  txtAutoSpin: 'AUTO',
  txtAuto: 5,
  moneyWin: 0,
  txtMaxBet: 'MAXBET',
  coin: 10,
  txtCoin: 'COIN',
  line: 1,
  txtLine: 'LINES',
  txtInfo: 'INFO',
  win: 0,
  lineArray: [] as Sprite[],
  result: [] as string[][],
  winningLines: [] as number[],
  i: 0,
  hsv: Phaser.Display.Color.HSVColorWheel(),

  // values symbols0 ==> symbols9 (same as src/games/phaser-slots.js on the server)
  payvalues: [
    [350, 525, 700],
    [175, 350, 525],
    [88, 175, 350],
    [88, 175, 350],
    [53, 88, 175],
    [35, 70, 123],
    [35, 53, 88],
    [35, 53, 70],
    [18, 35, 70],
    [11, 28, 63],
  ],

  // max payline 20
  payLines: [
    [
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
    ], // line 1
    [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 0],
    ], // line 2
    [
      [0, 2],
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 2],
    ], // line 3
    [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 1],
      [4, 0],
    ], // line 4
    [
      [0, 2],
      [1, 1],
      [2, 0],
      [3, 1],
      [4, 2],
    ], // line 5
    [
      [0, 1],
      [1, 0],
      [2, 0],
      [3, 0],
      [4, 1],
    ], // line 6
    [
      [0, 1],
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 1],
    ], // line 7
    [
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 2],
      [4, 2],
    ], // line 8
    [
      [0, 2],
      [1, 2],
      [2, 1],
      [3, 0],
      [4, 0],
    ], // line 9
    [
      [0, 1],
      [1, 2],
      [2, 1],
      [3, 0],
      [4, 1],
    ], // line 10
    [
      [0, 1],
      [1, 0],
      [2, 1],
      [3, 2],
      [4, 1],
    ], // line 11
    [
      [0, 0],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 0],
    ], // line 12
    [
      [0, 2],
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 2],
    ], // line 13
    [
      [0, 0],
      [1, 1],
      [2, 0],
      [3, 1],
      [4, 0],
    ], // line 14
    [
      [0, 2],
      [1, 1],
      [2, 2],
      [3, 1],
      [4, 2],
    ], // line 15
    [
      [0, 1],
      [1, 1],
      [2, 0],
      [3, 1],
      [4, 1],
    ], // line 16
    [
      [0, 1],
      [1, 1],
      [2, 2],
      [3, 1],
      [4, 1],
    ], // line 17
    [
      [0, 0],
      [1, 0],
      [2, 2],
      [3, 0],
      [4, 0],
    ], // line 18
    [
      [0, 2],
      [1, 2],
      [2, 0],
      [3, 2],
      [4, 2],
    ], // line 19
    [
      [0, 0],
      [1, 2],
      [2, 2],
      [3, 2],
      [4, 0],
    ], // line 20
  ],

  checkClick: false,
  pendingGrid: null as Grid | null,
  pendingResult: null as SpinResult | null,
  symbolHeight: 150,
  duration: 100,
  repeat: [5, 10, 15, 20, 25],
};

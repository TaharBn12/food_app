/** Two real-looking dice: CSS cubes thrown onto a table and landing on the given numbers. */
import { html } from './util.js';

// Where the pips of each number sit on a 3 by 3 grid.
const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
/** The turn [x, z] that brings each face to the top. Opposite faces add up to 7. */
const TOP = { 1: [90, 0], 2: [0, -90], 3: [0, 0], 4: [180, 0], 5: [0, 90], 6: [-90, 0] };
const turn = ([y, x, z]) => `rotateY(${y}deg) rotateX(${x}deg) rotateZ(${z}deg)`;
const rest = (value, yaw) => [yaw, ...TOP[value]];

const die = (value, i) => html`<div class="die-slot"><i class="die-shadow"></i><div class="die-move"><div class="die-tilt">
  <div class="die" data-turn="${rest(value, i ? 24 : -18).join()}" style="transform:${turn(rest(value, i ? 24 : -18))}">
    <b class="core x"></b><b class="core y"></b><b class="core z"></b>
    ${[1, 2, 3, 4, 5, 6].map((n) => html`<span class="face f${n}">${PIPS[n].map((cell) => html`<i style="grid-area:${Math.ceil(cell / 3)}/${((cell - 1) % 3) + 1}"></i>`)}</span>`)}
  </div></div></div></div>`;

export const diceTable = () => html`<div class="dice-table" dir="ltr">${[3, 4].map(die)}</div>`;

/** Throws the dice so they stop on `values`. Resolves when both are still. */
export function throwDice(table, values) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return Promise.all([...table.querySelectorAll('.die-slot')].map((slot, i) => {
    const cube = slot.querySelector('.die');
    const from = cube.dataset.turn.split(',').map(Number);
    const to = rest(values[i], Math.round(Math.random() * 60 - 30));
    cube.dataset.turn = to.join();
    cube.style.transform = turn(to);
    if (still) return null;
    const timing = { duration: 1500 + i * 180, fill: 'backwards' };
    const side = i ? 1 : -1;
    const fall = (x, y, offset, easing) => ({ transform: `translate(${x}px, ${y}px)`, offset, easing });
    const up = 'cubic-bezier(.2,.7,.4,1)', down = 'cubic-bezier(.6,0,.9,.5)';
    slot.querySelector('.die-move').animate([
      fall(150 - side * 20, -40, 0, down), fall(side * 34, 0, 0.34, up), fall(side * 16, -62, 0.54, down),
      fall(side * 6, 0, 0.72, up), fall(side * 2, -18, 0.85, down), fall(0, 0, 1),
    ], timing);
    slot.querySelector('.die-shadow').animate([
      { transform: 'translateX(120px) scale(.4)', opacity: 0.2 }, { transform: 'none', opacity: 1, offset: 0.34 },
      { transform: 'scale(.6)', opacity: 0.4, offset: 0.54 }, { transform: 'none', opacity: 1, offset: 0.72 },
      { transform: 'scale(.85)', opacity: 0.7, offset: 0.85 }, { transform: 'none', opacity: 1 },
    ], timing);
    // Whole extra turns spin the cube in the air without changing where it lands.
    const spin = [to[0] + 360 * side, to[1] + 1080, to[2] + 720 * side];
    return cube.animate([{ transform: turn(from) }, { transform: turn(spin) }], { ...timing, easing: 'cubic-bezier(.25,.6,.35,1)' }).finished.catch(() => {});
  }));
}

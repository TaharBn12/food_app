/**
 * The penalty scene: photos of a stadium and one goalkeeper in three poses.
 * All places are percentages of the scene, measured on img/goal.webp.
 */
import { html } from './util.js';

const CORNERS = { left: 'اليسار', center: 'الوسط', right: 'اليمين' };
/** Where a shot at each corner crosses the line. */
const AIM = { left: [18, 37], center: [50, 47], right: [82, 37] };
const SPOT = { left: '50%', top: '89%', width: '9%', rotate: '0deg' };
const READY = { left: '50%', top: '37.5%' };

export const penaltyStage = () => html`<div class="pitch" dir="ltr">
  <img class="backdrop" src="img/goal.webp" alt="" width="1000" height="750">
  <div class="aims">${Object.entries(CORNERS).map(([id, name]) => html`<label><input type="radio" name="corner" value="${id}" ${id === 'right' && html`checked`}><span><b aria-hidden="true">◎</b>${name}</span></label>`)}</div>
  <div class="keeper" aria-hidden="true">
    <img class="ready" src="img/keeper-ready.webp" alt="" width="460" height="520">
    <img class="catch" src="img/keeper-catch.webp" alt="" width="251" height="520">
    <img class="dive" src="img/keeper-dive.webp" alt="" width="463" height="322"></div>
  <img class="ball" src="img/ball.webp" alt="" width="140" height="140">
  <i class="ripple" aria-hidden="true"></i>
  <output class="call" dir="rtl" role="status"></output></div>`;

const place = ([x, y], size, turn) => ({ left: `${x}%`, top: `${y}%`, width: `${size}%`, rotate: `${turn}deg` });

/** Plays one kick at `corner` with the keeper going to `side`. Resolves when the ball is at rest. */
export async function kick(pitch, corner, side, scored) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (selector) => pitch.querySelector(selector);
  const ball = $('.ball'), keeper = $('.keeper'), call = $('.call'), ripple = $('.ripple');
  for (const el of [ball, keeper, ripple]) el.getAnimations().forEach((a) => a.cancel());
  pitch.classList.remove('goal', 'saved');
  call.textContent = '';
  Object.assign(ball.style, SPOT);
  keeper.className = 'keeper';
  keeper.removeAttribute('style');
  pitch.classList.add('kicking');

  const move = (el, frames, duration, easing = 'linear', delay = 0) => {
    Object.assign(el.style, frames.at(-1));
    return still ? null : el.animate(frames, { duration, easing, delay, fill: 'backwards' }).finished.catch(() => {});
  };
  const [x, y] = AIM[corner];
  const direction = Math.sign(x - 50);

  // The keeper leaps a moment after the kick.
  const leap = () => {
    keeper.className = `keeper ${side === 'center' ? 'catch' : 'dive'} ${side}`;
    if (side === 'center') return;
    const end = { left: side === 'right' ? '70%' : '30%', top: '32%' };
    Object.assign(keeper.style, end);
    if (!still) keeper.animate([READY, { left: side === 'right' ? '62%' : '38%', top: '30%', offset: 0.6 }, end], { duration: 420, easing: 'ease-out' });
  };
  if (still) leap();
  else setTimeout(leap, 140);

  // The ball rises in an arc and shrinks with distance.
  await move(ball, [SPOT, place([(50 + x) / 2, Math.min(y, 55) - 9], 7, direction * 200), place([x, y], 5.6, direction * 400)], 620, 'cubic-bezier(.3,.5,.7,1)');

  if (scored) {
    pitch.classList.add('goal');
    Object.assign(ripple.style, { left: `${x}%`, top: `${y}%` });
    ripple.animate?.([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(2.4)', opacity: 0 }], { duration: still ? 0 : 600 });
    call.textContent = 'هـــدف!';
    // Into the back of the net, then down.
    await move(ball, [place([x, y], 5.6, direction * 400), place([x + direction * 2, y - 2], 5, direction * 470), place([x, 63], 5, direction * 560), place([x - direction, 61], 5, direction * 590), place([x - direction * 2, 63], 5, direction * 620)], 800, 'ease-in');
  } else {
    pitch.classList.add('saved');
    call.textContent = 'تصدّى الحارس!';
    // Held against the chest in the middle; pushed off the gloves onto the grass at the sides.
    const rest = direction
      ? [place([x - direction * 7, y - 6], 6.4, direction * 250), place([x - direction * 13, 76], 7.6, direction * 80), place([x - direction * 16, 70], 7.4, 0), place([x - direction * 18, 76], 7.6, -60)]
      : [place([x, y + 1], 5.8, 30), place([x, y], 5.6, 0)];
    await move(ball, [place([x, y], 5.6, direction * 400), ...rest], direction ? 850 : 450);
  }
  pitch.classList.remove('kicking');
}

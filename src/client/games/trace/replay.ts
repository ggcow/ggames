// Lecteur de replay : rejoue le chemin final d'une partie, sans les directions annulées, avec lecture automatique.

import { keptMoves } from '../../../shared/games/moves.ts';
import { decodeActions, playActions } from '../../../shared/games/trace/definition.ts';
import { initialState, type Level } from '../../../shared/games/trace/rules.ts';
import { h, replaceChildren } from '../../platform/dom.ts';
import { renderBoard } from './board.ts';

const STEP_MS = 600;

export function mountTraceReplay(host: HTMLElement, level: Level, replay: string): () => void {
  const actions = keptMoves(decodeActions(replay) ?? []);
  const states = playActions(level, actions) ?? [initialState(level)];
  let index = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  const boardHost = h('div', { class: 'board-host' });
  const slider = h('input', { type: 'range', attrs: { min: '0', max: String(states.length - 1), value: '0' } });
  const playButton = h('button', { class: 'btn primary' });

  const render = () => {
    slider.value = String(index);
    playButton.textContent = timer ? '⏸' : '▶';
    renderBoard(boardHost, level, states[index] ?? initialState(level), {
      width: (host.clientWidth || window.innerWidth) - 16,
    });
  };

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  const goTo = (target: number) => {
    index = Math.max(0, Math.min(states.length - 1, target));
    if (index === states.length - 1) stop();
    render();
  };

  const jump = (target: number) => {
    stop();
    goTo(target);
  };

  const toggle = () => {
    if (timer) {
      stop();
      return render();
    }
    if (index === states.length - 1) index = 0;
    timer = setInterval(() => goTo(index + 1), STEP_MS);
    render();
  };

  slider.addEventListener('input', () => jump(Number(slider.value)));
  playButton.addEventListener('click', toggle);

  replaceChildren(
    host,
    h('div', { class: 'table' }, boardHost),
    slider,
    h(
      'div',
      { class: 'controls' },
      h('button', { class: 'btn', on: { click: () => jump(0) } }, '⏮'),
      h('button', { class: 'btn', on: { click: () => jump(index - 1) } }, '◀'),
      playButton,
      h('button', { class: 'btn', on: { click: () => jump(index + 1) } }, '▶|'),
    ),
  );
  render();
  return stop;
}

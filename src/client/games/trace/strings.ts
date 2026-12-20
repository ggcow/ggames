import { defineStrings } from '../../platform/i18n.ts';

export const TRACE_STRINGS = defineStrings({
  fr: {
    name: 'Tracé',
    tagline: "Donne une direction au trait : il file jusqu'au bout et remplit toutes les cases.",
    level: (n: number) => `Niveau ${n}`,
    moves: (n: number) => (n === 1 ? '1 direction' : `${n} directions`),
    hint: "Flèches du clavier, glissement, ou toucher une case alignée avec la tête : le trait file jusqu'à l'obstacle. Remplis toutes les cases.",
    undo: '↶ Annuler',
    restart: '⟲ Recommencer',
    board: 'Plateau de Tracé',
  },
  zh: {
    name: '轨迹',
    tagline: '给线条一个方向：它会一直滑到尽头，填满所有格子。',
    level: (n: number) => `第 ${n} 关`,
    moves: (n: number) => `${n} 步`,
    hint: '键盘方向键、在棋盘上滑动，或点击与线头同行同列的格子：线条会一直滑到障碍前。填满所有空格。',
    undo: '↶ 撤销',
    restart: '⟲ 重来',
    board: '轨迹棋盘',
  },
});

export type TraceStrings = (typeof TRACE_STRINGS)['fr'];

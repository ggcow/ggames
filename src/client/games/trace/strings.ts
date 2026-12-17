import { defineStrings } from '../../platform/i18n.ts';

export const TRACE_STRINGS = defineStrings({
  fr: {
    name: 'Tracé',
    tagline: "Donne une direction au trait : il file jusqu'au bout et remplit toutes les cases.",
    level: (n: number) => `Niveau ${n}`,
    moves: (n: number) => (n === 1 ? '1 direction' : `${n} directions`),
    hint: "Flèches, glissement ou boutons : le trait file jusqu'à l'obstacle. Remplis toutes les cases.",
    undo: '↶ Annuler',
    restart: '⟲ Recommencer',
    board: 'Plateau de Tracé',
    up: 'Haut',
    down: 'Bas',
    left: 'Gauche',
    right: 'Droite',
  },
  zh: {
    name: '轨迹',
    tagline: '给线条一个方向：它会一直滑到尽头，填满所有格子。',
    level: (n: number) => `第 ${n} 关`,
    moves: (n: number) => `${n} 步`,
    hint: '方向键、滑动或按钮：线条会一直滑到障碍前。填满所有空格。',
    undo: '↶ 撤销',
    restart: '⟲ 重来',
    board: '轨迹棋盘',
    up: '上',
    down: '下',
    left: '左',
    right: '右',
  },
});

export type TraceStrings = (typeof TRACE_STRINGS)['fr'];

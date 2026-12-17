import { defineStrings } from '../../platform/i18n.ts';

export const NONOGRAM_STRINGS = defineStrings({
  fr: {
    name: 'Nonogrammes',
    tagline: "Noircis les cases d'après les nombres de chaque ligne et de chaque colonne.",
    level: (n: number) => `Niveau ${n}`,
    hint: 'Toucher ou glisser : noircir → croiser → vider. Clic droit : croix.',
    hintClue: 'Les nombres comptent les cases noires à la suite.',
    undo: '↶ Annuler',
    restart: '⟲ Recommencer',
    cell: (row: number, col: number) => `Ligne ${row}, colonne ${col}`,
    empty: 'vide',
    black: 'noire',
    crossed: 'croisée',
    rowClue: (row: number, clue: string) => `Ligne ${row} : ${clue}`,
    colClue: (col: number, clue: string) => `Colonne ${col} : ${clue}`,
  },
  zh: {
    name: '数织',
    tagline: '根据每行每列的数字，涂黑相应的格子。',
    level: (n: number) => `第 ${n} 关`,
    hint: '点一下或滑动：涂黑 → 打叉 → 清空。右键：打叉。',
    hintClue: '数字表示连续黑格的数量。',
    undo: '↶ 撤销',
    restart: '⟲ 重来',
    cell: (row: number, col: number) => `第 ${row} 行，第 ${col} 列`,
    empty: '空格',
    black: '黑色',
    crossed: '打叉',
    rowClue: (row: number, clue: string) => `第 ${row} 行：${clue}`,
    colClue: (col: number, clue: string) => `第 ${col} 列：${clue}`,
  },
});

export type NonogramStrings = (typeof NONOGRAM_STRINGS)['fr'];

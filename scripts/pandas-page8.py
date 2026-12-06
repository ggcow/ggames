"""Vérifie la page 8 de Pandas : grilles 12 × 12, bosquets connectés, résolubles par déduction humaine.

Les grilles ont été produites hors du projet avec `queens-generator` (solveur de déduction) et
`masonomara/star-battle` (générateur et score de difficulté), puis enregistrées dans `levels.ts`.
Ce script ne génère rien : il contrôle ce qui est livré.

Prérequis : `python -m pip install queens-generator==0.1.0`
Usage : `python scripts/pandas-page8.py`
"""

from pathlib import Path
import re
import sys

from speed_stars.core import EMPTY_CELL_VALUE
from speed_stars.generate import solve_speed_stars

LEVELS = Path(__file__).resolve().parent.parent / 'src/shared/games/pandas/levels.ts'
FIRST = 141
LAST = 160
SIZE = 12
MIN_REGION = 3


def connected(cells: list[tuple[int, int]]) -> bool:
    seen = {cells[0]}
    stack = [cells[0]]
    while stack:
        x, y = stack.pop()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if (nx, ny) in seen or not (0 <= nx < SIZE and 0 <= ny < SIZE):
                continue
            if (nx, ny) in cells:
                seen.add((nx, ny))
                stack.append((nx, ny))
    return len(seen) == len(set(cells))


def main() -> int:
    texts = re.findall(r"^  '([^']+)',?$", LEVELS.read_text(encoding='utf-8'), re.MULTILINE)
    if len(texts) < LAST:
        print(f'{LAST} niveaux attendus, {len(texts)} trouvés', file=sys.stderr)
        return 1

    failures = 0
    for level in range(FIRST, LAST + 1):
        rows = texts[level - 1].split('.')
        if len(rows) != SIZE or any(len(row) != SIZE for row in rows):
            print(f'niveau {level} : grille de mauvaise taille', file=sys.stderr)
            failures += 1
            continue
        regions: dict[str, list[tuple[int, int]]] = {}
        for x, row in enumerate(rows):
            for y, letter in enumerate(row):
                regions.setdefault(letter, []).append((x, y))
        if len(regions) != SIZE:
            print(f'niveau {level} : {len(regions)} bosquets', file=sys.stderr)
            failures += 1
            continue
        for letter, cells in regions.items():
            if len(cells) < MIN_REGION or not connected(cells):
                print(f'niveau {level} : bosquet {letter} invalide', file=sys.stderr)
                failures += 1
        grid = [[EMPTY_CELL_VALUE] * SIZE for _ in range(SIZE)]
        zone = [[ord(letter) - ord('a') for letter in row] for row in rows]
        result = solve_speed_stars(grid, zone, 1, False)
        if result.status != 'solved':
            print(f'niveau {level} : non résolu par déduction', file=sys.stderr)
            failures += 1
            continue
        print(f'niveau {level} : {result.rounds} passes, {result.cell_deductions} déductions cellulaires')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())

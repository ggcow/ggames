# Plan — Monnaies & cosmétiques

> Plan d'implémentation, à exécuter dans l'ordre. Chaque tâche est indépendante en lecture mais dépend de celles
> qui la précèdent. Toute modification passe `npm run check` (Biome + typecheck + build + tests Vitest).

## 1. Objectif

Ajouter deux monnaies gagnées en jouant, et les premiers usages cosmétiques (badges, animation de victoire),
sans rien casser de l'existant.

## 2. Décisions verrouillées

- **Deux monnaies**, partagées sur tous les jeux (une seule économie globale) :
  - **pièces** (`coins`) : chaque victoire.
  - **diamants** (`diamonds`) : moments rares uniquement — score parfait, record du niveau battu, première victoire.
- **Récompenses calculées côté serveur uniquement.** Le client ne déclare jamais un gain : le serveur le déduit de la
  partie rejouée.
- **Annonce broadcast** (« célébration ») seulement sur un gain de diamants, jamais sur une simple victoire, avec un
  cooldown par joueur pour éviter le spam.
- **Animation de victoire de base** : gratuite, toujours montrée au gagnant. Des animations « mieux » seront
  achetables plus tard (phase 2).
- **Badges / style du pseudo** : hybride — la progression débloque des badges sobres gratuits, les diamants
  achèteront les versions « luxe » (phase 2).

## 3. Principes techniques (à respecter impérativement)

1. TypeScript strict, aucun `any`, aucun contournement du compilateur ou de Biome.
2. Le schéma SQLite évolue **uniquement en ajoutant une étape à la fin** de `MIGRATIONS` dans `schema.ts`.
   Ne jamais modifier une étape existante.
3. Les montants de récompense vivent dans **un seul fichier de constantes** (voir T1), jamais dispersés.
4. Chaque règle nouvelle a son test Vitest (récompenses, cooldown, parsing, migration).
5. `PlayerInfo` (données publiques d'un joueur) ne contient **pas** les soldes. Seul `Account` (le compte de son
   propriétaire) les porte. Un solde ne se montre qu'à son propriétaire.

## 4. Vue d'ensemble des changements par couche

| Couche  | Fichier                                    | Changement                                                                                                          |
| ------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| partagé | `src/shared/platform/protocol.ts`          | `Account` + `coins`/`diamonds`, `Reward`, `CelebrationNotice`, `SubmitRunResponse` enrichi, nouveau `ServerMessage` |
| partagé | `src/shared/platform/economy.ts` (nouveau) | constantes des récompenses                                                                                          |
| serveur | `src/worker/platform/schema.ts`            | migration : colonnes `coins`, `diamonds` sur `players`                                                              |
| serveur | `src/worker/platform/store.ts`             | lire/écrire les soldes, détecter la première victoire                                                               |
| serveur | `src/worker/platform/throttle.ts`          | `CelebrateThrottle` (cooldown par joueur)                                                                           |
| serveur | `src/worker/platform/world.ts`             | calcul des récompenses dans `submitRun`, diffusion `celebrate`                                                      |
| client  | `src/client/platform/api.ts`               | aucun changement de route nécessaire (types partagés)                                                               |
| client  | `src/client/platform/app.ts`               | traiter `celebrate` → bandeau global                                                                                |
| client  | `src/client/platform/strings.ts`           | libellés fr + zh                                                                                                    |
| client  | `src/client/platform/screens/hub.ts`       | afficher le solde dans l'en-tête du compte                                                                          |
| client  | `src/client/platform/screens/play.ts`      | afficher la récompense à la victoire                                                                                |

---

## 5. Tâches

### T1 — Constantes et types partagés

**Fichier nouveau** : `src/shared/platform/economy.ts`

Contenu attendu (valeurs initiales, ajustables ici uniquement) :

```ts
export const COINS_PER_WIN = 10;
export const DIAMOND_PERFECT = 3;
export const DIAMOND_RECORD = 2;
export const DIAMOND_FIRST_WIN = 1;
export const CELEBRATE_COOLDOWN_MS = 60_000;
export type DiamondReason = 'perfect' | 'record' | 'firstWin';
```

**Fichier** : `src/shared/platform/protocol.ts`

1. `Account` gagne deux champs, en plus de ce qu'il a déjà :

```ts
export interface Account extends PlayerInfo {
  login: string;
  coins: number;
  diamonds: number;
}
```

2. Ajouter le type de récompense et enrichir `SubmitRunResponse` :

```ts
export interface Reward {
  coins: number;
  diamonds: number;
  reasons: DiamondReason[];
}

export interface SubmitRunResponse {
  run: RunSummary;
  records: RecordEntry[];
  reward: Reward;
  balances: { coins: number; diamonds: number };
}
```

3. Ajouter la notice de célébration et l'étendre dans `ServerMessage` :

```ts
export interface CelebrationNotice {
  player: PlayerId;
  name: string;
  game: GameId;
  key: string;
  reason: DiamondReason;
  at: number;
}
```

Ajouter dans l'union `ServerMessage` :

```ts
| { type: 'celebrate'; celebration: CelebrationNotice }
```

4. Ajouter le parsing de ce message dans `parseServerMessage` (même modèle que `parseReaction`) et une fonction
   `parseCelebration`. Valider `game` avec `isGameId`, `key` avec `isShortString`, `reason` parmi les trois valeurs.

**Tests** : parsing d'un `celebrate` valide, rejet d'un `reason` inconnu, d'un `game` invalide.

**Critère d'acceptation** : `npm run typecheck` passe, les tests de parsing passent.

---

### T2 — Migration du schéma

**Fichier** : `src/worker/platform/schema.ts`

Ajouter **une nouvelle étape à la fin** du tableau `MIGRATIONS` (ne rien modifier avant) :

```sql
ALTER TABLE players ADD COLUMN coins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN diamonds INTEGER NOT NULL DEFAULT 0;
```

`SCHEMA_VERSION` s'ajuste tout seul (`MIGRATIONS.length`).

**Tests** : une migration appliquée sur une base vide donne les deux colonnes à `0` ; l'ancien code (sans les
colonnes) continue de passer les étapes existantes sans erreur.

**Critère d'acceptation** : les tests de migration passent ; `npm run check` passe.

---

### T3 — Accès aux données (`store.ts`)

**Fichier** : `src/worker/platform/store.ts`

1. `AccountRow` gagne `coins: number` et `diamonds: number`.
2. `toAccount` les recopie dans l'objet retourné.
3. `findAccount` et `findCredentials` ajoutent `coins, diamonds` à leur `SELECT`.
4. `insertPlayer` insère `coins` et `diamonds` à `0` (étendre la liste de colonnes et les valeurs).
5. Ajouter `addRewards(player: PlayerId, coins: number, diamonds: number)` qui incrémente :

```sql
UPDATE players SET coins = coins + ?, diamonds = diamonds + ? WHERE id = ?
```

6. Ajouter `hasWon(game: GameId, player: PlayerId, key: string): boolean` :

```sql
SELECT 1 FROM runs WHERE game = ? AND player = ? AND key = ? AND status = 'won' LIMIT 1
```

7. Ajouter `balances(id: PlayerId): { coins: number; diamonds: number }` qui lit les deux colonnes.

**Tests** : `addRewards` incrémente depuis un solde non nul, `hasWon` vaut `false` avant une première victoire et
`true` après, `balances` renvoie les bonnes valeurs.

**Critère d'acceptation** : tests store passent ; `findAccount` renvoie bien les soldes.

---

### T4 — Cooldown de célébration (`throttle.ts`)

**Fichier** : `src/worker/platform/throttle.ts`

Ajouter `CelebrateThrottle` sur le modèle de `ReactionThrottle` (cooldown par joueur) :

```ts
export class CelebrateThrottle {
  constructor(cooldownMs: number) {}
  allow(player: string, now: number): boolean;
}
```

L'instancier dans `World` avec `CELEBRATE_COOLDOWN_MS` (aux côtés de `reactionThrottle`, `chatThrottle`).

**Tests** : `allow` passe la première fois, refuse dans la fenêtre, repasse après.

**Critère d'acceptation** : tests passent.

---

### T5 — Calcul et attribution des récompenses (`world.ts`)

**Fichier** : `src/worker/platform/world.ts`, méthode `submitRun`.

Ordre exact des opérations (la partie a déjà été rejouée par `verifiedRun`) :

1. Après `const run = this.verifiedRun(...)`, si `run.status !== 'won'` : la récompense est
   `{ coins: 0, diamonds: 0, reasons: [] }`, aucun changement de solde, aucun broadcast. Continuer normalement.

2. Si `won`, calculer **avant** `insertRun` :
   - `firstWin` = `!this.store.hasWon(game.id, me.id, key)` (vrai seulement si le joueur n'avait jamais gagné cette clé).
   - `perfect` = `game.bestPossible(key) === run.value`.
   - `record` = le score bat **strictement** le meilleur score global précédent de la clé. Récupérer le record
     actuel (`this.store.records(game.id, game.scoreOrder, key)[key]?.[0]`) ; `record` vaut vrai s'il n'existe pas,
     ou si `run.value` est strictement meilleur (ordre `asc` → plus petit, `desc` → plus grand). Une égalité n'est
     **pas** un record.

3. Construire `reward` :
   - `coins = COINS_PER_WIN`.
   - `diamonds = DIAMOND_PERFECT (si perfect) + DIAMOND_RECORD (si record) + DIAMOND_FIRST_WIN (si firstWin)`.
   - `reasons` = liste des raisons déclenchées, dans l'ordre de priorité `perfect`, `record`, `firstWin`.

4. `this.store.insertRun(run)` (existant), puis `this.store.deleteSavedRun(...)` (existant).

5. Si `reward.coins > 0 || reward.diamonds > 0` : `this.store.addRewards(me.id, reward.coins, reward.diamonds)`.

6. Si `reward.diamonds > 0` **et** `this.celebrateThrottle.allow(me.id, now)` : diffuser
   `this.broadcast({ type: 'celebrate', celebration: { player: me.id, name: me.name, game: game.id, key, reason: reward.reasons[0], at: now } })`.
   `reason` affiché = la première raison (priorité la plus forte).

7. Répondre avec `balances` frais :

```ts
return ok({ run: summary, records, reward, balances: this.store.balances(me.id) });
```

**Tests** (récompenses) : victoire simple → 10 pièces, 0 diamant ; première victoire → +1 diamant ; score parfait →
+3 diamants ; record battu → +2 diamants ; plusieurs raisons cumulées ; défaite → aucune récompense ; égalité avec le
record → pas de diamant « record ».

**Tests** (broadcast) : un gain de diamants diffuse un `celebrate` ; le cooldown bloque une seconde diffusion dans la
fenêtre ; une victoire sans diamant ne diffuse rien.

**Critère d'acceptation** : tests passent, `npm run check` passe.

---

### T6 — Libellés (`strings.ts`)

**Fichier** : `src/client/platform/strings.ts`

Ajouter dans **les deux langues** (`fr` et `zh`), sur le modèle des clés existantes :

- `coins` (ex. fr « pièces », zh « 金币 »)
- `diamonds` (ex. fr « diamants », zh « 钻石 »)
- `rewardCoins(n)` et `rewardDiamonds(n)` (lignes de gain, ex. fr `+${n} pièces`)
- `celebratePerfect(name)`, `celebrateRecord(name)`, `celebrateFirstWin(name)` — textes du bandeau global, avec le
  pseudo du joueur (ex. fr `« ${name} » a fait un score parfait !`)

**Critère d'acceptation** : `npm run typecheck` passe (les deux langues ont les mêmes clés, c'est garanti par
`defineStrings`).

---

### T7 — Bandeau global de célébration (`app.ts`)

**Fichier** : `src/client/platform/app.ts`, méthode `onLiveMessage`.

Ajouter, en début de méthode :

```ts
if (message.type === 'celebrate') {
  this.showCelebration(message.celebration);
  return;
}
```

Ajouter `showCelebration(notice: CelebrationNotice)` : affiche un bandeau temporaire (toast), visible où que soit le
joueur (menu, autre jeu, salon), reprenant `t.celebrate*` selon `notice.reason`, avec le pseudo `notice.name`. Utiliser
les helpers d'interface existants (`toast` dans `ui.ts`, ou un conteneur dédié si le toast actuel ne suffit pas).

**Note** : le gagnant lui-même voit **aussi** son animation de victoire (voir T8) ; le bandeau broadcast le concerne
aussi, c'est voulu.

**Tests** : le message `celebrate` est routé vers `showCelebration` sans toucher aux autres branches.

**Critère d'acceptation** : un `celebrate` reçu affiche le bandeau, les autres messages restent inchangés.

---

### T8 — Solde dans l'accueil et récompense à la victoire

**Fichier** : `src/client/platform/screens/hub.ts`, fonction `account()` (l'en-tête du compte).

Afficher, à côté du pseudo, les deux soldes de `ctx.me` : `ctx.me.coins` et `ctx.me.diamonds` (ex. deux petites
étiquettes « 🪙 10 » et « 💎 5 »). `ctx.me` est un `Account`, donc les champs existent après T1.

**Fichier** : `src/client/platform/screens/play.ts`, fonction `showResult`.

- `showResult` est appelée avec `({ run, records })` à la ligne ~468 ; l'étendre pour recevoir aussi `reward`.
- Afficher, dans la modale de victoire, la récompense gagnée (`+10 pièces`, `+3 diamants`) à l'aide de
  `t.rewardCoins` / `t.rewardDiamonds`.
- Conserver l'animation de victoire de base existante (l'emoji `🎉` / `💎` de la modale). Ne pas en créer d'autre
  dans cette tâche.

**Tests** : la modale de victoire affiche les pièces et les diamants du `reward`.

**Critère d'acceptation** : à l'écran, après une victoire, on voit le gain ; le solde de l'accueil a augmenté en
conséquence (vérifié manuellement sur le serveur de dev `npm run dev`).

---

## 6. Phase 2 (à spécifier plus tard, ne pas implémenter maintenant)

- Catalogue de cosmétiques dans `src/shared` (comme `avatars.ts`) : id, type, prix (monnaie + montant), jeu ciblé ou
  transversal.
- Routes d'achat et d'équipement : `POST /api/me/cosmetics`, `POST /api/me/cosmetics/equip` + colonnes/table en
  migration.
- Animations de victoire achetables (remplacer l'effet de base selon le cosmétique équipé).
- Badges « luxe » achetés en diamants (les badges sobres de progression restent gratuits).
- Rendu des cosmétiques dans `Presence` / `PlayerInfo` pour les montrer aux autres (avatar habillé, badge, animation).

## 7. Ordre d'exécution et dépendances

T1 → T2 → T3 → T4 → T5 (serveur complet), puis T6 → T7 → T8 (client).

T1 et T2 peuvent être faites en parallèle. T6, T7, T8 dépendent de T1. T5 dépend de T1, T3, T4.

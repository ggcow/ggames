# Plan — Animations de victoire et célébrations

> Plan d'implémentation, à exécuter dans l'ordre. Chaque tâche passe `npm run check` (Biome + types + build + tests).
> Aucune animation de ce plan ne doit dépendre d'une ressource externe : tout est servi par le projet.

## 1. Constat

Aujourd'hui, une victoire affiche un emoji dans la modale de fin de partie. Un gain de diamants diffuse un
`toast` global de 2,2 secondes, avec le pseudo mais sans le jeu ni le niveau. C'est un placeholder.

L'objectif est un système qui accepte d'abord une animation simple, puis des effets Canvas 2D et WebGL, sans
réécrire la plateforme à chaque étape. Le modèle doit donc être posé maintenant, même si le premier rendu reste
un emoji.

## 2. Décisions verrouillées

- **Le serveur décide, le client rend.** Le serveur calcule la récompense et l'animation associée. Le client ne
  déclare jamais un gain ni un cosmétique.
- **Une animation de base gratuite** existe toujours. Elle ne dépend ni du WebGL ni du réseau.
- **Trois niveaux de rendu**, choisis automatiquement :
  1. `dom` : emoji et CSS, disponible partout ;
  2. `canvas` : particules en Canvas 2D ;
  3. `shader` : WebGL 1, avec repli immédiat sur `canvas` puis `dom`.
- **Jamais de WebGL obligatoire.** WeChat iOS 15+ et Chromium 100+ sont la cible ; un contexte perdu, une
  compilation de shader échouée ou une mémoire insuffisante retombe silencieusement sur le rendu inférieur.
- **Pas d'animation plein écran qui bloque le jeu.** Un effet dure 2 à 4 secondes, se ferme au toucher, et ne
  capture pas les entrées une fois terminé.
- **Respect de `prefers-reduced-motion`** : rendu statique et texte, sans particules ni secousses.
- **Une seule célébration à la fois**, les autres sont mises en file puis fusionnées si elles arrivent trop vite.
- **Aucun asset lourd dans le bundle initial.** Les shaders sont de petites chaînes, compilées seulement au
  premier usage.
- **Le niveau affiché fait partie du message.** Une célébration dit qui, quel jeu, quel niveau et pourquoi
  (parfait, record, première victoire).

## 3. Architecture cible

```
src/shared/platform/animations.ts      catalogue partagé : ids, libellés, palier, durée, prix éventuel
src/shared/platform/protocol.ts        CelebrationNotice enrichi, animation équipée dans Account
src/client/platform/effects/
  effect.ts                            interface VictoryEffect et contexte de rendu
  capabilities.ts                      détection DOM / Canvas 2D / WebGL 1, une fois par session
  dom.ts                               effet de base : emoji, halo CSS, texte
  canvas.ts                            particules Canvas 2D
  shader.ts                            rendu WebGL 1, shaders embarqués, gestion context lost
  overlay.ts                           plein écran, file d'attente, fermeture, aria-live
  catalog.ts                           association id -> fabrique de rendu
```

### Interface commune

```ts
export interface VictoryEffectContext {
  playerName: string;
  gameId: GameId;
  gameName: string;
  levelLabel: string;
  reason: DiamondReason;
  reducedMotion: boolean;
}

export interface VictoryEffect {
  /** Monte l'effet dans `host` et renvoie sa durée réelle et sa fonction de nettoyage. */
  mount(host: HTMLElement, ctx: VictoryEffectContext): { durationMs: number; dispose: () => void };
}
```

Un effet ne connaît ni l'API, ni le score, ni la navigation. Il ne fait que rendre un contexte déjà validé.

### Catalogue partagé

```ts
export const ANIMATIONS = {
  base: { id: 'base', tier: 'dom', durationMs: 2600, price: 0 },
  coins: { id: 'coins', tier: 'canvas', durationMs: 3000, price: 40 },
  diamonds: { id: 'diamonds', tier: 'shader', durationMs: 3400, price: 120 },
} as const;
```

Le premier rendu livré est `base`. Les autres ids existent dans le catalogue dès maintenant pour que le protocole,
la validation et les tests ne changent pas quand les rendus arrivent.

## 4. Compatibilité et dégradation

| Palier   | Détection                                                        | Repli si échec |
| -------- | ---------------------------------------------------------------- | -------------- |
| `dom`    | toujours vrai                                                    | —              |
| `canvas` | `canvas.getContext('2d')` non nul                                | `dom`          |
| `shader` | `canvas.getContext('webgl')` non nul, shader compilé, pas réduit | `canvas`       |

Règles supplémentaires :

- Tester `webgl` avant `webgl2` : la cible la plus large est WebGL 1.
- Limiter le `devicePixelRatio` à 2 et la taille du canvas à la fenêtre visible.
- Écouter `webglcontextlost` : arrêter la boucle et rejouer l'effet en `canvas` ou `dom`.
- Suspendre la boucle quand `document.visibilityState === 'hidden'`.
- Plafonner les particules (ex. 80) et la durée ; aucun `requestAnimationFrame` ne survit à `dispose`.
- Désactiver les flashs rapides : jamais plus de 3 changements d'intensité par seconde.
- Prévoir un paramètre de test `?effects=dom|canvas|shader` pour la matrice manuelle.

## 5. Données et économie

### Phase A — aucune migration

L'animation de base est implicite. `CelebrationNotice` transporte déjà `game` et `key` ; on ajoute seulement
`animation: VictoryAnimationId` avec une valeur par défaut `base` côté serveur, et le client résout le nom du jeu
et du niveau avec ses registres existants.

### Phase B — cosmétiques achetés en diamants

Migration à ajouter **à la fin** de `MIGRATIONS`, jamais dans une étape existante :

```sql
CREATE TABLE player_animations (
  player TEXT NOT NULL REFERENCES players(id),
  animation TEXT NOT NULL,
  acquired INTEGER NOT NULL,
  PRIMARY KEY (player, animation)
);
ALTER TABLE players ADD COLUMN victory_animation TEXT NOT NULL DEFAULT 'base';
```

Routes proposées :

- `GET /api/me/animations` : catalogue possédé + animation équipée ;
- `POST /api/me/animations/buy` : achète un id du catalogue, prix en diamants, transaction unique ;
- `POST /api/me/animations/equip` : équipe un id possédé.

Le serveur valide l'id contre `ANIMATIONS`, vérifie le solde, débite et écrit la possession dans la même
opération. Un achat ou une équipement invalide ne modifie rien.

## 6. Tâches

### T1 — Célébration utile avant tout rendu avancé

Remplacer le texte actuel par un bandeau qui nomme le jeu et le niveau :

```ts
`« ${name} » a battu un record sur ${gameName} — ${levelLabel}`;
```

- Résoudre `gameName` avec `findClientGame(notice.game)` et `levelLabel` avec `keyLabel(notice.key, lang)`.
- Durée minimale de 3 secondes, texte lisible sur 375 px, deux lignes au plus.
- Mettre les célébrations en file : pas de superposition de toasts.
- Ne pas afficher deux fois sa propre victoire (voir T3).

**Tests** : le message contient le pseudo, le jeu et le niveau ; une clé inconnue retombe sur un libellé neutre ;
deux célébrations proches ne se superposent pas.

### T2 — Extraire l'effet de base derrière l'interface

Créer `effects/effect.ts`, `effects/dom.ts` et `effects/overlay.ts`. La modale de fin de partie garde son emoji
actuel ; l'overlay de célébration utilise le même effet de base. Aucun changement visuel attendu.

**Tests** : l'overlay se monte, se nettoie, respecte `reducedMotion`, et ne laisse aucun timer ni listener.

### T3 — Catalogue partagé et protocole

Créer `shared/platform/animations.ts` avec les ids, paliers, durées et prix. Ajouter
`VictoryAnimationId` et `animation` à `CelebrationNotice`. Valider le champ dans `parseServerMessage` ; un id
inconnu devient `base` côté serveur, jamais une erreur qui casse la célébration.

**Tests** : parsing d'un id valide, repli sur `base` pour un id inconnu, refus d'un message sans jeu ou sans clé.

### T4 — Détection de capacités et repli

Créer `effects/capabilities.ts`. La détection est faite une fois, mémoïsée, et ne crée qu'un canvas minuscule.

**Tests** : dans happy-dom, sans Canvas ni WebGL, le palier retenu est `dom` ; un faux `getContext('webgl')`
invalide retombe aussi sur `dom` ; `?effects=canvas` force le palier sans casser le rendu.

### T5 — Effet Canvas 2D

Premier effet animé : particules de pièces et de diamants, halo, nom du joueur, jeu et niveau. Durée 3 secondes,
fermeture au toucher, aucune interaction avec le plateau.

**Tests** : la boucle s'arrête à `dispose` ; le canvas est retiré du DOM ; `reducedMotion` rend une version
statique ; le rendu ne dépasse pas le plafond de particules.

### T6 — Effet WebGL 1

Un shader simple mais réel (distorsion, éclat, particules GPU), chargé seulement au premier usage. Gérer
`webglcontextlost`, la perte de focus et la réduction de mouvement.

**Tests** : sans WebGL, repli sur `canvas` ; avec un contexte simulé qui échoue à compiler, repli sans erreur
visible ; `dispose` libère le contexte et les buffers.

### T7 — Possession et équipement des animations

Migration de la phase B, routes d'achat et d'équipement, validation serveur. L'accueil ou la fenêtre Modifier
affiche les animations possédées et l'animation équipée.

**Tests** : achat avec solde suffisant, refus sans solde, double achat sans double débit, équipement d'un id non
possédé refusé, migration sur une base existante.

### T8 — Boutique en diamants

Petite section « Apparence » : animation de base gratuite, deux animations achetables. Le prix vient du catalogue
partagé, jamais du client. Après achat, l'animation peut être équipée et se voit à la prochaine victoire.

**Tests** : le prix affiché vient du catalogue ; un achat met à jour le solde ; l'animation équipée est utilisée
dans la célébration suivante.

## 7. Ordre et dépendances

```
T1 -> T2 -> T3 -> T4 -> T5 -> T6
                    \-> T7 -> T8
```

T7 et T8 dépendent de T3 (catalogue) et de l'économie existante. T5 peut être livré avant T6 : le shader est un
amélioration, pas un prérequis.

## 8. Risques

- **WebGL dans WeChat** : disponible sur certaines versions seulement, parfois avec un contexte perdu au retour
  d'arrière-plan. Le repli `canvas`/`dom` doit être testé sur un vrai iPhone, pas seulement en simulateur.
- **Bundle** : les shaders restent petits ; ne pas importer le rendu WebGL dans le chemin de démarrage.
- **Spam de célébrations** : conserver le cooldown serveur par joueur et une file cliente bornée.
- **Doublon** : la victoire propre est affichée par la modale et par la diffusion ; choisir une seule source
  (recommandé : l'overlay pour tout le monde, la modale garde seulement la récompense).
- **Accessibilité** : texte alternatif, `aria-live`, fermeture au clavier, aucune animation clignotante rapide.

## 9. Décision économie

Les deux récompenses doivent raconter la même chose que l'interface :

- **Première victoire d'un niveau : des pièces.** C'est la progression qui paie.
- **Score parfait : un diamant.** Le 💎 de la grille et le diamant monétaire sont le même accomplissement.
- **Record : aucun diamant.** Il reste un titre et une annonce, pas une monnaie.
- Une victoire déjà acquise sans score parfait ne redonne rien.

Barème de départ, ajustable dans `economy.ts` uniquement :

```ts
export const COINS_FIRST_WIN = 10;
export const DIAMOND_PERFECT = 1;
```

Conséquences techniques, à appliquer avant la boutique (T8) :

- supprimer `DIAMOND_RECORD` et `DIAMOND_FIRST_WIN` ;
- conditionner les pièces à la première victoire (`hasWon` avant l'insertion) ;
- conditionner les diamants au score parfait (`bestPossible`) ;
- les tests attendent 10 pièces à la première victoire, 1 diamant au score parfait, rien pour un record seul ;
- les prix des animations se calent sur ce rythme, par exemple 5 à 20 diamants pour un cosmétique.

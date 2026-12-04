# M0 — Rapport runtime (mode Console et appli globale)

**Date :** 2026-12-03
**Objet :** comprendre pourquoi les animations paraissent absentes sur la machine
réelle (CachyOS, KDE/Wayland, RTX 4060, Tauri/WebKitGTK), avant tout travail de
design.
**Nature :** diagnostic. Aucun code produit n'a été modifié ; seul ce rapport est
ajouté.

## Méthode et limites (à lire avant les chiffres)

Toutes les mesures de ce rapport viennent de la machine qui exécute cette
session : **CT 119 `code` sur pve3**, 8 vCPU Xeon Silver 4208, 16 Go,
**GPU Matrox G200eW3 (`mgag200`)**, pas de DRI3, **Xvfb 1920×1080×24**, moteur
**WebKitGTK 2.52.6** (le paquet `libwebkit2gtk-4.1-0` que le binaire Tauri lie).

La machine décrite dans la mission (**CachyOS, KDE/Wayland, RTX 4060**) n'est
**pas joignable depuis cet hôte**. Ses valeurs sont donc classées INCONNUES à la
fin du rapport, avec la procédure exacte pour les relever. Aucun chiffre de ce
document ne doit être lu comme une mesure de cette machine-là.

Mesure utilisée : un script jetable (`/tmp/opencode/m0-probe.py`, non commité)
charge l'UI construite dans un `WebKit2.WebView` réel, injecte un jeton, puis
échantillonne `requestAnimationFrame` et `document.getAnimations()` sur chaque
route. Serveur : `ludex-server` debug + 24 archives ZIP semées, jeton admin.
Le binaire Tauri (`target/debug/ludex`) a aussi été lancé deux fois sous Xvfb
(§6).

**Variabilité :** le repos varie de ±30 % d'un run à l'autre (charge partagée) ;
les valeurs du tableau §3.1 sont celles du run principal (charge 21,4), et les
runs de contrôle confirment l'écart Console/desktop.

**Charge de l'hôte :** 20–23 sur 8 vCPU pendant les runs (d'autres lanes
compilaient), soit le cas « bruit » documenté dans
[PERFORMANCE.md](PERFORMANCE.md). Les p95 sont pessimistes ; l'écart
desktop/console, lui, est stable d'un run à l'autre.

---

## 1. État git

| Élément | Valeur |
|---|---|
| Branche | **HEAD détachée** (`git rev-parse --abbrev-ref HEAD` → `HEAD`) |
| Commit | **`8ee85fc`** — `fix(web): clarify the install dialog and expose the transport choice (#395)` |
| Commits M0 | **aucun** : l'historique s'arrête à `8ee85fc`, `32346b3`, `51b4944` |
| Arbre de travail | **propre** avant ce rapport (`git status --short` vide) |
| M0.1 overlay `?perf=1` | **absent** : `apps/web/src/components/console/dev/` n'existe pas |
| M0.2 `runtime_graphics_info` | **absent** : aucune commande de ce nom dans `apps/desktop/src-tauri/src/` |
| Ce rapport | seul fichier ajouté, `docs/console/M0-REPORT.md` |

Autrement dit : la mission M0 n'avait produit aucun livrable au moment de ce
diagnostic. Les sections suivantes mesurent donc l'état de `main` avec des
outils externes, pas avec l'overlay prévu par M0.1.

---

## 2. Environnement runtime mesuré

### 2.1 Moteur et user agent

Relevé dans la webview, identique sur les six routes :

```
Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)
Version/60.5 Safari/605.1.15
```

- **WebKitGTK 2.52.6** (`libwebkit2gtk-4.1-0:amd64 2.52.6-0ubuntu0.24.04.2` ;
  `libwebkit2gtk-4.1.so.0 → .so.0.21.10`).
- L'UA **ne contient pas** la version du paquet WebKitGTK : `AppleWebKit/605.1.15`
  est la version du moteur WebCore, pas celle de WebKitGTK. Un overlay qui
  afficherait « version WebKitGTK » depuis l'UA afficherait donc une valeur
  trompeuse. Il faut la lire côté Rust (`/proc/self/maps` + soname, ou le
  gestionnaire de paquets) — c'est exactement ce que M0.2 doit faire.

### 2.2 `prefers-reduced-motion`

```
matchMedia('(prefers-reduced-motion: reduce)').matches === false
```

sur `/`, `/library`, `/game/1`, `/settings`, `/downloads` et `/console`. Sur cet
hôte, l'application ne réduit donc rien d'elle-même.

### 2.3 Variables d'environnement du processus

Relevées dans le processus Tauri réel (`tr '\0' '\n' < /proc/<pid>/environ`) et
dans le processus de sonde :

| Variable | Valeur mesurée ici |
|---|---|
| `WEBKIT_DISABLE_DMABUF_RENDERER` | **absente** par défaut ; `0` ou `1` seulement quand on la passe au lancement |
| `WEBKIT_DISABLE_COMPOSITING_MODE` | **absente** dans tous les runs |
| `XDG_SESSION_TYPE` | **absente** (pas de session) |
| `WAYLAND_DISPLAY` | **absente** |
| `GTK_THEME` | **absente** |
| `DISPLAY` | `:99` (Xvfb) |

### 2.4 Réglages GTK / session

- `gsettings get org.gnome.desktop.interface enable-animations` → **`true`**
  (valeur système ; aucune session GNOME active ici, elle ne prouve rien sur la
  machine cible).
- `~/.config/gtk-3.0/settings.ini` → **absent** sur cet hôte.

### 2.5 GPU / driver

- `/sys/class/drm/card0/device/vendor` → **`0x102b` (Matrox)**, driver
  **`mgag200`**.
- Pas de `nvidia-smi`, pas de `glxinfo` installés.
- Les deux lancements du binaire Tauri écrivent la même ligne au démarrage :
  `libEGL warning: DRI3 error: Could not get DRI3 device` /
  `Ensure your X server supports DRI3 to get accelerated rendering`.

C'est le seul chemin de rendu disponible ici : **logiciel**, sans composition
accélérée.

### 2.6 `main.rs` et les variables `WEBKIT_*` dans le crate

`apps/desktop/src-tauri/src/main.rs` fait **6 lignes** et ne touche à aucune
variable d'environnement :

```rust
// apps/desktop/src-tauri/src/main.rs:1-6
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    ludex_desktop_lib::run()
}
```

Recherche `WEBKIT_`, `DMABUF`, `COMPOSITING`, `disable_dmabuf`,
`disable_compositing` dans `apps/desktop`, `crates`, `scripts` et `packaging` :
**0 occurrence**. Rien ne force `WEBKIT_DISABLE_DMABUF_RENDERER=1` aujourd'hui,
ni pour tous, ni pour personne. La prémisse de M0.3 (« ne jamais le forcer pour
tout le monde ») est donc vraie par construction : il n'y a rien à retirer, il y
a un réglage à ajouter.

### 2.7 Le binaire Tauri démarre et peint sous Xvfb

Deux lancements (détail en §6), avec un `settings.json` de test dans un
`XDG_DATA_HOME` temporaire :

- processus **vivant** après 18 s, serveur embarqué démarré, bibliothèque de 24
  jeux scannée ;
- capture de la fenêtre 1920×1080 : luminance moyenne **0,031**, **34–37**
  couleurs distinctes → une vraie page sombre, pas un écran blanc ou noir.

---

## 3. Mesures d'animation — appli globale et Console

Protocole par route : 3 s au repos (rAF), puis 25 pressions `ArrowRight` à
120 ms d'intervalle (3 s), puis, sur `/`, `/library` et `/settings`, ouverture de
la palette de commandes `Ctrl+K` (1,5 s). Les événements sont dispatchés sur
`document.body` (voir la note en fin de section). Charge mesurée : **21,4 avant /
21,1 après** le run principal.

### 3.1 Tableau des mesures (1920×1080, WebKitGTK, rendu logiciel)

| Route | Repos : fps / p50 / p95 | Interaction : fps / p50 / p95 | Animations `running` max | Effet visible |
|---|---|---|---|---|
| `/` | **34,9** / 35 / 44 ms | 62,0 / 16 / 17 ms (flèches : aucun déplacement) | 0 | — |
| `/library` | **55,6** / 16 / 17,7 ms | 62,0 / 16 / 17 ms (flèches : aucun déplacement) | 0 | — |
| `/game/1` | **62,1** / 16 / 17 ms | 62,0 / 16 / 17 ms | **0** | page sans aucune transition |
| `/settings` | **62,1** / 16 / 17 ms | 62,0 / 16 / 17 ms | 0 | — |
| `/downloads` | **55,2** / 16 / 44,7 ms | 62,0 / 16 / 17 ms | 0 | — |
| `/console` | **26,1** / 47 / 57 ms | **4,5** / 16,5 / **1 081 ms** | **3** | rail qui saccade |

Ouverture de la palette de commandes (`Ctrl+K`), qui est la seule transition
réelle de l'appli globale sur ces routes :

| Route | fps / p50 / p95 pendant l'ouverture | Animations `running` | Durées observées |
|---|---|---|---|
| `/` | 49,2 / 16 / 53,8 ms | 3 | 140 ms + 180 ms ×2 |
| `/library` | 37,5 / 16 / **131 ms** | 3 | 140 ms + 180 ms ×2 |
| `/settings` | 40,9 / 16 / 47,7 ms | 3 | 140 ms + 180 ms ×2 |

La palette **s'ouvre bien** (`opened=true`) et ses trois animations Web Animations
sont bien présentes, aux durées de `components/ui/dialog.tsx` et
`components/shell/command-palette.tsx` (§4).

### 3.2 Console : les animations existent, les frames non

Sur `/console` (24 jeux, room `night`, `data-console-motion="full"`,
`reduce=false`) :

- repos : **24–26 fps**, p50 **47–50 ms**, p95 **57–72 ms** ;
- pendant un maintien de direction (25 pressions en 3 s) : **3,3–4,5 fps**
  (3,1–6,2 en incluant les variantes DMABUF de §6), p95 **1,08–1,70 s**,
  sélection qui avance bien (`moved=true`) ;
- `document.getAnimations()` pendant le mouvement : **3 animations `running`**,
  **120 ms**, easing `cubic-bezier(0.16, 1, 0.3, 1)`, plus une `CSSTransition`
  d'opacité de 120 ms.

C'est le point central : **les tweens sont créés et joués**, mais à 4 fps une
animation de 120 ms est terminée avant la frame suivante. Motion (comme toute
animation Web Animations) est horodatée en temps réel : si rAF ne tourne pas, le
tween saute à sa dernière image. L'utilisateur voit un saut, pas une animation —
exactement le symptôme rapporté.

### 3.3 D'où vient la valeur « reduce » vue par les composants

| Chemin | Ce qu'il décide |
|---|---|
| `apps/web/src/components/console/shell/console-shell.tsx:275-277` | `useReducedMotion()` puis `motionProfile(room, prefersReducedMotion)` → `reduceMotion` passé à tout le shell |
| `apps/web/src/theme/console-room.ts:503-506` | `reduced = prefersReduced === true \|\| settings.motion !== "full"` : **la Console hérite aujourd'hui silencieusement de l'OS** |
| `apps/web/src/theme/console-room.ts:69` | `motion: "full"` par défaut |
| `apps/web/src/styles/index.css:2008-2028` | `@media (prefers-reduced-motion: reduce)` : toutes les animations/transitions ramenées à `0.01ms`, plus `.cover-sheen` masqué |
| 12 composants (`screens/library.tsx:176`, `ui/dialog.tsx:44`, `ui/toast.tsx:11`, `onboarding-wizard.tsx:72`, `game/media-gallery.tsx:81`, `shell/command-palette.tsx:66`, `big-picture/parts.tsx:459`, `big-picture/search-overlay.tsx:47`, `big-picture/profile-overlay.tsx:49`, `big-picture/console-backdrop.tsx:108`, `big-picture/system-bar.tsx:104`, `console/shell/console-shell.tsx:275`) | chacun lit `useReducedMotion()` et coupe ou raccourcit sa propre animation |

Conséquence directe : **si la webview rapporte `reduce=true`, l'appli entière
devient quasi statique** (transitions CSS à 0,01 ms, Motion en fondu de 120 ms ou
à l'arrêt). C'est la première valeur à relever sur la machine CachyOS (§2.2 de la
procédure, et M0.2).

> Note de méthode : un premier passage dispatchait les touches sur `window`.
> Le gestionnaire global lit `event.target.closest(...)`
> (`components/shell/app-shell.tsx:298`) ; avec `target = window`, l'appel lève
> une exception et la touche est perdue. Les chiffres ci-dessus utilisent
> `document.body`, comme une vraie frappe. Les flèches ne déplacent en revanche
> aucune sélection sur les surfaces desktop : ce sont des grilles pointeur, la
> navigation clavier y est absente. La seule interaction mesurable y est
> l'ouverture de la palette.

### 3.4 Piège de mesure pour M0.1

`document.getAnimations().length` **compte les animations CSS terminées** :
`/library` en affiche **25 au repos** alors qu'il n'y en a **0 en cours**
(`playState === "finished"`, ce sont les `rise-in` des 24 cartes + le `page-in`).
L'overlay M0.1 doit donc afficher :

- `getAnimations().length` (valeur brute, celle demandée), **et**
- `getAnimations().filter(a => a.playState === "running").length` (la valeur qui
  dit si quelque chose bouge).

Sans ce filtre, l'overlay annoncera « animation en cours » sur un écran immobile.

---

## 4. Cartographie du système de motion

### 4.1 Qui lit `prefers-reduced-motion` (ou équivalent)

- **CSS global :** `styles/index.css:2008` (bloc `@media` décrit ci-dessus).
- **Hook Motion :** 12 fichiers listés en §3.3.
- **Aucune lecture manuelle** de `matchMedia("(prefers-reduced-motion…")` dans le
  code applicatif hors le hook et le CSS : les seuls `matchMedia` explicites
  concernent `(prefers-color-scheme: light)` et `(display-mode: standalone)`
  (`state/settings.tsx:192`, `theme/registry.ts:51`, `lib/pwa.ts:97`,
  `components/desktop-app-prompt.tsx:26`).
- **Pas de réglage utilisateur pour l'appli globale.** `state/settings.tsx` ne
  contient aucune clé de mouvement (`grep motion|reduce` → 0). Le seul réglage
  existant est celui de la Console, `theme/console-room.ts:48/69`
  (`motion: "full" | "calm" | "off"`, défaut `full`), aussi exposé dans le panneau
  desktop `components/settings/console-appearance-panel.tsx:118-122`.
  **L'appli globale n'a donc aucun moyen d'ignorer `prefers-reduced-motion`.**

### 4.2 Qui utilise `motion/react` (framer)

18 fichiers : `components/big-picture/{console-backdrop,entrance,launch-overlay,layout-compact,layout-grid,layout-shelf,motion,overlays,parts,profile-overlay,search-overlay,settings-app,system-bar}.tsx|ts`,
`components/console/{shell/console-shell,surfaces/console-{dialogs,notice,overlays,volume}}.tsx`,
`components/{game/media-gallery,onboarding/onboarding-wizard,shell/command-palette,ui/dialog,ui/toast}.tsx`,
`screens/library.tsx`.

### 4.3 Transitions CSS : combien de systèmes ?

Il y en a **trois**, pas un :

1. **Les tokens `--dur-*`** (`styles/index.css:95-99`) :
   `--dur-1: 120ms`, `--dur-2: 180ms`, `--dur-3: 240ms`, `--ease`,
   `--ease-out`. Utilisés par les cartes, rangées, chips, onglets et le focus
   (`index.css:660-708`).
2. **Les classes d'entrée** : `.stagger-in` (`index.css:1064-1076`, `rise-in`
   240 ms, délais de 22 ms jusqu'à 176 ms) et `.page-in`
   (`index.css:1090-1099`, 240 ms, +6 px). C'est le seul « changement de page »
   de l'appli globale.
3. **Des durées arbitraires en classes Tailwind**, hors tokens :
   `duration-[120ms]` (`screens/download.tsx:39,41`, `screens/saves.tsx:102,150`,
   `admin/cache.tsx:27`, `admin/observability.tsx:530`),
   `duration-[140ms]` (`screens/setup.tsx:854`),
   `duration-[180ms]` (`screens/home.tsx:422,550,698`),
   `duration-150` / `duration-100` / `duration-300` / `duration-500`
   (`components/settings/console-appearance-panel.tsx:58`,
   `components/ui/select.tsx:147`, `ui/tooltip.tsx:12`, `game/game-card.tsx:190`,
   `admin/games.tsx:910`, `game/game-settings.tsx:99,413`).

   Et une transition **620 ms** codée en dur, hors de tout token :
   `index.css:841` (`transform 620ms var(--ease-out), opacity 200ms linear` sur
   `.cover-sheen`).

Le désordre est réel mais il est **microscopique** : l'essentiel de ces durées
anime des couleurs au survol (`transition-colors`), pas des mouvements. À trois
mètres, un fondu de couleur de 120 ms est invisible.

### 4.4 Ce que fait réellement l'appli globale

| Surface | Animation d'entrée | Transition interne |
|---|---|---|
| `/` (Home) | `.page-in` 240 ms | `transition-all duration-[180ms]` au survol des cartes |
| `/library` | `.page-in` + `.stagger-in` 240 ms (22 ms d'écart) | survols 120–180 ms ; aucun mouvement de sélection clavier |
| `/game/:id` | **aucune** (`screens/game-detail.tsx` n'a ni `page-in` ni `motion/react`) | galerie média seulement |
| `/settings` | `.page-in` 240 ms sur la page | **aucune** sur le changement d'onglet (`screens/settings.tsx` et `components/settings/settings-section.tsx` : zéro `transition`/`motion`) |
| `/downloads` | `.page-in` 240 ms | barres de progression, aucun mouvement |
| dialogues / palette / toasts | Motion : voile 140 ms, panneau 180 ms (`ui/dialog.tsx:105-129`, `command-palette.tsx:338-355`, `ui/toast.tsx:27-40`) | — |
| routes (`app.tsx:306`) | `<Routes>` **sans `AnimatePresence`** : pas de transition sortante, pas de fondu croisé | — |

C'est la réponse structurelle à « l'appli globale donne une impression d'absence
d'animations » : hors Console, il n'y a qu'**une** animation d'entrée de 240 ms
par page, rien sur `/game/:id`, rien au changement d'onglet dans Settings, et des
survols de couleur. Le mouvement n'a jamais été conçu pour l'appli globale ; il
l'a été pour la Console (table `MOTION`, `motion.ts:216-409`).

### 4.5 Le cas Console

- Table unique : `components/big-picture/motion.ts` — durées 120/180/240 ms
  (`motion.ts:51-56`), `focus` à 120 ms avec `reduced: "none"`
  (`motion.ts:237-246`), aucune animation de largeur/hauteur/filtre.
- Entrée orchestrée : `components/big-picture/entrance.ts:54-79` (stagger 22 ms,
  dernier élément à 434 ms), désactivée sous reduce.
- Mouvement de focus : CSS à `--dur-1` (`index.css:660-698`).
- Le système est sain ; c'est le **budget de frames** qui ne permet pas de le
  voir (§3.2), pas l'absence de tweens.

---

## 5. Tests et vérification

| Commande | Résultat |
|---|---|
| `pnpm --filter @ludex/web exec tsc --noEmit` | **exit 0**, aucune erreur |
| `pnpm --filter @ludex/web test` | **140 fichiers / 1 320 tests passés**, 24,02 s |
| `pnpm --filter @ludex/web build` | **OK**, 62 entrées de precache ; avertissement préexistant : chunk `index-*.js` à 1,27 Mo (> 500 ko) |
| `cargo check` (desktop) | **OK** (exit 0) |
| `cargo build` (desktop, debug) | **OK** — `apps/desktop/src-tauri/target/debug/ludex` |

Scripts e2e disponibles (`e2e/tests/`), et ceux qui touchent mouvement ou perf :

- `06-console.spec.ts` — boot, deep link, overlay single-dispatch ;
- `07-console-visual.spec.ts` — matrice 720p/1080p/4K + recadrage overscan 5 % ;
- `08-console-antislop.spec.ts` — plancher typo 24u et fuites desktop ;
- **`09-console-perf.spec.ts`** — boot, frames du rail, long tasks, tas, chaînes
  rAF ; **n'asserte 60 fps que sur un renderer matériel**
  (`/swiftshader|llvmpipe|software/i`, ligne 441) ;
- `10-console-flows.spec.ts` — launch plate, install, settings, Power.

Aucun test e2e ne mesure les animations de l'appli globale (dialog, page-in,
palette) : la couverture du mouvement hors Console est nulle.

---

## 6. Comparaison renderer (`WEBKIT_DISABLE_DMABUF_RENDERER`)

### 6.1 Moteur, deux routes, trois variantes

Même harnais, mêmes 3 s de repos et de maintien ; charge 20,3–22,6.

| Variante | `/library` repos | `/library` interaction | `/console` repos | `/console` maintien |
|---|---|---|---|---|
| défaut (variable absente) | 55,6 fps (p95 17,7) | 62,0 (p95 17) | **26,1** (p95 57) | **4,5** (p95 1 081 ms) |
| `…=0` (accéléré demandé) | 25,0–27,2 (p95 58–74) | 62,0 (p95 17) | **25,0** (p95 59) | **2,6–3,1** (p95 1 095–1 699) |
| `…=1` (compatible / sans DMABUF) | **106,5–107,4** (p95 16) | 62,0 (p95 17) | **62,0** (p95 17) | **5,8–6,2** (p95 280–298) |

Lecture honnête :

- Les valeurs > 60 fps ne sont pas une performance : Xvfb ne synchronise pas sur
  le vsync, rAF peut donc dépasser 60.
- Sur **cet** hôte (DRI3 cassé, `libEGL warning`), désactiver le renderer DMABUF
  (`=1`) **améliore** le repos : 25 → 62 fps sur `/console`, 27 → 107 sur
  `/library`. C'est cohérent avec un chemin DMABUF qui échoue et retombe mal.
- Le **maintien de direction sur le rail reste à 2,6–6,2 fps dans les trois
  variantes**, avec des stalls de 280 ms à 1,7 s. La variable ne corrige donc pas
  le coût du rail ; elle ne change que le repos.
- Conclusion : sur une machine où DMABUF est cassé, `=1` est le bon choix ; sur
  une machine où il fonctionne (GPU + DRI3), le forcer serait une régression
  CPU. Cela confirme la règle M0.3 : **Auto**, jamais global.

### 6.2 Binaire Tauri réel

Deux lancements du binaire debug sous Xvfb, avec la même base de test :

| Run | Variable passée | Processus | Fenêtre | Log EGL |
|---|---|---|---|---|
| A | `WEBKIT_DISABLE_DMABUF_RENDERER=0` | vivant après 18 s | 1920×1080, moyenne 0,031, **34** couleurs | `DRI3 error: Could not get DRI3 device` |
| B | `WEBKIT_DISABLE_DMABUF_RENDERER=1` | vivant après 18 s | 1920×1080, moyenne 0,031, **37** couleurs | `DRI3 error: Could not get DRI3 device` |

La variable passée est bien celle vue par le processus Rust
(`/proc/<pid>/environ`). Les deux runs peignent une page sombre réelle : pas de
fenêtre blanche ou noire dans cet environnement.

---

## FAITS

1. Aucun code M0 n'existe dans le dépôt : pas d'overlay `?perf=1`, pas de
   commande `runtime_graphics_info`, HEAD détachée sur `8ee85fc`, arbre propre.
2. Aucune variable `WEBKIT_*` n'est posée par le crate desktop (`main.rs` fait
   6 lignes ; 0 occurrence de `WEBKIT_`, `DMABUF`, `COMPOSITING` dans tout le
   code Rust, les scripts et le packaging).
3. L'UA WebKitGTK ne contient pas la version du paquet ; ici le paquet est
   **2.52.6**, le soname `0.21.10`, et l'UA dit seulement `AppleWebKit/605.1.15`.
4. Sur cet hôte, `prefers-reduced-motion: reduce` est **false** ; le CSS global
   et 12 composants le lisent ; la Console l'OR avec son propre réglage
   (`console-room.ts:503-506`) et hérite donc silencieusement de l'OS.
5. Il n'existe **aucun réglage de mouvement pour l'appli globale** ; seul le
   réglage Console existe (`motion: "full"` par défaut).
6. L'appli globale n'a qu'une animation d'entrée de page de 240 ms
   (`.page-in`), plus `.stagger-in` sur les grilles ; `/game/:id` n'a **aucune**
   animation d'entrée, les onglets Settings **aucune** transition, et le routeur
   n'a pas d'`AnimatePresence`.
7. Les dialogues de l'appli globale animent bien : 3 animations Web Animations de
   **140 ms (voile) + 180 ms ×2 (panneau)**, mesurées à l'ouverture de la
   palette.
8. Les animations de la Console sont créées et jouées : **3 animations de
   120 ms** pendant un maintien de direction.
9. Le budget de frames de la Console sur cet hôte logiciel est de **24–26 fps au
   repos** et **3–6 fps pendant le maintien**, avec des stalls de **1,1–1,7 s**.
   À cette cadence, une animation de 120 ms ne peut pas être vue.
10. `document.getAnimations().length` compte les animations **terminées** :
    25 sur `/library` au repos, 0 en cours. Le filtre `playState === "running"`
    est obligatoire pour un diagnostic honnête.
11. Sur cet hôte sans DRI3, `WEBKIT_DISABLE_DMABUF_RENDERER=1` double le repos
    (25 → 62 fps) mais ne change pas le maintien du rail (2,6–6,2 fps).
12. Le binaire Tauri debug démarre, peint et reste vivant sous Xvfb avec les deux
    valeurs de la variable ; `libEGL` signale `DRI3 error` dans les deux cas.

## INCONNUES (à relever sur la machine CachyOS)

1. **`matchMedia('(prefers-reduced-motion: reduce)').matches` dans la webview
   réelle.** C'est la mesure décisive : si elle vaut `true`, l'appli entière est
   statique par conception (CSS à 0,01 ms + Motion réduit), et aucun correctif de
   design n'est nécessaire avant d'avoir traité ce point.
2. **`gtk-enable-animations`** (`gsettings get org.gnome.desktop.interface
   enable-animations` et `~/.config/gtk-3.0/settings.ini`). WebKitGTK dérive en
   général `prefers-reduced-motion` de ce réglage GTK ; KDE peut le synchroniser
   via kde-gtk-config. **Hypothèse à vérifier, pas un fait.**
3. **Les `WEBKIT_*` réellement présentes** dans l'environnement du processus
   Ludex sur cette machine (`/proc/<pid>/environ` ou M0.2), notamment si un
   lanceur Sunshine, une session KDE ou un paquet AUR les pose déjà.
4. **Le renderer réel** : `glxinfo -B` (renderer string, direct vs llvmpipe) et
   `nvidia-smi -L`.
5. **Les fps par surface sur la machine cible** : les valeurs de §3 sont celles
   d'un Xeon sans GPU sous Xvfb, pas celles d'une RTX 4060.
6. **La version WebKitGTK du paquet CachyOS** (`pacman -Qi webkit2gtk-4.1`) et
   son comportement DMABUF sous Wayland NVIDIA.
7. **Le ressenti** : même à 60 fps, les animations globales (240 ms, 6–10 px) et
   les tweens Console (120 ms) peuvent rester sous le seuil de perception à trois
   mètres. Les chiffres de §3 ne mesurent pas la perception.

### Procédure minimale sur la machine cible

```bash
# 1. Lancement instrumenté (les variables sont celles de la session réelle)
./ludex --console

# 2. Dans la webview (DevTools ou un futur ?perf=1) :
#    matchMedia('(prefers-reduced-motion: reduce)').matches
#    document.getAnimations().filter(a => a.playState === 'running').length

# 3. Côté système
echo "$XDG_SESSION_TYPE $WAYLAND_DISPLAY $GTK_THEME"
gsettings get org.gnome.desktop.interface enable-animations
cat ~/.config/gtk-3.0/settings.ini 2>/dev/null
glxinfo -B | head -20
nvidia-smi -L
pacman -Qi webkit2gtk-4.1 | head -5

# 4. Variables vues par le processus
tr '\0' '\n' < /proc/$(pgrep -n ludex)/environ | grep -E '^(WEBKIT|XDG_SESSION|WAYLAND|GTK)'

# 5. A/B renderer, deux lancements
WEBKIT_DISABLE_DMABUF_RENDERER=0 ./ludex --console   # puis =1
```

Tant que les points 1 et 2 ne sont pas relevés, la cause racine reste une
hypothèse. Les faits de ce rapport établissent seulement que le kit d'animation
existe, qu'il est bien exécuté, et que la Console ne peut pas le montrer sur un
rendu logiciel à 4 fps.

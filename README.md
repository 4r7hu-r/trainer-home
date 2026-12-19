# Trainer home

Application web pour piloter un home trainer Bluetooth FTMS (testée pour le Van Rysel D500), sans abonnement.

- Puissance, cadence, vitesse en direct
- Mode **ERG** (puissance imposée) et mode **Pente** (simulation de route)
- Chrono, distance, puissance moyenne et max, graphique des 3 dernières minutes
- Mode **simulation** pour tester sans home trainer

## Navigateurs compatibles

| Appareil | Navigateur |
|---|---|
| iPhone / iPad | [Bluefy](https://apps.apple.com/app/id1492822055) (gratuit) |
| Android | Chrome |
| Ordinateur | Chrome ou Edge |

Safari ne gère pas le Bluetooth web. Le mode simulation fonctionne partout.

## Mise en ligne sur GitHub Pages

1. Crée un dépôt **public** sur GitHub, par exemple `rouleau`.
2. Dépose tous les fichiers de ce dossier à la racine du dépôt, en gardant les sous-dossiers `css`, `js` et `icons`.
3. Dans le dépôt : **Settings → Pages → Build and deployment**, choisis **Deploy from a branch**, branche `main`, dossier `/ (root)`, puis **Save**.
4. Après une minute environ, le site est en ligne à l'adresse `https://ton-pseudo.github.io/rouleau/`.
5. Sur iPhone, ouvre cette adresse dans Bluefy.

## Structure

```
index.html            page unique
css/style.css         styles
js/app.js             interface et logique de séance
js/ftms.js            protocole Bluetooth FTMS (connexion, lecture, consignes)
js/simulator.js       faux trainer pour les tests
js/chart.js           graphique de puissance
manifest.webmanifest  installation sur l'écran d'accueil
icons/                icônes
```

## Dépannage

- **Le trainer n'apparaît pas** : pédale quelques tours pour le réveiller, vérifie qu'aucune autre app (Zwift, Onelap) n'y est connectée, puis coche « Afficher tous les appareils Bluetooth » dans les options avancées.
- **La consigne n'est pas appliquée** : coche « Journaliser les trames brutes », reproduis le problème et copie le contenu du journal Bluetooth.

# English Coach

Application personnelle pour pratiquer l'anglais à l'oral : vous parlez (ou écrivez) en anglais, un partenaire de conversation vous répond à voix haute et corrige vos phrases avec une courte explication en français.

Adresse de l'application : https://chmouteau-hash.github.io/english-coach/

## Fonctionnement

1. Vous touchez le micro et vous parlez en anglais. Votre phrase s'affiche pour que vous puissiez la relire.
2. La phrase est envoyée à l'IA (Claude, d'Anthropic), qui renvoie deux éléments séparés : une **réponse** et une **correction**.
3. La réponse est lue à voix haute. La correction s'affiche dans un encart, sans jamais être lue par la voix du coach, pour ne pas couper la conversation.
4. En fin de session, le bouton « Terminer » affiche le bilan. L'écran « Suivi » regroupe vos erreurs les plus fréquentes par type.

Si le micro est indisponible ou refusé, le champ de saisie prend le relais. La touche micro du clavier du téléphone y fonctionne aussi.

## Architecture

L'application est une **PWA statique** : un site fait de simples fichiers (pas de serveur, pas de base de données), installable sur l'écran d'accueil comme une application.

| Fichier | Rôle |
|---|---|
| `index.html` | La page unique : écrans Parler, Suivi, Réglages, et les fenêtres d'accueil et de bilan. |
| `css/style.css` | L'apparence, en clair et en sombre selon le réglage du téléphone. |
| `js/app.js` | Le chef d'orchestre : relie l'écran, la voix, l'IA et le stockage. |
| `js/ai.js` | Le dialogue avec Claude et les consignes du coach. Seul fichier qui envoie des données hors du téléphone. |
| `js/speech.js` | La voix : dictée (reconnaissance vocale) et lecture à voix haute (synthèse vocale). |
| `js/store.js` | Les données enregistrées sur l'appareil : réglages, clé, historique. |
| `sw.js` | Le « service worker » : garde une copie des fichiers pour l'installation et l'ouverture sans réseau. |
| `manifest.webmanifest` | La fiche d'identité lue par le téléphone à l'installation (nom, icône, couleurs). |
| `icons/` | L'icône de l'application. |

Aucun framework, aucune étape de compilation : ce qui est dans le dépôt est exactement ce qui s'exécute.

## Choix techniques et leurs raisons

| Choix | Raison |
|---|---|
| Clé API saisie dans les réglages et stockée sur le téléphone | Usage strictement personnel. Aucun secret dans le dépôt, aucun serveur à maintenir. Un relais ne se justifierait que si l'application était partagée. |
| Voix intégrées au navigateur | Gratuites, sans second fournisseur. La qualité dépend des voix installées sur le téléphone. |
| Réponse et correction dans une structure séparée | L'IA est obligée de répondre via un « outil » à deux champs. Seule la réponse est lue à voix haute. |
| Stockage local préfixé `english-coach:` | Les applications du même compte GitHub Pages partagent le même espace de stockage du navigateur. Le préfixe évite tout mélange. |
| Service worker « réseau d'abord » | Une mise à jour poussée sur GitHub arrive dès l'ouverture suivante ; la copie locale sert seulement hors connexion. |
| Correcteur du clavier désactivé dans le champ de saisie | Pour que le téléphone ne masque pas les fautes à corriger. |

## Données et confidentialité

- **Sur l'appareil uniquement** : réglages, historique des sessions, clé API.
- **Envoyé à Anthropic** : vos phrases et les dix derniers échanges de la session, pour obtenir la réponse.
- **Envoyé à Google** (sur Chrome) : le son du micro, le temps de la transcription. C'est le fonctionnement normal de la dictée de Chrome.
- **Rien d'autre** : pas de compte, pas de statistiques, pas de publicité.

L'export (écran Suivi) crée un fichier contenant réglages et sessions. Il ne contient jamais la clé API.

## Clé API et maîtrise des dépenses

1. Créez une clé dans la Console Anthropic (https://platform.claude.com), de préférence depuis le navigateur du téléphone.
2. Collez-la dans Réglages, puis touchez « Enregistrer et tester ».
3. Pour plafonner la dépense : n'ajoutez pas de carte bancaire et n'activez pas la recharge automatique dans la Console. Une fois les crédits épuisés, l'application affiche un message et s'arrête.

Ne collez jamais la clé dans un fichier du dépôt, un e-mail ou une conversation. En cas de doute, supprimez-la dans la Console et créez-en une nouvelle.

## Installation

### Android (Chrome)

1. Ouvrez l'adresse de l'application dans Chrome.
2. Menu ⋮ en haut à droite, puis « Ajouter à l'écran d'accueil » ou « Installer l'application ».
3. Au premier usage du micro, acceptez la demande d'autorisation.

### iPhone (Safari)

1. Ouvrez l'adresse dans Safari.
2. Bouton Partager, puis « Sur l'écran d'accueil ».
3. Limite connue : la dictée vocale n'est pas garantie dans une application installée sur iPhone. En cas d'échec, l'application bascule sur le clavier, dont la touche micro reste utilisable.

## Limites connues

- **Connexion obligatoire** pour converser : l'IA et la dictée de Chrome passent par Internet. Hors connexion, seuls l'historique et les réglages restent consultables.
- **Le micro s'arrête au premier silence.** Si vous êtes coupé trop tôt, décochez « Envoyer ma phrase dès que j'ai fini de parler » pour relire et compléter avant l'envoi.
- **La dictée peut mal entendre.** Le coach a pour consigne de ne pas corriger la ponctuation ni les erreurs manifestes de transcription, mais une mauvaise transcription peut fausser une correction.
- **Les voix dépendent du téléphone**, qui n'indique pas si une voix est féminine ou masculine.
- **Pas de synchronisation** entre appareils : l'historique vit sur le téléphone. Utilisez l'export pour le sauvegarder.
- **Navigateurs sans dictée** (Firefox pour Android par exemple) : clavier uniquement.

## Mettre à jour l'application

Après toute modification d'un fichier, changez le numéro `VERSION` en haut de `sw.js`. C'est ce qui indique au téléphone qu'une nouvelle copie doit remplacer l'ancienne.

## Pistes d'évolution

1. Révision ciblée : une mini-séance d'exercices construite à partir des erreurs récurrentes.
2. Scénarios guidés : jeux de rôle (réserver un hôtel, entretien, restaurant).
3. Voix de meilleure qualité via un service payant, en option.

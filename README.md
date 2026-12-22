# English Coach

Application personnelle pour pratiquer l'anglais à l'oral : vous parlez (ou écrivez) en anglais, un partenaire de conversation vous répond à voix haute et corrige vos phrases avec une courte explication en français.

Adresse de l'application : https://chmouteau-hash.github.io/english-coach/

## Fonctionnement

- **Parler** : leçon du jour, conversation libre, dix jeux de rôle (hôtel, entretien, réunion…), dix leçons et un test de niveau.
- **Correction** : la réponse du coach est lue à voix haute ; la correction s'affiche à part, avec une explication en français. Traduction et idée de réponse à la demande.
- **Question en français** : pendant une conversation, vous demandez en français (micro ou clavier) ce que vous n'avez pas compris. La conversation se met en pause puis reprend. Ces questions ne sont ni corrigées ni notées.
- **Prononcer** : on écoute le modèle, on répète, et chaque mot puis chaque son est noté sur 100, avec le geste à corriger. Les mots ratés en conversation s'ajoutent à la liste « Mes mots difficiles » et en sortent après deux réussites.
- **Mains libres** (activé par défaut) : le micro s'ouvre après chaque réponse du coach. Il se met en pause si vous ne dites rien ou si vous quittez l'application.
- **Bilan** : scores, points à retenir et vocabulaire à revoir en fin de session.

Si le micro est indisponible, le clavier prend le relais.

## Architecture

L'application est une **PWA statique** : un site fait de simples fichiers (pas de serveur, pas de base de données), installable sur l'écran d'accueil.

| Fichier | Rôle |
|---|---|
| `index.html`, `css/style.css` | La page unique et son apparence (claire ou sombre selon le téléphone). |
| `js/app.js` | Point d'entrée : onglets et accueil. |
| `js/content.js` | **Leçons, jeux de rôle et exercices.** À modifier pour en ajouter, sans toucher au reste. |
| `js/chat.js` | La conversation et le bilan. |
| `js/help.js` | Les questions en français pendant une conversation. |
| `js/pronounce.js`, `js/phonemes.js` | L'atelier de prononciation et les conseils en français pour chaque son. |
| `js/suivi.js`, `js/reglages.js` | Les écrans Suivi et Réglages. |
| `js/ai.js` | Dialogue avec Claude (Anthropic). |
| `js/azure.js` | Note de prononciation et voix naturelles (Microsoft Azure Speech), optionnel. |
| `js/recorder.js` | Enregistrement du micro et détection de la fin de phrase. |
| `js/speech.js`, `js/voice.js` | Dictée et voix du téléphone ; choix entre voix du téléphone et voix Azure. |
| `js/store.js`, `js/ui.js` | Données sur l'appareil ; outils d'affichage partagés. |
| `lib/speech-sdk.min.js` | Module officiel Microsoft Speech SDK 1.53.0 (licence MIT), chargé seulement si Azure est activé. |
| `sw.js`, `manifest.webmanifest` | Installation et ouverture sans réseau. |

Aucun framework ni étape de compilation : ce qui est dans le dépôt est exactement ce qui s'exécute.

## Choix techniques et leurs raisons

| Choix | Raison |
|---|---|
| Clé API saisie dans les réglages et stockée sur le téléphone | Usage strictement personnel. Aucun secret dans le dépôt, aucun serveur à maintenir. Un relais ne se justifierait que si l'application était partagée. |
| Azure Speech en option | Claude ne reçoit que du texte : il faut un service qui écoute la voix pour noter la prononciation. Sans clé, l'application fonctionne avec la dictée et la voix du téléphone. |
| Réponse et correction dans une structure séparée | L'IA est obligée de répondre via un « outil » à deux champs. Seule la réponse est lue à voix haute. |
| Stockage local préfixé `english-coach:` | Les applications du même compte GitHub Pages partagent le même espace de stockage du navigateur. Le préfixe évite tout mélange. |
| Service worker « réseau d'abord » | Une mise à jour poussée sur GitHub arrive dès l'ouverture suivante ; la copie locale sert seulement hors connexion. |
| Correcteur du clavier désactivé dans le champ de saisie | Pour que le téléphone ne masque pas les fautes à corriger. |

## Données et confidentialité

- **Sur l'appareil uniquement** : réglages, clés, historique, vocabulaire, mots difficiles. L'enregistrement de votre voix n'est pas conservé par l'application.
- **Envoyé à Anthropic** : vos phrases en texte et les dix derniers échanges ; la transcription de la session pour le bilan.
- **Sans clé Azure**, le son du micro part chez **Google** (dictée de Chrome).
- **Avec une clé Azure**, il part chez **Microsoft** à la place, ainsi que les textes lus par les voix naturelles.
- Une liste blanche dans `index.html` (Content-Security-Policy) empêche l'application d'envoyer des données ailleurs. La dictée de Chrome, gérée par le navigateur, n'est pas concernée.

L'export ne contient jamais les clés.

## Clé API et maîtrise des dépenses

1. Créez une clé dans la Console Anthropic (https://platform.claude.com), de préférence depuis le navigateur du téléphone.
2. Collez-la dans Réglages, puis touchez « Enregistrer et tester ».
3. Pour plafonner la dépense : n'ajoutez pas de carte bancaire et n'activez pas la recharge automatique dans la Console. Une fois les crédits épuisés, l'application affiche un message et s'arrête.

Ne collez jamais la clé dans un fichier du dépôt, un e-mail ou une conversation. En cas de doute, supprimez-la dans la Console et créez-en une nouvelle.

## Activer la note de prononciation (Azure)

1. Sur https://portal.azure.com, créez une ressource **Speech** seule (pas une ressource « Foundry », qui n'a pas de niveau gratuit), région France Centre, niveau tarifaire **Free F0**.
2. Dans la ressource, ouvrez « Clés et point de terminaison » et copiez la clé 1.
3. Dans Réglages > Prononciation (Azure), collez la clé, choisissez la même région, puis « Enregistrer et tester ».

Palier gratuit relevé le 22/12/2026 : 5 heures de voix analysée et 500 000 caractères lus par mois. L'écran Réglages affiche votre consommation estimée sur ce téléphone. La note de prononciation est facturée comme de la transcription ordinaire ; l'option payante « prosodie » n'est pas utilisée.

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
- **La dictée de Google se coupe au moindre silence.** L'application la relance et cumule le texte jusqu'au délai choisi dans Réglages. Le téléphone peut émettre un bip à chaque relance, et un mot dit pile à cet instant peut manquer.
- **La dictée peut mal entendre.** Le coach a pour consigne de ne pas corriger la ponctuation ni les erreurs manifestes de transcription, mais une mauvaise transcription peut fausser une correction.
- **Les notes de prononciation se réfèrent à l'accent américain** et restent indicatives : bruit et micro les influencent.
- **Les voix du téléphone dépendent de l'appareil**, qui n'indique pas si une voix est féminine ou masculine.
- **Pas de synchronisation** entre appareils : l'historique vit sur le téléphone. Utilisez l'export pour le sauvegarder.
- **Navigateurs sans dictée** (Firefox pour Android par exemple) : clavier uniquement.

## Mettre à jour l'application

Après toute modification d'un fichier, changez le numéro `VERSION` en haut de `sw.js`. C'est ce qui indique au téléphone qu'une nouvelle copie doit remplacer l'ancienne.

## Revenir à la version 1

La version 1 reste dans l'historique Git : commit `5ce4c96`.

## Pistes d'évolution

1. Lecture à voix haute d'un court texte, puis discussion.
2. Révision du vocabulaire par petites séances espacées.
3. Courbe de progression de la prononciation, son par son.

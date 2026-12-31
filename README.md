# Espace Expédition · Crouzil Boissons

Application web du service expédition : remontées livraison, présences et congés, réparations du parc, erreurs de livraison, journal de bord, avec fiches collaborateurs, véhicules et clients, tableaux de bord et historique complet.

Accès **sur invitation**, réservé aux responsables et à la direction. Chaque compte a un rôle et une liste de menus visibles (voir [Rôles et menus](#rôles-et-menus)).

## Fonctionnalités

| Module | Ce qu'on peut faire |
|---|---|
| **Aujourd'hui** (accueil) | Bandeau de chiffres du jour, le dépôt en 3D avec ses alertes (zones, quais, véhicules cliquables), « À traiter » qui réunit tout ce qui attend une décision (véhicule immobilisé, consigne de livraison, congé, tâche en retard, CT proche), qui est là par équipe, to do list, « À la une », livraisons sensibles, absences et erreurs à venir |
| **Plan du dépôt** | Le dépôt d'Ayguesvives en 3D plein écran, à l'échelle (1 unité = 1 m) d'après le plan annoté : vides, verres et fûts, fûts, patio, dépose commandes, bureau téléachat (îlot de 4 postes autour du poteau, tableau blanc, vitre sur le dépôt, armoires) et salle café (grande table, coin micro-ondes) meublés d'après photos, soft et vins (racks de 30 m, 3 niveaux, 6 m de haut, plafond à 8 m), sirop, alcool (2 niveaux, 2 m maxi), 3 rideaux de quai, stationnement des véhicules. Chaque zone et chaque véhicule ouvre sa fiche. Un clic sur une bulle (ou un double-clic sur une zone) fait entrer dans la pièce pour s'y promener à hauteur d'yeux : ZQSD ou flèches, Maj pour courir, glisser pour regarder, boutons tactiles sur téléphone, racks et murs infranchissables. Les pages Remontées, Véhicules et Erreurs ont un bandeau 3D cadré sur leur zone, chaque fiche véhicule montre le véhicule en 3D avec la couleur de son état |
| **Signaler avec une photo** | Depuis le téléphone (bouton « + ») : photo, véhicule, problème courant en un toucher (pneu dégonflé, choc, voyant…), urgence ; crée la réparation avec ses photos |
| **Qualifications et formations** | CACES (R489, R485, R490), permis C et CE, FIMO, FCO, carte conducteur, ADR, SST, incendie, visite médicale… Catalogue modifiable (validité, équipes, obligatoire), tableau croisé par équipe avec filtres, échéances et manques (expirée, à renouveler sous 60 jours, obligatoire manquante), historique et renouvellement, reprises sur la fiche collaborateur, export Excel ou CSV avec indicateurs |
| **Temps de travail** | Chauffeurs-livreurs, transport routier de marchandises. Contrôle d'une journée (badgeuse et tachygraphe croisés : présence, temps de service, travail d'affilée, pause requise, conduite, repos quotidien, cumuls de la semaine, heures supplémentaires indicatives), statut Conforme, À surveiller ou Non conforme, alertes avec référence et action corrective, frise horaire. Simulation de tournée minute par minute avec placement de la pause et nombre maximal de clients tenable. Règles P1 à P11 et modèles modifiables par l'administrateur seul (RLS), lecture et saisie temporaire pour tous. Onglet **Pointeuse** (administrateur seul) : import de l'export Excel de Timy, badges manquants, pauses et repos à vérifier, écart au contrat et heures sup par semaine complète, export Excel ; lecture et règles dans `src/lib/domain/pointeuse.ts`. Tests : `npm test` |
| **Heures aides-chauffeurs** | `/aides-chauffeurs` (menu `heures`) et téléphone `/h/<lien personnel>`. Un aide qui badge au dépôt en est retiré par la case « Pointe à la pointeuse du dépôt » de sa fiche. Les aides n’ont pas de compte : lien personnel et code à 4 chiffres (bloqué 15 min après 5 erreurs), session de 60 jours. Boutons Je commence, pause, J’ai fini, ou saisie à la main ; toute correction garde l’heure d’origine. Fonctionne sans réseau : les gestes sont gardés sur le téléphone puis envoyés. Signature de la semaine au doigt, validation ou demande de correction, export Excel et fiche PDF. Indicateurs de la semaine, heures de l'équipe et de chacun sur 8 semaines. Consultation et export entre deux dates au choix (`?du=…&au=…`). Depuis le bureau, les administrateurs et éditeurs du menu ajoutent une journée (auteur affiché), la modifient (heure d'origine et auteur gardés) ou la suppriment (copie dans `helper_events`), et importent un fichier Excel ou CSV (l'export corrigé ou le modèle ; aperçu avant d'enregistrer, tout ou rien, jamais de suppression, lecture dans `src/lib/domain/aides-import.ts`) ; une semaine signée est alors à signer à nouveau. La signature commence avec la semaine du 28/12/2026 : avant, tout est validé d'office et le reste (`SIGN_FROM`, `helper_sign_from`). Le vendredi à 14 h (le jeudi si le vendredi est férié), les aides qui ont activé le rappel sur leur téléphone reçoivent une notification si leur semaine n'est pas signée (même appel automatique que les remontées terrain). Règles : `src/lib/domain/aides.ts` ; le téléphone ne parle qu’au serveur (`src/lib/aides-server.ts`), qui a besoin de `SUPABASE_SERVICE_ROLE_KEY` |
| **Tenues et équipements** | Tailles de chaque collaborateur (haut, pantalon, pointure, gants), catalogue EPI, tenue, matériel et accès, dotations nominatives avec émargement, restitution et renouvellement, commande groupée par taille exportable |
| **Remontées terrain** | Les commerciaux signalent depuis leur téléphone une erreur de commande, un stock, la concurrence ou une mise à jour client : client, quelques mots ou dictée, photos, urgence. Chaque catégorie arrive à son responsable. Étapes Envoyé, Vu, En cours, Résolu, réponses et notifications dans les deux sens, alerte à la direction quand un urgent n'est pas pris en charge à temps (60 min, réglable), date de la prochaine livraison du client avec rappel le dernier jour travaillé avant celle-ci, dès 7 h, si ce n'est pas résolu, infos du dépôt à tous les commerciaux. L'écran commercial s'ouvre sans réseau et garde les remontées jusqu'au retour de la connexion |
| **Primes** | Prime mensuelle des chauffeurs-livreurs, aides-chauffeurs et préparateurs, reprise de l'outil « Primes du dépôt ». Chacun démarre le mois à 100 pts ; chaque remarque saisie (+ / −) retire des points sur son critère, la prime baisse de la prime maximale du métier jusqu'au minimum au seuil (0 € en dessous ou en cas d'absence injustifiée). Paliers Or, Argent, Bronze, bonus équipe quand une part suffisante du métier atteint le score demandé, courbe de prime avec l'équipe placée dessus, gains les plus rapides, récapitulatif du mois à copier. Montants et critères modifiables par l'administrateur seul ; métier de chacun déduit de sa fiche et modifiable, avec un deuxième métier possible (notée dans les deux onglets, deux primes séparées). Tests : `npm test` |
| **Remontées livraison** | Particularités des prochaines livraisons et récupérations remontées par les commerciaux, clients, direction, livreurs ou préparateurs : niveau (Attention / Info), client, date ou consigne permanente, tournée, provenance. Regroupées par échéance (en retard, aujourd'hui, demain…), suivi « À traiter → Pris en compte → Clos », reprises sur le tableau de bord et dans la fiche client |
| **Présences et congés** | Équipes Responsables, Chauffeurs, Préparateurs, Service Commande et Bureau Direction. Vue du jour (statut de chacun, freelances déclenchés), planning mensuel avec saisie rapide au pinceau (ligne des dates figée au défilement ; un clic sur une case pour modifier ou supprimer la saisie, sur un jour ou une plage, ou modifier et supprimer la demande d'origine), demandes (création, validation et refus en un clic, annulation possible), soldes CP / RTT / récupération, statistiques et taux d'absentéisme. Jours fériés calculés automatiquement, alerte au-delà du seuil d'absents |
| **Réparations** | Tableau de bord (ouvertes, bloquantes, délai moyen, coût), liste filtrable, fiche avec suivi du statut en un clic et photos (prises directement au téléphone), message prêt à envoyer au responsable atelier |
| **Erreurs de livraison** | Jauges de conformité (global, préparation, livraison) face à l'objectif, évolution mensuelle, classements, onglet « KPI du trimestre » (taux global et imputable pour 1000 BL face à l'objectif de 15 ‰, taux par semaine, causes, origines, préparateurs, chauffeurs, tournées, clients récurrents, coût estimé, synthèse à copier pour la direction), import du fichier `Suivi_Erreurs.xlsx` ou du JSON des KPI sans doublon, saisie des volumes livrés, justifications de l'employé |
| **To do list** | Tâches regroupées par rubrique (« Cette semaine », « D'ici fin novembre »…), avec échéance, personne concernée et précisions. Chaque tâche a son suivi : points d'étape datés et signés, avancement en %, puis clôture avec un mot de clôture obligatoire (rouvrable). Les tâches faites se replient sous « Fait », celles en retard ou du jour sont signalées dans le menu |
| **Journal de bord** | Événements, remarques, incidents et notes, avec recherche et filtres |
| **Équipe / Parc / Clients** | Avatars dessinés, créés par l'administrateur (bouton « Avatars » de la page Équipe) pour ressembler aux vrais visages : genre, teint, forme du visage, yeux et leur couleur, sourcils, nez, bouche, 17 coiffures dont foulard, barbes, lunettes, rides, taches de rousseur, boucles d'oreilles, chaque option en miniature ; modèles inspirés de personnalités ; sans avatar choisi, le genre est deviné d'après le prénom. Fiches complètes : soldes et absences du collaborateur, réparations et échéances du véhicule (CT, entretien, assurance), erreurs et consignes de livraison du client |
| **Administration** | Historique de toutes les modifications (qui, quoi, quand), corbeille restaurable 30 jours, invitation des comptes avec rôle et menus, désactivation, réglages |

Partout : recherche globale (`Ctrl + K` / `⌘K`), exports Excel et CSV, mode sombre, affichage adapté au téléphone.

**Exports complets avec indicateurs** (bouton « Exporter ») :
- **Équipe** et **Tenues et équipements** : classeur avec un onglet « Indicateurs » (effectif par équipe, ancienneté, tailles renseignées, CP restants, taux d'équipement par catégorie), puis collaborateurs, tailles, état des dotations, besoins de commande par taille, historique et catalogue.
- **Présences et congés** : mois affiché, année ou période libre ; onglet « Indicateurs » (jours d'absence, taux d'absence et d'absentéisme, par équipe, par motif et par mois, pic d'absents, jours au-dessus du seuil, demandes, freelances), puis planning jour par jour, détail des absences, demandes, soldes et freelances.
- En Excel, un onglet par tableau ; en CSV (séparateur « ; »), un seul fichier avec les indicateurs en tête puis chaque tableau.

## Menus

L'appli est organisée par espace métier : **Aujourd'hui**, **Livraisons** (remontées clients, erreurs et conformité, clients), **Dépôt** (plan 3D, véhicules et matériel, réparations), **Équipes** (planning et congés, collaborateurs, tenues et équipements, qualifications, temps de travail, primes), **Actions** (to do list, journal). L'administration est rangée en bas du menu. Sur téléphone, les cinq espaces sont en bas de l'écran, avec un bouton « + » pour créer vite.

## Rôles et menus

| Rôle | Droits |
|---|---|
| **Administrateur** | Tout, y compris Utilisateurs, Réglages, Historique complet et Corbeille |
| **Éditeur** | Crée, modifie et supprime dans ses menus |
| **Contributeur** | Ajoute des remontées livraison (et modifie les siennes), consulte le reste de ses menus |
| **Lecteur** | Consulte seulement |
| **Commercial** | Remontées terrain uniquement : envoie, suit et répond. Aucun accès au reste, fermé dans la base elle-même |

Pour chaque compte (hors administrateur), l'administrateur coche les menus visibles dans **Utilisateurs › Droits**. Les règles sont appliquées dans la base (RLS) : un menu masqué ne peut pas non plus être lu par un autre moyen.

## Technique

- **Next.js 15** (App Router, Server Actions) et **TypeScript**
- **Supabase** : base Postgres, connexion par e-mail et mot de passe, stockage des photos
- **Tailwind CSS 4**, **Motion** pour les animations, **Recharts** pour les graphiques
- **Three.js** avec React Three Fiber pour le dépôt en 3D, chargé seulement sur les pages qui l'affichent
- Sécurité dans la base (Row Level Security) : sans compte membre actif, on ne lit ni n'écrit rien
- Historique et corbeille gérés par des déclencheurs SQL, donc impossibles à contourner depuis l'interface

```
src/app/(app)/        pages de l'application (une par module)
src/components/       interface (tableaux, formulaires, graphiques, menu)
src/lib/actions/      écritures (Server Actions)
src/lib/domain/       règles métier : jours ouvrés, soldes, conformité…
supabase/migrations/  schéma SQL
scripts/              reprise des données de l'ancien artefact
```

---

## Mise en ligne (environ 20 minutes)

### 1. Créer la base Supabase

1. Créez un compte sur [supabase.com](https://supabase.com), puis **New project**. Choisissez la région **West EU (Paris)** et notez le mot de passe de la base.
2. Dans **SQL Editor**, exécutez l'un après l'autre le contenu des fichiers :
   - `supabase/migrations/20261101000000_init.sql`
   - `supabase/migrations/20261101000001_storage.sql`
   - `supabase/migrations/20261102000000_invite_only.sql`
   - `supabase/migrations/20261102000001_harden_functions.sql`
   - `supabase/migrations/20261102000002_onboarding.sql`
   - `supabase/migrations/20261103000000_roles_and_delivery_notes.sql`
   - `supabase/migrations/20261103000001_teams_office.sql`
   - `supabase/migrations/20261106000000_tasks.sql`
   - `supabase/migrations/20261110000000_equipment.sql`
   - `supabase/migrations/20261110000001_staff_zone_avatar_archive.sql`
   - `supabase/migrations/20261113000000_task_progress.sql`
   - `supabase/migrations/20261119000000_team_responsables.sql`
   - `supabase/migrations/20261120000000_qualifications.sql`
   - `supabase/migrations/20261126000000_temps_de_travail.sql`
3. Dans **Authentication › Sign In / Providers** : désactivez **Allow new users to sign up**. Seules les personnes invitées pourront entrer.
4. Dans **Project Settings › API**, copiez l'**URL**, la clé **anon public** et la clé **service_role**.
5. (Recommandé) Dans **Database › Extensions**, activez **pg_cron**, puis relancez la fin du fichier `init.sql` (bloc « Purge automatique »). La corbeille se videra alors toute seule après 30 jours. Sinon, un bouton le fait dans la page Corbeille.

> **E-mails d'invitation** : l'envoi intégré de Supabase est limité à quelques e-mails par heure. Pour inviter toute l'équipe sans attendre, branchez un SMTP gratuit (Brevo, Resend…) dans **Authentication › Emails › SMTP Settings**.

### 2. Mettre le site en ligne avec Vercel

1. Créez un compte sur [vercel.com](https://vercel.com) avec votre compte GitHub, puis **Add New › Project** et choisissez `crouzil-expedition`.
2. Dans **Environment Variables**, ajoutez :

   | Nom | Valeur |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | l'URL du projet Supabase |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | la clé anon public |
   | `SUPABASE_SERVICE_ROLE_KEY` | la clé service_role (reste côté serveur) |
   | `NEXT_PUBLIC_SITE_URL` | l'adresse du site, par exemple `https://crouzil-expedition.vercel.app` |

3. Cliquez sur **Deploy**. L'adresse du site s'affiche à la fin.
4. De retour dans Supabase, **Authentication › URL Configuration** :
   - **Site URL** : l'adresse Vercel
   - **Redirect URLs** : ajoutez `https://VOTRE-ADRESSE.vercel.app/**`

### Invitations : e-mails personnalisés et lien valable 24 h

1. **Authentication › Emails › Templates** : remplacez le modèle **Invite user** par le contenu de
   `supabase/templates/invite.html` (sujet : `{{ .Data.invited_by }} vous invite sur l'Espace Expédition`)
   et le modèle **Reset password** par `supabase/templates/recovery.html` (sujet : `Espace Expédition : choisissez votre mot de passe`).
   Le lien mène à une page « Activer mon accès » : il n'est consommé qu'au clic, les antivirus de messagerie ne peuvent plus le griller.
2. **Authentication › Sign In / Providers › Email** : réglez **Email OTP Expiration** sur `86400` (24 h, le maximum).

Dans l'appli, la page **Utilisateurs** propose aussi « Renvoyer » et « Copier le lien » (à envoyer par SMS ou WhatsApp)
pour toute invitation en attente. À la première connexion, la personne doit choisir son mot de passe.

### 3. Créer le premier compte

Dans Supabase, **Authentication › Users › Add user › Create new user** : votre e-mail et un mot de passe, en cochant **Auto Confirm User**. Connectez-vous sur le site. Les comptes suivants s'invitent ensuite depuis la page **Utilisateurs** de l'application.

### 4. Reprendre les données de l'artefact

Le dossier d'export (un sous-dossier par collection : `team`, `requests`, `repairs`, `errors`…) se place à la racine du projet, sous le nom `export/`. Il est ignoré par Git : les données personnelles ne sont jamais publiées sur GitHub.

```bash
cp .env.example .env.local   # puis renseignez l'URL et la clé service_role
npm install
npm run import:artifact -- ./export
```

Le script peut être relancé sans risque : il met à jour ce qui existe déjà au lieu de créer des doublons. Il reprend l'équipe et les soldes, les congés, le planning, les freelances, le parc, les réparations avec leurs photos, les erreurs de livraison avec les clients et les volumes livrés, les justifications, le journal et les messages « À la une ».

---

### 5. Mettre en service les remontées terrain

À faire dans cet ordre :

1. **Base** : exécuter `supabase/migrations/20261223000000_remontees_terrain.sql` dans Supabase (SQL Editor), avant de publier le code.
2. **Vercel, variables d'environnement** : `npx web-push generate-vapid-keys` donne `NEXT_PUBLIC_VAPID_PUBLIC_KEY` et `VAPID_PRIVATE_KEY`. Ajouter `CRON_SECRET` (longue suite aléatoire). Facultatif : `RESEND_API_KEY` et `NOTIFY_EMAIL_FROM` pour l'e-mail de secours. Puis publier.
3. **Relance automatique** : activer les extensions `pg_cron` et `pg_net` dans Supabase, puis exécuter, en remplaçant le secret :

```sql
select cron.schedule('relance-terrain', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://crouzil-expedition.vercel.app/api/terrain/relance',
    headers := jsonb_build_object('Authorization', 'Bearer LE_CRON_SECRET')
  );
$$);
```

4. **Réglages** (menu Remontées terrain) : qui reçoit quoi, quelles personnes de la direction sont prévenues. Elles doivent avoir un compte Administrateur, ou Éditeur avec le menu Remontées terrain. Un administrateur peut aussi ouvrir ces réglages, et eux seuls, à d'autres responsables.
5. **Inviter** un commercial : menu Utilisateurs, rôle Commercial. Sur iPhone, il doit ajouter le site à l'écran d'accueil pour recevoir les notifications.

## Développement local

```bash
npm install
cp .env.example .env.local   # avec les clés d'un projet Supabase de test
npm run dev                  # http://localhost:3000
```

Vérifications avant de publier :

```bash
npm run typecheck && npm run lint && npm run build
```

## Mise à jour du fichier Excel des erreurs

Page **Erreurs de livraison › Import et volumes** : glissez le fichier `Suivi_Erreurs.xlsx`. L'appli lit les onglets mois (`09-Sep`, `10-Oct`…), où elle repère toute seule la ligne d'en-têtes (DATE, CLIENT, TYPE D'ERREUR…), et l'onglet **Activité** (nombre de livraisons par jour). Un aperçu indique les nouvelles lignes avant l'enregistrement.

## Environnement en production

- Site : https://crouzil-expedition.vercel.app (Vercel, fonctions à Paris `cdg1`)
- Base : projet Supabase `crouzil-expedition` (région Paris `eu-west-3`)
- Chaque push sur `main` est publié automatiquement.

# Youssef Arahou — Personal website & Tech radar

Two sections share one Jekyll site, one Firebase project (`ayway-1042`), and one design system:

- **Personal website** (`/`, `/blog/`, `/about.html`, `/contact.html`) — portfolio, blog, QR generator, guestbook.
- **Tech radar** (`/radar/`, `/radar/technologies/`, `/radar/trending/`) — technology and trends radar fed by public RSS feeds.

The home page and header both link to the Tech radar; radar pages link back to the personal site.

## Shared Firebase setup

`assets/js/firebase.js` is the single source of truth for the Firebase Web App config, `initializeApp`, App Check (reCAPTCHA v3), Firestore, and Auth. Both `assets/js/site.js` and `assets/js/radar.js` import from it, so App Check tokens and the auth session are shared across sections.

- Public web config is safe to commit; access control lives in `firestore.rules`.
- Review and deploy rules with `firebase deploy --only firestore:rules` (or paste into Firebase Console). If App Check is not yet enforced for Cloud Firestore, enable it in Firebase Console — the rules require `request.app != null` for personal-site writes.
- Enable Google as a sign-in provider in Firebase Authentication and authorize `aryoussef.github.io` (and `localhost` for local dev) if you want radar bookmarks.

## Tech radar data pipeline

`collector/collect.rb` fetches 21 public RSS/Atom feeds (6 original + 15 curated additions), classifies articles using `_data/taxonomy.yml`, writes `articles`, `sources`, and `technologies` to Firestore, computes windowed `trendSignals` (7d / 30d counts and week-over-week velocity), and removes articles older than 90 days.

`_data/taxonomy.yml` is the single shared taxonomy for categories, classification keywords, and technology tags — read by the Ruby collector, rendered as filter buttons by Jekyll, and embedded as JSON for the browser.

### Required Firestore indexes

Create composite indexes in Firebase Console for:

- `articles`: `category` ASC + `publishedAt` DESC/ASC
- `articles`: `technologies` ARRAY_CONTAINS + `publishedAt` DESC/ASC

Single-field indexes are created automatically by Firestore.

### Scheduled collection

`.github/workflows/radar-collect.yml` runs the collector every 6 hours and supports manual runs via `workflow_dispatch`. To enable it, add a GitHub Actions secret named `FIREBASE_SERVICE_ACCOUNT_JSON` containing the JSON key of a service account with Firestore Data Writer/Reader access to `ayway-1042`. Never commit that key.

For local runs:

```bash
cd collector
bundle config set path vendor/bundle
bundle install
cp .env.example .env   # set FIRESTORE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS
bundle exec ruby collect.rb
bundle exec ruby taxonomy_test.rb
```

## Local development

```bash
bundle install
bundle exec jekyll serve
```

Open http://localhost:4000.

## Notes

- Trend signals measure mention frequency in collected RSS coverage; they are exploratory attention signals, not predictions or investment advice.
- The app stores titles, links and short feed descriptions, and links to original publishers rather than republishing full article text.
- Before public launch, monitor feed reliability, review sources, and verify the combined Firestore rules against the guestbook and visitor counter.

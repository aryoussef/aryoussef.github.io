# My online resume
Youssef Arahou 2025</br>
Blog</br>
QR code generator

## Guestbook (Livre d'or)
The email form on `contact.html` has been replaced by a guestbook backed by the
Firestore project configured in `assets/js/site.js` (`ayway-1042`).

- **Collection:** `guestbookMessages`
- **Document fields:** `name` (string, max 60 chars), `message` (string, max 1000 chars), `createdAt` (Firestore server timestamp)
- **Display:** newest first, paginated 6 messages per page with Previous / Next navigation

Suggested Firestore Security Rules for this collection (in addition to enforcing
App Check for Cloud Firestore in the Firebase Console):

```rules
match /guestbookMessages/{messageId} {
  allow read: if true;
  allow create: if request.resource.data.keys().hasOnly(['name', 'message', 'createdAt'])
                && request.resource.data.name is string
                && request.resource.data.name.size() > 0
                && request.resource.data.name.size() <= 60
                && request.resource.data.message is string
                && request.resource.data.message.size() > 0
                && request.resource.data.message.size() <= 1000
                && request.resource.data.createdAt == request.time;
  allow update, delete: if false;
}
```

# Bloom 🌸: pregnancy companion

A private, pink, week-by-week pregnancy tracker. Built as a phone web app (PWA) for GitHub Pages.

- **Today**: gestational age (weeks + days), day X of 280, countdown to EDD, baby's size (fruit, with Malaysian comparisons), today's fact, milestones with confetti
- **Breast changes**: a daily card on Today showing how the breasts may feel at this stage of pregnancy, why, a rotating tip, and when to see a doctor
- **Weeks 1–42**: baby development, changes for mum, common symptoms, and a **Clinical** layer (CRL/EFW, embryology, scans and tests due)
- **Bump diary**: weekly photos with notes, timelapse, shareable milestone cards
- **Checklist**: antenatal scans, tests and vaccines by week (Malaysia-aware), hospital bag, custom items
- **Facts**: a new "Did you know?" fact every day (93 facts, each with a source), bonus facts, saved favourites that sync
- **Us**: letters to baby (printable keepsake book with the bump photos) and a baby-name shortlist you both vote on
- **Reminders**: weekly "new week" events for the phone calendar; week number on the app icon (iPhone)
- **Android**: install button, back-gesture support, long-press icon shortcuts (Galaxy S23 tested)
- **Private**: the EDD, photos and ticks are stored only on the phone (localStorage + IndexedDB). Use Settings → Export backup.

Install on iPhone: Safari → Share → **Add to Home Screen**. On Android (Chrome / Samsung Internet): tap **Install** in the app, or menu → **Add to Home screen**.

Educational only; not medical advice. Sources are listed in Settings → About.

## Partner sync (optional)

Both phones share letters, name votes, checklist ticks, the due date and bump photos via a private Google Drive folder ("Bloom Sync"), using a small Google Apps Script backend (`Code.gs`).

1. Go to [script.google.com](https://script.google.com) → **New project** → paste `Code.gs`.
2. Run `setup()` once, approve the permissions, and copy the **KEY** from the execution log.
3. **Deploy → New deployment → Web app**. Execute as **Me**, access **Anyone**. Copy the URL ending in `/exec`.
4. In Bloom → **Settings → Partner sync**, paste the URL and key → **Connect**.
5. Tap **Send pairing link to other phone**. Open it on the second phone and it connects automatically.

The key lives in the script's properties, not in this repo. Anyone with the pairing link can read the shared data, so keep it private.

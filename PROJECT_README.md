# Project handoff: tools for the Law Offices of Hyung Seok Kim, LLC

This file gives a new Claude session (or any developer) the full picture of what has been built here, why, and how to keep working on it. **Read this first**, then the README inside each tool's folder.

- **Who it's for:** Julian Kim (repo owner) is building small offline tools for his dad, attorney **Hyung Seok "James" Kim**, Law Offices of Hyung Seok Kim, LLC, 460 Bergen Boulevard Suite 230, Palisades Park, NJ 07650. The firm also has a New York office.
- **How requests arrive:** Julian's dad usually sends feature requests in **Korean**, and Julian relays them, often with screenshots of the invoice PDF. Reply to Julian in English unless he writes in Korean.
- **The users aren't technical.** Everything must be a **single HTML file** that is double-clicked and opened in a browser. There is no website, no server and no install. Data stays on his computer.
- **Branch:** all work is on `claude/gracious-faraday-0x7mxr`. Nothing has been merged to `main` and no pull request has been opened.
- **Don't touch the root `README.md`.** It is Julian's GitHub profile page.

## Repository layout

```
README.md                 ← Julian's GitHub profile (leave alone)
PROJECT_README.md         ← this file
invoice-maker/
  InvoiceMaker.html       ← BUILT single file (≈1.9 MB) — the one the user opens; commit it after every change
  build.py                ← inlines vendor libs + src/letterhead.js into src/app.html → InvoiceMaker.html
  src/app.html            ← all UI + logic (≈2,100 lines, one IIFE, 'use strict')
  src/letterhead.js       ← drawTypedLetterhead(): the vector letterhead (≈500 lines)
  vendor/                 ← jsPDF 2.5.2, jspdf-autotable 3.8.4, pdf.js 3.11.174 (+ worker)
  README.md               ← end-user instructions for the invoice tool
redact-pdf/
  RedactPDF.html          ← BUILT single file (≈1.8 MB)
  build.py                ← inlines ../invoice-maker/vendor libs into src/redact.html
  src/redact.html         ← all UI + logic (≈640 lines)
  README.md               ← end-user instructions for the redactor
```

**Workflow rule:** edit `src/…`, run `python3 build.py` in that tool's folder, then commit **both** the source and the rebuilt `.html`. The rebuilt file is what gets sent to Julian.

---

## Tool 1 — Invoice Maker (`invoice-maker/InvoiceMaker.html`)

It replaces the Excel spreadsheet the attorney used for invoices. He checks off services from a menu, and the tool produces a PDF invoice in his firm's format.

### What the user can do
1. **Step 1 – Customer & invoice info**
   - Saved customers: name, address, contact, matter, "In Reference To" title and **hourly rate**. They can be saved, updated, deleted, or picked from a dropdown.
   - Invoice # is filled in automatically, as `{YEAR}` plus 4 digits (e.g. `20260001`), and can be changed by hand.
   - Invoice date, and services from/through, with a "Set dates from entries" button.
2. **Step 2 – Services:** a menu of service items with usual hours, checked off and added under a chosen date.
   - **Menu:** items can be added, renamed (✎), reordered or deleted, and changes persist. "Add back original items" restores deleted built-in ones.
   - **Lines** are editable: date, By, description, hours, rate and "no charge". ★ saves a line to the menu.
   - **Date order:** lines are **always kept in date order**. A line re-sorts when its date box loses focus, and newly added lines flash.
   - **Delete all:** on an already-saved invoice it asks whether to start a new invoice (keeping the saved one) or clear that invoice.
3. **Step 3 – Expenses:** the same pattern, with an amount per line.
4. **Step 4 – Totals:** previous balance and payment received.
   - **Reduction:** by hours, by dollar amount or by % of labor. An optional reduction footnote can be printed for hours reductions.
   - **Billing-increment** footnote toggle.
5. **Saved invoices list:** searchable, with Open, Copy (new invoice from an old one), PDF and Delete.
6. **⬇ Download PDF**, or **Save PDF to folder** when a folder is connected. Either one also saves the invoice to the list.
7. **⚙ Settings**
   - **Saving & backups:** an explanation of how saving works.
   - **Invoice folder:** pick a folder once (Chrome or Edge only).
   - **Letterhead:** the typed vector letterhead fields, or an uploaded PNG/JPG/PDF letterhead with crop and size sliders.
   - **Invoice numbers:** prefix, number of digits, last number used.
   - **Page margins:** left margin in inches. The right margin adjusts so the printed width stays at 7 in.
   - **Billing defaults & notes:** default rate (500), "By" initials (HSK), terms, head note, payment line, footnote texts.

### PDF layout (the attorney is particular about this; keep it as is unless asked)
- Letter size, Times font.
- **Letterhead:** printed as vector text in small caps, three columns: attorney on the left, NJ office in the middle, NY office on the right.
  - It was fitted pixel by pixel to his stationery (≈0.998 match against his letterhead image), and it starts 12 pt lower than on the stationery scan.
  - **He actually uses an uploaded image letterhead** (a banner PNG), drawn at y = 48 pt. Both kinds are supported.
- **Bill-to block:** client name 11 pt bold, address, matter. "Invoice # N" is 11 pt bold on the right.
- **Date box:** sized to its text, with equal 9 pt padding on the left and right and balanced space above and below.
- **Line table:** Date / By / Service Summary / Hours / Rate / Amount at 9.5 pt. "In Reference To: … (Labor)" and "(Expenses)" sections, each with a subtotal row.
- **Totals block** at 9.5 pt, the same size as the service lines, with the Balance (Amount Due) row bold.
- **"Please make a check payable to …"** is 9.5 pt bold and centered in the printed area. The footnotes follow at 9 pt.
- **Page margins:** the whole page is laid out with 54 pt margins and then shifted sideways, so the left margin comes out at 45 pt (0.63 in) and the right at 63 pt (0.88 in).
  - The shift is a PDF `cm` translation written at the start of every page, including pages autotable adds, through a `doc.internal.events.subscribe('addPage', …)` hook.
- **Page numbers:** "Page: x of y" at the bottom right.
- **File name:** `Invoice_YYYYMMDD_ClientName.pdf`.

### Data model (all in `localStorage`, key `invoiceMaker.v2`)
```js
{
  version: 2,
  settings: {
    firm: { line1, name, line3, center, left, leftNote, right, rightNote, smallCaps,   // typed letterhead
            rate: 500, by: 'HSK', terms, headNote, payable, incrementNote, reductionNote },
    letterhead: null | { kind: 'page'|'banner', src, img, imgW, imgH, srcW, srcH, top, bottom, size },  // uploaded image
    serviceMenu: [{ id, text, qty }], expenseMenu: [{ id, text, qty }], menuVersion: 2,
    numbering: { prefix: '{YEAR}', digits: 4 },
    folder: { name, alsoDownload },
    layout: { left: 45 }                 // left page margin in pt
  },
  customers: [{ id, clientName, address, contact, matter, reference, rate }],
  invoices:  [ <invoice> + { savedAt, totals, folderPath } ],
  counters:  { lastInvoiceNumber },
  draft:     <invoice being edited>
}
// invoice: { id, customerId, clientName, address, contact, matter, reference, rate ('' = default),
//            invoiceNo, invoiceDate, fromDate, toDate, services[{id,date,by,text,hours,rate,nc}],
//            expenses[{id,date,text,amount}], prevBalance, payment,
//            reduction{label,type:'hours'|'amount'|'percent',value,rate,note}, showIncrement, dirty }
```
- `migrate()` upgrades anything older: v1 data from the key `invoiceMaker.v1`, v1 backups, and the old letterhead fields (`upgradeFirm`).
- `upgradeServiceMenu()` swaps the first release's built-in menu items for the firm's current 15 items.
  - It runs only while an old built-in item is still present.
  - Hours the user changed carry over to the new wording.
- **Backup** downloads the whole state as `Invoice backup <client> YYYYMMDD_HH-MM.json`, where the client is the one on the open invoice. **Restore** replaces everything with a backup's contents.

### Invoice folder (Chrome/Edge, File System Access API)
- **How it saves:** after a one-time folder pick, PDFs are saved as `<customer>/<YYYY-MM-DD> Invoice <no>.pdf`, together with:
  - a per-customer `_Invoice list.csv` (Excel-safe)
  - a root `_InvoiceMaker backup.json`, refreshed automatically
  - an `_Older backups/` folder, where a backup that has data missing from the current state is copied before it is overwritten
- **The folder handle** is kept in IndexedDB (`invoiceMakerFolder`). After a browser restart, permission must be granted again from a click: either the Save button, which asks first, or the **📁 Allow invoice folder** header button.
- **Hard-won details** (from an earlier review; don't regress them):
  - Paths are compared case-insensitively (`pathKey`) because Windows and macOS ignore case.
  - `safeName` strips names Chrome rejects (invisible characters, `~` or `.` at the ends, reserved names).
  - All folder writes run through one queue (`folderTask`).
  - Choosing a folder that already holds a backup offers to load it and never overwrites it.
  - A failure to update the CSV list doesn't fail the PDF save.
  - Two saved customers with the same name get separate folders, e.g. "John Kim" and "John Kim (2)".

### Customer hourly rate (latest change)
- The Step 1 **Hourly rate** box is saved with the customer and restored when the customer is picked. Customers saved before this feature fall back to `firm.rate`.
- Changing the rate (on `change`, not on every keystroke) moves the invoice's service lines still at the old rate (`applyRateChange`). Lines whose rate was changed by hand stay as they are.
- New lines and the "hours" reduction use `rateOf(invoice)`.

---

## Tool 2 — PDF Redactor (`redact-pdf/RedactPDF.html`)

It permanently blacks out names, addresses, SSNs or any words in a PDF, entirely offline.

- **Opening:** drop or choose a PDF. Password-protected PDFs ask for the password.
- **Finding words:** type terms one per line, and matches are blacked out **live** on the page previews, with a count per term.
  - Options: **case-sensitive**, **whole words only**, and auto-find SSNs, emails and phone numbers.
  - Matches still work across line breaks and when text is stored in separate pieces.
  - A form-field value that matches is blacked out as a whole field.
- **On the page:** drag to draw extra boxes (signatures, scanned text). Click an automatic box to keep that spot visible. "See through the boxes" only affects the screen.
- **Why it's irreversible:** every page is rendered with pdf.js to a canvas, the black boxes are painted into the pixels, and jsPDF builds a new image-only PDF.
  - The result has no text, fonts in use, form fields, comments, bookmarks or metadata from the original.
  - The tool reopens the result and checks this before downloading.
- **File naming:** `<name>_redacted.pdf`, then `_redacted (1)`, `(2)` and so on. A file already ending in `_redacted` continues the count. The tool warns if the file name itself contains a redacted term.
- **Limits:**
  - The output text isn't selectable.
  - Scanned pages need boxes drawn by hand; there's no OCR.
  - About 150–400 KB per page at the default 150 dpi.

---

## How to test (no tests are committed)

The tests were throwaway Playwright scripts in a scratch folder and were lost when the session moved to a new container. To verify a change, write a quick script:

```js
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const p = await (await b.newContext({ acceptDownloads: true })).newPage();
p.on('dialog', d => d.accept());
await p.goto('file:///home/user/Juliankimmm/invoice-maker/InvoiceMaker.html');
// window.__invoiceMaker.state()  → the live state object (test hook)
// window.__redactor.state()      → redactor state (test hook in RedactPDF.html)
```

- **Inspecting PDFs:** `pdftotext -layout` for text, `pdftotext -bbox` for word positions, `pdftoppm -png -r 100` to render, `pdfimages -list` for images.
- **Folder tests:** headless Chrome can't drive the real folder picker. Earlier tests swapped in an in-memory `showDirectoryPicker` mock with `addInitScript`; a case-insensitive version imitates Windows.
- **What to cover:**
  - migration from older saved data
  - the PDF's text and positions
  - backup → clear storage → restore
  - the date sort, the Delete-all choice, and the folder behaviour above

## Code conventions
- **Plain ES5-style JS** (`var`, `function`) inside one `'use strict'` IIFE.
  - **No function declarations inside blocks** (if/try/for), which older browsers reject.
  - `src/letterhead.js` must stay one function, `drawTypedLetterhead(doc, f, W, M)`, that returns the bottom y.
- **Persistence:** anything the user sets must survive a reload (`save()` after state changes) and must be included in backup and restore.
- **Old data:** existing users have old data, so every new field needs a default in `defaultState()` / `freshInvoice()` and must be handled in `migrate()`.
- **Commits:** keep `README.md` in each tool folder in sync with features, then commit and push to the branch above.

## Open items / ideas discussed but not built
- **Folder-fix verification:** an independent check of the invoice-folder fixes was started twice and never finished, because both runs were cut off. Only the self-written mock tests passed.
- **Client portal:** Julian asked about a portal for his dad (invoices, document uploads, meetings) and about hosting an intake form on Google Sites. The advice given was:
  - HTTPS alone ≠ confidential; what matters is where submissions go.
  - Prefer uploads straight to his Google Drive, with only a log kept on the site.
  - Mind ABA Formal Opinions 477R/498, NJ ACPE Opinion 701, NYSBA Opinion 842, and NJ's SSN statute (N.J.S.A. 56:8-164).
  - Consider an established portal (Clio, MyCase) before building one.

  Nothing was built yet.
- **Possible next features:** a per-customer page (all invoices, totals billed/paid, balance) was offered but not requested yet.

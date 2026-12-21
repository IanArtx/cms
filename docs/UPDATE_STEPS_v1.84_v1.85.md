# Updating to v1.84.0 + v1.85.0 + v1.85.1 + v1.85.2 + v1.86.0 + v1.86.1 + v1.86.2 + v1.87.0 + v1.87.1 + v1.88.0 + v1.89.0 + v1.90.0 + v1.90.1 + v1.91.0 + v1.92.0 + v1.93.0 + v1.94.0 + v1.94.1 — step by step

This covers **your computer (local)** first, then **both online companies**. Do the local part first: if something goes wrong there, nothing online is affected.

The versions:
- **v1.84.0**
  - Shares are allotted inside the company; certificates and meetings show only URSB-registered shares.
  - Correction of the share register (contributions that were valued at 4,000 instead of the rate of the day).
- **v1.85.0**
  - Projects can be on their own, inside an investment, or added to one later.
  - Documents can be uploaded on project and investment pages.
- **v1.85.1** (no database change)
  - Every person involved signs receipts in their own position (recorder, approver, requesting/pledging member).
  - Settle Fines With Savings shows the savings in every currency instead of "NaN".
- **v1.85.2** (no database change)
  - The investments page shows what is held in investments now (including money market fund interest and withdrawals), not the money put in over time.
  - Closed investments count nothing; their gain or loss is listed under "Closed investments", and anything booked after closing is flagged.
- **v1.86.0** (database change)
  - New accounts are **by invitation only**: you invite people from **Members › Invitations**, and the Register page refuses anyone without an invitation link.
  - **Members › Access Requests** lists every account that never got a role, with warnings. You can **decline** the ones you don't recognise (one or many at once), block their email address, and remove them completely if they have no activity.
  - Addresses that cannot receive email (like `…@blockaid-scan.invalid`) can no longer register at all. Each night, accounts left unverified for 3 days are declined automatically.
- **v1.86.1** (no database change; one new backend package)
  - **Members › Register:** the register of members and officers, always up to date. Download it as Excel, CSV or PDF.
- **v1.86.2** (no database change)
  - The daily Bank of Uganda rate check tries again (3 times) when BoU's website has a passing problem such as "status 502", and its message says which address failed and why.
- **v1.87.0** (database change)
  - **Requisitions** go through four steps: *requested › approved › released › received*. Approving no longer pays. A **different** person (Treasurer, Assistant Treasurer or Admin) releases the money, with the account, date, method and payment reference. The person who asked then confirms receipt with their signature, and a **Requisition Form** showing every person and what they did is filed in Documents. Requisitions that were approved and paid before become *Released*, so their requesters can still confirm receipt.
  - **Meetings:** the notice date is the date the notice was actually given, not the day it was typed in. It can be corrected (with a reason) on meetings that are not closed.
  - **Proxy forms** are filled in and signed in the system by members who cannot attend (a person in the system or a typed name). They close 48 hours before the meeting; the Secretary can record a paper or late one.
  - **Accounts without a role** no longer appear in any list to pick from, cannot sign in unless invited, and are removed after 7 days. Invited people waiting for their role are kept; an account with records is declined instead.
  - **Deleting an account** no longer fails with "Something went wrong".
- **v1.87.1** (no database change)
  - Bank of Uganda stopped updating its old "OPENING RATES" file on 22 Oct 2026 (its website now shows the rates in a Power BI report). The daily rate check now reads BoU's new daily file, "Daily Exchange Rate Cards", so new rates are suggested again. It covers USD, GBP, EUR, KES, TZS and ZAR.
- **v1.88.0** (database change)
  - **Meetings** that already took place can be corrected (details, attendance, proxies, resolutions, votes). Each change needs a reason and is kept in a history. You choose who signs each meeting's minutes, resolutions and certificates.
  - **Emails:** the Admin decides, per kind of email, *Each time*, *Daily summary* or *Off*, and whether members may choose for themselves. Meeting notices and security emails always go.
  - **Annual financial statements pack** (Reports › General Ledger › Annual Pack & Books): all statements with last year beside this year, notes, directors' report and approval page with the directors' signatures. Download as PDF or Excel; the Excel file also has the trial balance, general ledger and cash book.
  - Also: a tidier FX approvals log, every chart can be grouped by days, weeks, months or years, transactions charts are line charts, My Profile has separate pages, signatures are blue everywhere, and investment documents are grouped (buying, running costs, taxes, returns…).
- **v1.89.0** (database change)
  - **Personal access limits:** the Admin can limit one person, whatever their roles — take a permission away (or give one extra), block an action (e.g. approve transfers, release requisitions, sign resolutions), set an approval limit (e.g. up to UGX 5,000,000, or only on the EUR account), or hide a part of the system. Each with a reason, and optionally from / until a date. The person is told and sees their limits under My Profile › My access.
  - **Written resolutions** saved to Documents now follow the signing and collect the Company Secretary's signature; they can be approved only once everyone has signed.
- **v1.90.0** (database change)
  - **Closing months** (Reports › General Ledger › Months): the Treasurer closes each month after a short checklist; nothing dated in a closed month can then be changed. An Admin may reopen the newest closed month with a reason, until that year's tax return is approved.
  - **Tax filing worksheet** (Tax › Corporate tax › a year): every figure for the URA return — final and provisional — as PDF or Excel. A year can be prepared only when all its months are closed. After filing, the Treasurer uploads URA's confirmation and a Director approves it: the year's months are then **locked for good**.
  - **Pledges can be pardoned** by the Treasurer or a Director, with a reason, with or without waiving the fines.
  - **Each contribution belongs to one capital goal.** Money given without a pledge shows as "without a pledge"; a pledge only takes money paid on or after the day it was made; the primary goal no longer counts other goals' money. A goal's new **Contributions** tab lists its contributions.
- **v1.90.1** (no database change)
  - The tax filing worksheet (and the annual pack) no longer fail with "timeout exceeded when trying to connect"; a failed PDF / Excel download says why.
- **v1.91.0** (database change; the backend's build command changes)
  - **The final-return worksheet follows URA's Excel return exactly** (DT-2002, the "(2023)" sheets): the same tabs and lines in URA's words, as Preview, PDF and Excel.
  - **Lines of the return** (Tax › Corporate tax): which line each category goes on. The Treasurer, Assistant Treasurer, Admin or a Director confirms or changes them.
  - **Start-up costs** (spent before incorporation) are claimed at 25% a year over four years, with a note in the PDF.
  - **TINs** come from each person's profile; shareholders show registered and actual holdings; people without a TIN are reminded.
  - **My Profile:** changes (details, photo, signature, email choices) are saved only when you review and confirm them.
  - **PDFs work online again** (they failed with "Something went wrong").
- **v1.92.0** (no database change; one new frontend package)
  - Documents no longer say "Generated: …" or "CONFIDENTIAL — For authorised members only". Instead, like a German business letter, they carry an information block (Our reference · Document No. · Document ID · Date) with a **QR code**, the codes down the left margin of every page, and fold / punch marks.
  - Scanning the QR code (or typing the code into the search box) opens the record in the system.
  - Every document — the meeting and resolution documents too — can be printed **for signing by hand**: blank signature lines, tick boxes for Agree / Disagree, no stamp.
- **v1.93.0** (database change)
  - **Pledges:** a round-1 pledge is accepted by the system at once up to the equal share — that is what is owed by the deadline. Anything above is **reserved for round 2**. A rejected pledge is dropped (nothing owed, no fine).
  - **Round 2** asks the reserves for what is still short, in proportion to each reserve; nobody pledges again. If the month is met, the reserves are released.
  - **"I have paid"** for members; the Treasurer confirms (records the payment) or declines with a reason. **Record Contribution** can pick the pledge it pays.
  - **Any fine can be pardoned** (Treasurer, Assistant Treasurer, Admin, Director — not their own), with a reason; it stays listed as Pardoned.
  - **Earlier money without a pledge** can be put on a member's pledges (goal › Contributions › Put on pledges…) — no new entry in the books, no fine.
- **v1.94.0** (database change)
  - **Office › Laws:** the Acts the system cites (Companies Act, Income Tax Act, Tax Procedures Code Act), each in versions with the section number of every provision. A new version (e.g. **Companies Act, Cap. 106**) is prepared by the Secretary / Assistant Secretary / Admin and applies once a **Director** approves it. Earlier versions are kept with their numbers.
  - Meeting documents, share capital, the annual financial statements and tax rates cite the version in use. Documents already made keep their Act; **Documents › Re-issue** makes a new version citing the Act now in use (for URSB's query).
  - **Meetings are in the calendar** at once and their entry follows them; the email still goes with the notice. A new event of the type Meeting can be made an AGM / EGM / board meeting.
  - **The company's anniversary** is in the calendar every year (from the date of incorporation); every member is told on the day.
  - **Events opens on a calendar**; the list shows a repeating event once, with its next date.
- **v1.94.1** (no database change)
  - The URA return (DT-2002 worksheet) **balances to the shilling**: retained earnings equal Section F line 17, and a rounding difference of a shilling or two goes to Section E 6(b)(vii) "Any other Reserve", with a note. URA's error "The value of Total Liability should be equal to Total Assets" no longer comes up from rounding.
  - Section D warns of shareholders without an address (URA needs every column of an owner's row).

> Safety rules
> - Paste the Render database URL only into your own terminal. Never paste it into a chat or a document.
> - Every script below has a **dry run** first. Read what it prints before saving.
> - Each migration and script runs as one database transaction. If it stops with an error, nothing from it is saved, and you can run it again.

---

## Part A — Your computer (local)

### A1. Stop what is running
In the terminal windows running the backend (`cms`) and the frontend (`cms-frontend`), press **Ctrl + C**.

### A2. Open a terminal in the `cms` folder
In File Explorer, open `company management system\cms`, click the address bar, type `powershell`, and press Enter.

### A3. Check which updates are missing (read-only)
```
node update_live_database.js
```
- With no `--url`, it uses the database in `cms\.env` (your local one).
- It prints the **database name** it reached, then a list of versions. Expect **1.84.0**, **1.85.0**, **1.86.0**, **1.87.0**, **1.88.0**, **1.89.0**, **1.90.0**, **1.91.0**, **1.93.0** and **1.94.0** to show as *missing* (only the ones you have not done yet).
- Write down the database name.

### A4. Apply the missing updates
```
node update_live_database.js --apply --confirm=<the database name from A3>
```
It should end with **"Database is now at 1.94.0."** Running it again only says "up to date".

#### A4a. If it stops with "must be owner of table …" (local only)
**Why:** some tables or functions in your local database were created by the PostgreSQL administrator account (`postgres`), for example when a file was run in pgAdmin. The system connects as the user in `cms\.env` (`DB_USER`), and PostgreSQL only lets a table's owner change it. Nothing was saved by the failed step.

**Fix, once:**
1. Look first. This changes nothing:
   ```
   node fix_local_table_owner.js
   ```
   - It asks for the password of the PostgreSQL administrator `postgres`: the one you chose when you installed PostgreSQL on this computer.
   - It lists what belongs to someone else (for example `share_certificates`, and the functions `fx_rate_on`, `recompute_transfer_fx`, `set_transaction_functional_amount`).
2. Change the owner. This changes ownership only; no data and no figures are touched:
   ```
   node fix_local_table_owner.js --apply
   ```
   It must end with "✅ Done — <your DB_USER> now owns them."
3. Run A4 again:
   ```
   node update_live_database.js --apply --confirm=<the database name from A3>
   ```
   It carries on from where it stopped, and must end with "Database is now at 1.94.0."

If your administrator account is not called `postgres`, add `--admin=<its name>` to both commands. The online (Render) databases do not need this step.

### A5. Fixed rate (only if the yellow "Not yet applied … apply_fixed_rates_v1.76.0.js" banner still shows)
```
node update_live_database.js --script apply_fixed_rates_v1.76.0.js --dry-run
```
- If the dry run ends OK, run the same command **without** `--dry-run`.
- If it stops because a contribution "would change value", skip this step. The share-register correction in A6 handles that case.

### A6. Share register: check, then correct
1. Check (read-only):
   ```
   node update_live_database.js --script check_fixed_rate_share_impact_v1.83.1.js
   ```
   Look at **section 0**.
   - "No mismatches" → go to A7.
   - Contributions are listed → continue with step 2.
2. Dry run of the correction:
   ```
   node update_live_database.js --script rebuild_share_register_v1.84.0.js --dry-run
   ```
   Read the report:
   - **1) Each member:** shares now → new, and credit now → new.
   - **2) Correction allotments:** the extra shares, each dated on its contribution.
   - Every check must say ✅. It must end with "DRY RUN — rolled back, nothing was saved".
3. Save:
   ```
   node update_live_database.js --script rebuild_share_register_v1.84.0.js
   ```
   It must end with **"✅ Saved."**

If either step says "nothing to correct" or "the opening share conversion has not run", this database needs nothing. That is fine.

### A6b. Signatories on receipts already issued (v1.85.1)
```
node update_live_database.js --script backfill_v1.85.1_receipt_signatories.js --dry-run
node update_live_database.js --script backfill_v1.85.1_receipt_signatories.js
```
- The dry run lists every share purchase receipt with who will appear on it, for example "Recorded by Amy (Assistant Treasurer); Approved by Salomon (Treasurer)".
- If the list looks right, run the second line. It must end with "✅ Saved — N receipt(s) now list everyone involved."
- Only the signatories are added; amounts, shares and dates stay as issued. Running it again changes nothing.

### A7. Packages (backend and frontend)
1. In the terminal in the `cms` folder (the one from A2):
   ```
   npm install
   ```
   This adds `exceljs`, which makes the Excel register of members (v1.86.1). Without it, only the Excel download fails (with "Cannot find module 'exceljs'"); everything else works.
2. In a terminal in the `cms-frontend` folder:
   ```
   npm install
   ```
   This also fixes the earlier "Can't resolve 'pdfjs-dist…'" error, and adds `qrcode` (v1.92.0), which draws the QR codes on documents.
3. Back in the `cms` terminal, once (v1.91.0):
   ```
   npx puppeteer browsers install chrome
   ```
   This puts the Chrome that makes PDFs into `cms\.cache\puppeteer`. It is the same step Render now does when it builds the backend.

### A8. Start everything again
Start the backend and frontend the way you normally do (for example `npm run dev` in `cms` and `npm start` in `cms-frontend`).

### A9. Check in the app (log in as Admin)
1. **Members' funds › Share capital › Registered (URSB):**
   - Click **Issue certificates for registered shares** once.
   - It answers how many were issued. A second click issues nothing new.
2. **Reports › Certificate Signing Rounds:**
   - The signatories sign the new "Registration" round.
   - The certificates are emailed once it is fully signed.
3. **Members' funds › Share capital › Allotments & Returns:** allotments marked **"Rate correction"** (if A6 saved any) are waiting for their return of allotment.
4. **Investments › Projects** is in the menu. Try **New project**, open it, and upload a document.
5. **Open an investment:**
   - The Projects card has **New project**.
   - There is an **Investment documents** card.
6. **Reports › Records check:** money market funds, investments and the new **Projects** section should show no differences.
7. **Profile:** a shareholder sees **Download Latest Registration Certificate**.
8. **Documents › a share purchase receipt › Preview:** the bottom shows one signature block per person, each with their position.
9. **Investments › Portfolio:** the first tile is **Held in Investments Now**. Its money market fund part equals the sum of the funds' balances. The chart shows "Held now (running balance)". If any investment is closed, a **Closed investments** card lists it with its result.
10. **Members' funds › Fines › Settle With Savings:** choose a member. Their savings show in each currency (no "NaN"). Fines in another currency than the ones chosen are greyed out with the reason.
11. **Office › Members** has two new tabs, **Access Requests** and **Invitations**:
    - **Access Requests › Waiting for access** lists accounts that never got a role. Fake addresses are flagged in red.
    - **Access settings** (below the list) shows *By invitation only (recommended)*.
    - Sign out, open the Register page: it says accounts are by invitation only.
    - Sign in again, go to **Invitations**, invite your own second email address, open the email and register from the link. The email is filled in for you, and you can sign in straight away. The role then waits under **Role Requests**.
12. **Office › Members › Register:**
    - It lists every member with roles, details and shares.
    - **Download Excel** gives a file with four sheets (Members, Roles, Former members, About). Open it and check it.
    - **Print / Save as PDF** shows the register on the company letterhead.
    - Where details are missing (phone, address, ID number), the page says how many; ask those members to complete *My profile*.
13. **Money › Requisitions (v1.87.0)** — you need three people for this test (or three test accounts):
    - As a member, make a small **Money Request** with a document attached.
    - As the Treasurer, **Approve** it. Check that no money left the account yet (Accounts page).
    - Still as the Treasurer: the **Release money** form says you cannot release what you approved. As the Assistant Treasurer (or Admin), **Release money**: account, date, method, reference. The payment now shows under Transactions.
    - As the member, **My Requests › Acknowledge receipt**. Then open **Documents** and preview the new **Requisition Form**: four steps with names, dates and signatures.
    - Older requisitions that were paid before show **Released** with the note "approved and paid in one step"; their requesters can acknowledge them.
14. **Office › Meetings (v1.87.0):**
    - On a meeting at *Notice issued*, click **Correct the notice date**, choose the real date, give a reason, save. The days of notice change.
    - On a general meeting more than 48 hours away, as a shareholder, **Proxies › Appoint a proxy**. Pick a person or type a name, tick, lodge. The form appears in Documents and the register shows "By proxy". **Withdraw my proxy** undoes it.
    - As the Secretary, **Record a proxy for a member**.
    - **Rules & company details** has *Proxy forms close before the meeting: 48 hours*.
15. **Office › Members (v1.87.0):**
    - **Access Requests › Access settings** shows *Remove accounts with no role after (days): 7*.
    - Pick lists elsewhere (for example Deposits › choose a member, or a meeting's chairperson) show only people with a role.
    - Try **Delete Permanently** on a test account: it is removed, or the message says which records stop it — never "Something went wrong".
16. **v1.88.0 checks:**
    - **Reports › General Ledger › Annual Pack & Books:** pick last financial year. The statements show this year and last year; the warnings box should be empty. Download **PDF** and **Excel** and open both — the totals must be the same in both and in the Balance Sheet / Income Statement tabs.
    - **Settings** there: enter the auditors (or leave empty) and bankers; check which accounts are non-current. **Notes & wording:** read the directors' report and change anything that does not fit (for example the dividends paragraph).
    - As a director, **Approval › Approve**. The PDF's approval page shows the blue signature.
    - **Settings › Email** (Admin): every kind shows *Each time*. Set one to *Daily summary* to try it; **My Profile › Email notifications** shows the choice.
    - **Office › Meetings:** open a closed meeting, **Correct this meeting**, give a reason, change something small; the *Corrections* history shows it. **Documents › Signatories:** choose who signs.
    - **My Profile:** the menu on the left opens separate pages; your signature is blue.
    - An investment's **Documents** are in groups; a chart anywhere has **Days / Weeks / Months / Years**.
17. **v1.89.0 checks** (as Admin, on a test person — not yourself):
    - **Office › Members** › on the person's row **Access limits** › *Add a rule* › *Hide a part of the system* › Tax, reason "test", **Save rule**. Sign in as that person (another browser or private window): Tax is gone from the menu, and opening `/tax` says it is not available. **My Profile › My access** shows the rule.
    - Back as Admin: **End now** on that rule with a reason. The person sees Tax again after refreshing.
    - Try an **Approval limit** (e.g. *Every approval that involves money*, UGX 1,000) on someone who approves requisitions, then let them approve a bigger one: they get "you may approve up to UGX 1,000". End the rule afterwards.
    - **Members › Personal limits** lists everyone with rules.
    - **Meetings › New written resolution**, save it to Documents before everyone signs: approving it says who is still to sign. After they sign, approve it: the Company Secretary is asked to sign.
18. **v1.90.0 checks:**
    - As Treasurer, **Reports › General Ledger › Months**: the oldest open month shows its checklist. Fix what is marked ✗ (often: run the month-end revaluation under *FX & Revaluation*), then **Close**. Try to record an expense dated in that month: it is refused with "… is closed".
    - As Admin, on the same page, **Reopen** it with a reason; the expense can now be recorded. Close it again as Treasurer.
    - **Tax › Corporate tax › a year › Filing worksheet**: choose *Final* or *Provisional*, **Preview**, then download the **PDF** and **Excel**. For a year whose months are not all closed, *Prepare for approval* names the open months.
    - (Only on a test year.) After a year is filed, upload a confirmation file as Treasurer; as a Director, **Approve and lock the year** — its months show *Locked for good* on the Months page.
    - **Capital goals › a goal › Contributions**: each contribution with what paid a pledge and what was "without a pledge". On *Pledgers*, the new *Without a pledge* column.
    - **Record contribution** now has a *Capital goal* choice. Record a small one for a secondary goal: it appears only on that goal.
    - Open a month of a goal (**Member by member**), and on someone else's unpaid pledge click **Pardon…**, give a reason, tick or leave *waive the penalties*. The pledge shows *Pardoned* and is no longer in "Still owed"; the member gets a notification.

19. **v1.91.0 checks:**
    - **Tax › Corporate tax › a year › Lines of the return › Show categories and their lines**: every income and expense category with its line (badge *Suggested*, *Confirmed*, *From its parent*, *Always this line* or *Start-up costs*). Change one, click **Save**; or **Confirm all … suggested lines as shown**. As the Secretary (or any other role) the lines can be seen but not changed.
    - **Filing worksheet (DT-2002) › Final return (after the year) › Preview**: tabs Sec B–C, D, E, F, H, SCH 1, SCH 2–3. Sec F's total (11) equals the profit before tax; there is no warning about the balance sheet. **Sec D** lists the Directors, the Secretary and shareholders with 10% or more, with TIN and *registered* / *actual* holding; anyone without a TIN shows *missing* — **Remind them now** sends them a notification.
    - Download **PDF** and **Excel**. The PDF follows URA's tabs; for the first year it has the start-up note. In Excel, change a figure in Sec F: the totals follow.
    - First year only, **Options**: *Treat the expenses before incorporation as start-up costs* is ticked; the computation shows the add-back and 25% deducted.
    - **My Profile › Personal details**: nothing can be typed until **Edit details**; change the phone, **Review changes** shows old and new, **Confirm and save**. Try leaving with an unsaved change: it asks first. **Signature**: drawing shows **Save this signature** / **Discard**. **Email notifications**: a change shows "changed — not saved" until **Save my choices**.
20. **v1.92.0 checks:**
    - **Documents** › open any saved document (for example a share purchase receipt or a meeting document) › **Preview**. Top right: *Our reference*, *Document No.*, *Document ID*, *Date* and a QR code; no "Generated" line. Down the left margin: the same codes with a small QR code. At the bottom: no "CONFIDENTIAL" line.
    - Above the page, click **For signing by hand**: the signatures, their dates and codes become blank lines (empty boxes in tables), the stamp is gone. On a written resolution the Decision column shows ☐ Agree ☐ Disagree. **Download PDF**: the file name ends in "- for signing by hand". **Electronic copy** goes back.
    - **Office › Meetings** › a meeting › any document › **Preview**: the same two choices.
    - Scan the QR code with a phone (local: only on this computer, since the address is `localhost`), or type the Document ID from the margin into the search box at the top: it shows under **Code on a document**; click it and the document opens.
21. **v1.93.0 checks** (three people help: a member, the Treasurer, and a Director):
    - As a member, **Capital goals › My pledges › Make Pledge** on the open month: type more than the equal share. The form shows *Accepted* (the equal share) and *Reserved for round 2*. Submit: the message says what was accepted and reserved, and the pledge shows "1,500 → 1,000 EUR · 500 reserved for round 2" with status **Accepted**.
    - On that pledge click **I have paid** (amount, date, how, transaction no.). It shows "waiting for the Treasurer".
    - As the Treasurer, **Capital goals › Approvals**: "Members say they paid" lists it. Open the month, **Confirm "I have paid"…**, choose the account, **Confirm and record**. The pledge shows Fulfilled (or Part paid) and the contribution appears under Transactions.
    - **Transactions › Record Contribution**: choose a member with an open pledge — **This pays a pledge** lists it. Record a small amount: the pledge's Paid goes up.
    - **Fines › All Fines**: on someone else's outstanding fine click **Pardon…**, give a reason. It shows **Pardoned** with the reason, your name and the date. On your own fine there is no Pardon button.
    - **Capital goals › the goal › Contributions**: a contribution with money "without a pledge" has **Put on pledges…** — put it on a month, give the reason. The amount moves from "Without a pledge" to "Paid a pledge"; no fine appears.
22. **v1.94.0 checks:**
    - **Office › Laws** (as a Director who did not prepare it): the Companies Act shows *In use: Companies Act, 2012* and *Waiting for a Director: Companies Act, Cap. 106* (unless you had already typed Cap. 106 in Meetings › Rules — then Cap. 106 is in use). Compare the numbers in the table, click **Approve and adopt**. Do the same for the Income Tax Act (Cap. 338) and the Tax Procedures Code Act (Cap. 343) once the numbers are checked.
    - **Meetings › Rules & company details:** *Legal references* now show Cap. 106 and its numbers (read-only, with a link to Laws).
    - **Documents › All Documents:** the resolutions and minutes made before show *Cites the Companies Act, 2012* and a scales button. Click it, give the reason (e.g. "URSB query: cite Cap. 106"): a new draft is made; **Preview** it — the heading reads *THE COMPANIES ACT, CAP. 106*. Approve it and collect the signatures again.
    - **Events:** opens on the calendar; your meetings are in it. **List** shows one row per event. **New Event** › type *Meeting* › *Is this a company meeting?* › *Board meeting*, fill in and save: the meeting appears under Meetings & resolutions.
    - **Tax › Registration:** the date of incorporation is filled in — **Events › List** has *Anniversary of …*, repeating every year with its next date.
    - **Tax › Settings:** each rate's law now reads e.g. *s.127, Income Tax Act, Cap. 338* (after that version is approved).
23. **v1.94.1 check:** **Tax › Corporate tax › FY2025/26 › Filing worksheet › Final › Preview** — Sec D-E: line 5 and line 9 are the same number; 6(b)(ix) equals Section F line 17. If a rounding difference was put right, *Notes* says how much and where.

If all of that works, go online.

---

## Part B — Online (do B1–B6 for company 1, then again for company 2)

The share register problem was first seen on one company, but **the other company may have the same problem**, so both get the full check.

### B1. Maintenance on
In that company's online system, go to **Settings › Maintenance**, turn it on, and optionally email the members.

### B2. Copy that company's database URL
1. In the Render dashboard, open that company's **database** (for example `cms-db`, then later `cms-b-db`).
2. Go to **Connect › External Database URL** and click copy.

Use that URL in place of `"…"` below. Keep the quotes.

### B3. Check, then apply the updates
```
node update_live_database.js --url "…"
node update_live_database.js --url "…" --apply --confirm=<database name it printed>
```
It must end with "Database is now at 1.94.0."

### B4. Fixed rate (only if that company still shows the yellow banner)
```
node update_live_database.js --url "…" --script apply_fixed_rates_v1.76.0.js --dry-run
node update_live_database.js --url "…" --script apply_fixed_rates_v1.76.0.js
```
Run the second line only if the dry run was OK.

### B5. Share register: check, dry run, save
```
node update_live_database.js --url "…" --script check_fixed_rate_share_impact_v1.83.1.js
node update_live_database.js --url "…" --script rebuild_share_register_v1.84.0.js --dry-run
node update_live_database.js --url "…" --script rebuild_share_register_v1.84.0.js
```
- For the company that failed before, expect about **736 → 759 shares** in total.
- Save (the third line) only if every check in the dry run said ✅.
- "Nothing to correct" means that company is fine.

### B5b. Signatories on receipts already issued (v1.85.1)
```
node update_live_database.js --url "…" --script backfill_v1.85.1_receipt_signatories.js --dry-run
node update_live_database.js --url "…" --script backfill_v1.85.1_receipt_signatories.js
```
Save (the second line) only if the people listed in the dry run look right.

### B6. Repeat B1–B5b for the other company
Use the **other** database's URL.

---

## Part C — Publish the new code (once, for both companies)

### C1. Push to GitHub
With **GitHub Desktop**:
1. Open the repository.
2. Check the list of changed files.
3. Write the summary `v1.94.1 — URA return balances to the shilling`.
4. Click **Commit to main**, then **Push origin**.

Or in a terminal at the project folder:
```
git add -A
git commit -m "v1.94.1 — URA return balances to the shilling"
git push
```

### C2. Wait for Render
Every service (both backends and both frontends) redeploys by itself. Wait until each one shows **Live** in the Render dashboard. The version shown at the bottom of the menu becomes **1.94.1**.

### C3. Check each backend's Build Command (v1.91.0)
In the Render dashboard, open each **backend** (company 1 and company 2) › **Settings › Build Command**. It must read:
```
npm install && npx puppeteer browsers install chrome
```
If it still says only `npm install`, paste the line above, **Save**, then **Manual Deploy › Deploy latest commit**. In the deploy log you should see Chrome being downloaded. Then try a PDF (for example Tax › Filing worksheet › PDF). If a PDF still fails, the message now says why — copy that message (not any URL) to me, together with the last lines of the backend's **Logs**.

## Part D — In each online company
1. **Share capital › Registered (URSB) › Issue certificates for registered shares**, once.
2. The signatories sign the Registration round under **Reports › Certificate Signing Rounds**.
3. **Reports › Records check:** no differences expected.
4. **Remove the accounts you don't recognise (v1.86.0):**
   1. Open **Office › Members › Access Requests**. *Waiting for access* lists every account that never got a role.
   2. Read each row: the warnings (red = fake address or scanner), when it registered, from which internet address, and which role it asked for.
   3. Click **Select the … flagged in red**. This picks the `scan-…@blockaid-scan.invalid` accounts. Also tick anyone else you don't know, for example "Monica Smith".
   4. Click **Decline selected**. Choose the reason "Not known to the company" (or type your own). Keep both boxes ticked:
      - **Block the email address**;
      - **Remove the account completely if it has no activity**.
   5. Click **Decline access**. The message says how many were declined and how many removed.
   6. An account that has any record is kept but inactive. It shows under **Declined**, where **Restore** undoes it.
   7. If you declined someone by mistake: **Declined › Restore** (or **Blocked addresses › Unblock** if it was removed). Then send them an invitation.
5. **Invite** any real member who has not registered yet: **Members › Invitations**. Enter their email, name and role, then **Send invitation**.
   - From v1.87.0, anyone without a role is removed by the system 7 days after registering, and cannot sign in meanwhile unless invited. Give a role (Members › Manage Roles) to every real member who still has none **before the first night after the update**.
6. **Requisitions (v1.87.0):** in **Money › Requisitions › All Requests**, requisitions paid before the update show **Released**. Tell the members concerned to open *My Requests* and click **Acknowledge receipt** — that files their Requisition Form.
7. **Meetings (v1.87.0):** for any meeting not yet closed whose notice date is wrong, click **Correct the notice date**.
8. **v1.88.0:** **Settings › Email** — decide which emails go each time, as a daily summary or not at all. **Reports › General Ledger › Annual Pack & Books › Settings** — auditors, bankers, non-current accounts; then the directors approve each finished year.
9. **v1.89.0:** if some people must be limited (for example approvals above an amount, or a director who does not sign resolutions), set it under **Members › Access limits**. Nothing is limited until you add a rule.
10. **v1.90.0:**
    1. **Capital goals:** open each goal's **Contributions** tab. Past contributions were put in their goal automatically; move any that belong elsewhere (Treasurer or Assistant Treasurer), and add the ones listed under *Contributions in no goal*.
    2. **Months:** the Treasurer closes the months that are finished, oldest first (Reports › General Ledger › Months). Do it at a quiet time — after closing, nothing dated in those months can be changed without an Admin reopening them.
11. **v1.91.0:**
    1. **Tax › Corporate tax › FY2025/26 › Lines of the return:** a Treasurer, Assistant Treasurer, Admin or Director goes through the lines and confirms or changes them (the worksheet warns until every line is confirmed).
    2. The FY2025/26 computation now claims the start-up costs at 25% a year, which changes the chargeable income. If that year is already **Prepared**, a Director clicks **Send back**, and the Treasurer prepares it again so the approved figures include the change.
    3. Everyone named on the worksheet's **Sec D** as *missing* adds their TIN under **My Profile › Personal details** (they are reminded automatically).
12. **v1.92.0:** open one document online, scan its QR code with a phone and check that it opens that company's own system at the right record. Tell the members: to sign on paper, open the document, choose **For signing by hand**, print and sign; keep the signed paper (or a scan of it) with the company's records — the codes in its margin match it to the record in the system.
13. **v1.93.0:**
    1. **Capital goals › the open month:** check the pledges — each shows Pledged, Accepted and Reserved. The pledges of the month still in round 1 were converted by the update (accepted up to the equal share, the rest reserved); months already past round 1 are unchanged.
    2. **Earlier money:** for each goal open **Contributions** and use **Put on pledges…** for money that was meant for a pledge but shows "without a pledge".
    3. **Fines:** pardon the fines that should not stand (with the reason) — they stay listed as Pardoned.
    4. Tell the members: pay as usual and press **I have paid** on the pledge; pledging above the equal share reserves the rest for round 2.
14. **v1.94.0:**
    1. **Office › Laws:** a Director (not the one who prepared it) approves **Companies Act, Cap. 106** — and, once the numbers are checked, the Income Tax Act Cap. 338 and the Tax Procedures Code Act Cap. 343.
    2. **URSB query:** Documents › All Documents › on the special resolution, the written resolution and the AGM minutes (each shows *Cites the Companies Act, 2012*) click the scales button, reason "URSB query: cite Cap. 106". Approve each new draft, collect the signatures (or print *For signing by hand*), and upload them to URSB.
    3. **Tax › Registration:** check the date of incorporation — the yearly anniversary follows it.
    4. **Events:** check that the meetings are in the calendar.
    5. **v1.94.1 — before filing the FY2025/26 return:** download the filing worksheet (Final) again and copy Section E from it — lines 5 and 9 now agree. Ask the shareholders named in the Section D warning to add their address and TIN, then download it once more.
15. **Settings › Maintenance:** turn it off.

## Part E — Afterwards, with URSB
1. For every allotment marked **"Rate correction"**, file the return of allotment with URSB.
2. In **Allotments & Returns**, tick those allotments and **mark them filed** with the URSB reference.
3. The system then counts them as registered and issues each member a **Registration certificate** showing the increase and the effective date. They are emailed after signing.

Some of these returns may show as **overdue**, because the allotments are dated on the original contributions. This is expected. File them as soon as you can.

---

## If something goes wrong
| What you see | What to do |
|---|---|
| `That --url is not a valid connection string` | Copy the **External** Database URL again (it starts with `postgresql://`) and keep the quotes around it. |
| `--confirm` refused | Type the database name exactly as the check printed it. |
| A migration stops with an error | Nothing from that file was saved. Copy the error message (not the URL) to me. |
| Rebuild says "split/consolidation" or "dividend declared on or after …" | Nothing was saved. Send me the message; a person has to decide about those first. |
| Rebuild check fails ("A check failed, so nothing was saved") | Send me the printed lines (not the URL). |
| A page is blank after the update | Refresh with Ctrl + F5. Locally, run `npm install` in `cms-frontend` again. |
| Records check shows a project difference | Open the project. The page shows both figures. Send me the project reference. |
| A member says "Accounts are by invitation only" | Send them an invitation (Members › Invitations). If the email doesn't arrive, copy the link shown after sending and give it to them yourself. |
| "This invitation was sent to a different email address" | They must register with the exact address you invited. Invite the address they actually use. |
| "Access for this account was declined" when someone signs in | Members › Access Requests › Declined › Restore, then give them a role. |

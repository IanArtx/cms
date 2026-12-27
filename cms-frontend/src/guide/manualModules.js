// ============================================================
// USER MANUAL — THE PAGES (v1.82.0)
// One entry per page, in menu order. Read by the About page, the
// downloadable PDF and the "Tour this page" tours (see manualContent.js).
//
//   {
//     id, navId        — navConfig id the page's visibility follows
//                        (always: true = everyone signed in;
//                         auditorOnly: true = the Auditor's page)
//     group, title, path, where (how to get there), who (who uses it)
//     summary          — one line
//     purpose          — paragraphs: what it does
//     tabs             — [{ name, what }]
//     tasks            — [{ title, who?, steps: [] }]  step by step
//     rules, tips      — points
//     tour             — the page tour: [{ tab | button | target, title?, text }]
//                        target: 'title' | 'actions' | 'tabs'
//                        A step whose tab/button is not on the screen
//                        (the person's role does not have it) is skipped.
//     match            — extra paths (RegExp) the page tour also runs on
//     details          — detail pages under this page, same shape (title,
//                        match, purpose, tasks, tour)
//   }
// ============================================================

export const MODULE_GROUPS = [
    { id: 'home',        label: 'Home and your own pages' },
    { id: 'money',       label: 'Money' },
    { id: 'members',     label: "Members' funds" },
    { id: 'investments', label: 'Investments' },
    { id: 'compliance',  label: 'Compliance' },
    { id: 'office',      label: 'Office' },
    { id: 'system',      label: 'System' }, // v1.102.0
];

export const MODULES = [
    // ========================================================
    // HOME
    // ========================================================
    {
        id: 'dashboard', navId: 'dashboard', group: 'home', title: 'Home', path: '/',
        where: 'Menu › Home (top of the menu), the company logo, or Home on the phone bottom bar.',
        who: 'Everyone. What it shows depends on your role and whether you hold shares.',
        summary: 'Your starting page (v1.96.0): your stake, this month\'s call, what you owe, what is waiting for you, and — for Directors and the Treasury — the company today.',
        purpose: [
            'If you hold shares you see "My stake": what your shares are worth, how many you hold and your percentage. Tap it for My standing.',
            'Below it, this month\'s capital call with one-tap Pledge, and three tiles coloured by meaning: I owe (amber), My credit (teal), Savings (blue).',
            '"Waiting for you" lists the first three things only you can do, or your role must approve; "All" opens To do.',
            'Directors and the Treasury also see "Company today" (the account balances) and can open the full company dashboard.',
        ],
        tasks: [
            { title: 'Pledge for this month', steps: ['Tap Pledge (your equal share) or Other.', 'The pledge conversation opens: check what it means and tap Send pledge.'] },
            { title: 'Switch between light and dark', steps: ['On a phone tap the moon (or sun) beside your name; on a computer it is in the bar at the top. Or Menu › Appearance: Same as my phone, Light or Dark.', 'Until you choose, the system follows your phone\'s setting.'] },
        ],
        tips: ['On a phone the bar at the bottom has your five places: Home, To do, + (Quick add), Alerts and Menu.'],
    },
    {
        id: 'todo', navId: 'todo', group: 'home', title: 'To do', path: '/todo',
        where: 'To do on the phone bottom bar, or Menu › To do.',
        who: 'Everyone.',
        summary: 'Everything waiting for you in one list: what only you can do first, then what your role must approve.',
        purpose: [
            'Today: signatures, attendance to confirm, money you owe that is due or late, your e-signature consent. This week: money released to you to confirm, pledges you can still make. For your role: approvals (pledge payments to confirm, held money entries, new versions of an Act, role requests, investments, loans, grants, service fees).',
            'The order follows fixed rules (most urgent first). Each button opens the page that does it, so every rule there — second approver, closed months, consent — still applies.',
        ],
        tasks: [{ title: 'Clear the list', steps: ['Tap the coloured button on an item.', 'Do it on the page that opens; come back to To do — the item is gone.'] }],
    },
    {
        id: 'standing', navId: 'standing', group: 'home', title: 'My standing', path: '/standing',
        where: 'Home › My stake, the tiles on Home, or Menu › My standing.',
        who: 'Every member (their own).',
        summary: 'Your position with the company: shares, credit, what you owe, savings, and your transactions.',
        purpose: [
            'The top card shows your net position (shares + credit − what you owe) when they are in the same currency, otherwise what your shares are worth.',
            'What I owe lists each open pledge (with Pay) and any fine still open. Transactions can be filtered: Payments, Shares, Fines.',
            'Full portfolio opens the printable My portfolio page.',
        ],
    },
    {
        id: 'statistics', navId: 'statistics', group: 'home', title: 'Statistics', path: '/statistics',
        where: 'Menu › Statistics.',
        who: 'Everyone sees the company figures and their own. Member by member, Office and governance, System use and System health: the Directors, the Treasury, the Secretary and the Admin.',
        summary: 'What one share is worth, where the money went, how members pay, what the law asks for next, and which figures need a look (v1.99.0, v1.100.0).',
        purpose: [
            'Every figure is worked out from the same records as the page it belongs to, so it is always the same as there. Tap the small i on a chart to read in plain words how it is worked out, with the sum and the months.',
            'Choose the time at the top: this month, a financial year (1 July to 30 June) or all. Amounts are in UGX with EUR beside them.',
            'There is no score and no ranking of members.',
        ],
        tabs: [
            { name: 'Overview', what: 'Value of one share, cash above the floor, why the value changed, growth beside a treasury bill and prices, costs, budget, next money back, largest holding, next legal deadline. PDF makes a paper version.' },
            { name: 'Members and pledging', what: 'Collected of what was called, when payments arrived, money overdue by age, answers in round 2, fines. No names.' },
            { name: 'Member by member', what: 'Officers only: who paid when, and the figures behind it, A to Z.' },
            { name: 'Capital goals', what: 'Where a goal is and should be, how the months ended, and what if. A month that collected little is only noted here.' },
            { name: 'Money and FX', what: 'The balance of each account, where the cash went, the room above the spending floor, spending against the budget, running costs by month, and transfer rates beside the Bank of Uganda rate.' },
            { name: 'Investments', what: 'The company value and why it changed, growth beside a treasury bill and prices, when money comes back, how spread out it is, income after tax, and tax withheld with its proof.' },
            { name: 'Office and governance', what: 'Officers only: money requests step by step, meetings, decisions, registers, signatures, and controls such as expenses without a receipt.' },
            { name: 'Legal deadlines', what: 'Everything the law asks for by a day. Tax, allotments and resolutions come from the system; the annual return, licences and data protection are entered here. The officers mark them as done, and a repeating one makes its next date.' },
            { name: 'My figures', what: 'Only you: what your shares are worth, your payments, reserves, fines and meetings.' },
            { name: 'Figures to look at', what: 'What the nightly check found unusual, in three levels, and the limits.' },
            { name: 'System use', what: 'Officers only, totals only: how many people sign in and which parts they use. Never who looked at what. A number below 3 is hidden.' },
            { name: 'System health', what: 'Officers only: the nightly checks (agrees, rounding or differs), time the system was down, speed, errors, emails, backups, security and size.' },
        ],
        tasks: [
            { title: 'Check a figure', who: 'Directors, Treasury (the Secretary for what only officers see)', steps: ['Open Figures to look at.', 'Open the records and see what happened.', 'Click Mark as checked and write what you found. You cannot check something about yourself or that you recorded.'] },
            { title: 'Find out why two figures differ', who: 'Admin, Directors, Treasurer, Assistant Treasurer', steps: ['Open System health, or click the line about the books on the overview.', 'A check says agrees, rounding or differs. Rounding is a few cents only: nothing is missing and there is nothing to do.', 'On a check that differs click Find the cause. It names the entry, the account, the month or the member, with a link, and says what to do.', 'After the correction click Check again now.'] },
            { title: 'Confirm that a large holding is right', who: 'A Director or the Treasurer, never the person who recorded the investment or is responsible for it', steps: ['Open Figures to look at.', 'On the holding, click This is right and give the reason.', 'It is now information only. It warns again if it grows by more than 10 points.'] },
            { title: 'Add a legal deadline', who: 'Admin, Secretary, Assistant Secretary, Treasury, Directors', steps: ['Open Legal deadlines › Add a deadline (or Add beside one that is not on the list yet).', 'Say what it is, who asks for it, the day, and how often it repeats.', 'The Secretary, the Treasurer and the Directors are reminded 30 and 7 days before, and on the day.'] },
            { title: 'Mark a legal deadline as done', who: 'The same people', steps: ['Click It is done on the deadline.', 'Enter the day and their reference, then Mark as done. If it repeats, the next one appears by itself.', 'Tax returns, allotments and resolutions are marked as filed on their own page (Open).'] },
            { title: 'Note a backup', who: 'Admin', steps: ['Look at the newest backup on Render.', 'Open System health › Note a backup or a test, choose what you did, the day, and what you saw.', 'Every 90 days, restore one backup to a test database and note that too.'] },
            { title: 'Change a limit', who: 'Admin or Treasurer', steps: ['Open Figures to look at › The limits.', 'Click Change, enter the new limit and the reason, and save.'] },
        ],
        tips: ['The three levels: Critical is told at once, Warning in one summary each Monday, Information in the monthly report.'],
        match: [/^\/statistics\//],
        tour: [{ target: 'title', text: 'The company in figures. The small i on each chart explains how it is worked out.' }, { button: 'PDF', text: 'The overview on paper.' }],
    },
    {
        id: 'company', navId: 'company', group: 'home', title: 'Company dashboard', path: '/company',
        where: 'Menu › Company dashboard (top of the menu), or Home › Company today › Open the company dashboard.',
        who: 'The Directors, Admin, Secretary and the Treasury. What it shows depends on your role.',
        summary: 'The company\'s standing at a glance (this was the starting page until v1.96.0).',
        purpose: [
            'The Dashboard is the first page after signing in. Financial roles see the company\'s balances and activity; a member who is only a Shareholder sees their own dashboard (their shares, contributions, dues and what is waiting for them).',
            'If you are a Shareholder and also hold another role, a "Which dashboard" switch at the top lets you choose My dashboard or Company dashboard.',
        ],
        tabs: [
            { name: 'Stat cards', what: 'Primary Account balance, the Savings pool (all member savings), the Side Fund balance and other headline figures.' },
            { name: 'Pending Approvals', what: 'Items waiting for your decision — click one to open it.' },
            { name: 'Meeting actions', what: 'Meetings you should confirm attendance for and resolutions waiting for your signature ("I\'m here in person", "Read and sign").' },
            { name: 'Capital goals', what: 'Progress of the active capital goals.' },
            { name: 'Money Owed To / By the Company', what: 'Loans received and given, grants still expected, side fund dues overdue, fines and service fees outstanding.' },
            { name: 'Recent Transactions, Upcoming Events, Investment Performance', what: 'The latest entries (View all opens Transactions), events in the next 30 days and how the investments are doing.' },
        ],
        tasks: [
            { title: 'Deal with something waiting for you', steps: ['Look at Pending Approvals (or the bell).', 'Click the item — its page opens on the record.', 'Approve, refuse or confirm it there.'] },
        ],
        tips: ['A red number on the bell means something new — it is the same list as Pending Approvals plus events and messages.', 'Every chart in the system has Days / Weeks / Months / Years above it: choose how the figures are grouped (weeks start on Monday). The choice is remembered for that chart on this device; hover a point to see the period and each line\'s name.'],
        tour: [
            { target: 'title', text: 'The company dashboard. The cards below change with your role.' },
            { button: 'My dashboard', title: 'Which dashboard', text: 'If you are a Shareholder with another role, switch here between your own figures and the company\'s.' },
        ],
    },
    {
        id: 'my-portfolio', always: true, group: 'home', title: 'My portfolio', path: '/portfolio',
        where: 'Click your picture or name at the bottom of the menu, or your picture (top right) › My portfolio.',
        who: 'Every member (their own). Admins and the Treasurer can open any member\'s portfolio from System › Members › View Portfolio.',
        summary: 'Everything you hold in the company on one page, ready to print.',
        purpose: [
            'Shows your shares held and your percentage, their current value, everything you have contributed, your savings balance in each currency, side fund dues overdue, fines outstanding, your deposit balance, loans, roles held and your contribution history.',
        ],
        tasks: [
            { title: 'Print or save your statement', steps: ['Open My portfolio.', 'Click Print / Save as PDF.', 'In the viewer click Print and choose "Save as PDF".'] },
        ],
        tour: [
            { target: 'title', text: 'Your portfolio — shares, contributions, savings, dues, fines and deposits on one page.' },
            { button: 'Print / Save as PDF', text: 'Keep a copy as a PDF or print it.' },
        ],
    },
    {
        id: 'profile', always: true, group: 'home', title: 'My profile', path: '/profile',
        where: 'Your picture (top right) › My profile.',
        who: 'Everyone (their own).',
        summary: 'Your personal details, holdings, signature, sign-in security and email choices — each on its own page, chosen from the menu beside your photo (a drop-down on phones).',
        tabs: [
            { name: 'About me › Overview', what: 'Your account status, roles, member since, last sign-in and personal information at a glance.' },
            { name: 'About me › Personal details', what: 'Name, phone, nationality, ID/passport, TIN (Uganda, 10 digits), tax residency, address and emergency contact. Read-only until you click Edit details; nothing is saved until you review and confirm.' },
            { name: 'About me › Photo & avatar', what: 'Upload, crop or remove your photo (also the camera button on your photo). A chosen avatar is only previewed until you click Use this avatar.' },
            { name: 'My holdings', what: 'Shares & certificates (shareholding, share value, contributions, amount due, banked credit, certificates) and your side fund.' },
            { name: 'Signing › My signature', what: 'Draw your signature, then click Save this signature (or Discard). It is stored in blue ink and used on documents you sign. Below it: your consent to electronic signatures — in force until when, Renew now, Withdraw, and your signed consent forms (View).' },
            { name: 'Sign-in & security', what: 'Password, Email address (takes effect when you click the link sent to the new address) and Two-factor authentication.' },
            { name: 'Preferences › Email notifications', what: 'How you hear about each kind of thing by email: Each time, Daily summary or Off — for the kinds the Admin lets members choose. Everything still appears in the bell. Changes are kept only after Save my choices.' },
        ],
        tasks: [
            { title: 'Change your personal details', steps: ['Open About me › Personal details and click Edit details.', 'Change only what you mean to change, then click Review changes: a table shows each field before and after.', 'Click Confirm and save (or Back to editing / Cancel). Only the fields you changed are saved. Leaving the page with unsaved changes asks first.'] },
            { title: 'Save a new signature', steps: ['Open Signing › My signature and draw it.', 'Click Save this signature and confirm — it replaces the one on your future documents. Discard keeps the old one.'] },
            { title: 'Give or renew your consent to electronic signatures', steps: [
                'Click Give my consent (or Renew my consent) on the line at the top of the screen, or Read and sign the consent under Signing › My signature. The form also opens by itself when you sign something without a valid consent.',
                'Read the form — your name, position and the dates are filled in. If you have no signature yet, draw it in the form and save it.',
                'Tick "I have read this form …" and click Sign the consent. Whatever you were signing carries on by itself.',
                'It lasts a year (or six months, if the company chose that). You are reminded 30 and 7 days before it runs out.',
            ] },
            { title: 'Withdraw your consent', steps: ['Signing › My signature › Withdraw my consent, give the reason, click Withdraw. Until you consent again you cannot sign in the system; documents you already signed stay signed.'] },
            { title: 'Choose which emails you get', steps: ['Open Preferences › Email notifications.', 'For each kind choose Each time, Daily summary (one email a day at the time shown) or Off. A padlock means the Admin has fixed it for everyone.', '"Use company setting" goes back to the Admin\'s choice. Meeting notices and security emails always come.', 'Click Save my choices (or Discard).'] },
            { title: 'Change your photo', steps: ['Open About me › Photo & avatar (or click the camera on your photo).', 'Choose a picture, crop it and save. Remove avatar puts the initials back.'] },
            { title: 'Switch on two-factor authentication', steps: ['Open Sign-in & security › Two-factor authentication.', 'Follow "Enable 2FA": scan the code with an authenticator app.', 'Type the 6-digit code from the app to confirm. From now on sign-in asks for a code.'] },
            { title: 'Change your password', steps: ['Open Sign-in & security › Password.', 'Enter your current password, then the new one twice, and save.', 'Forgot your current password? Use "Forgot your current password?" to get a reset link by email.'] },
        ],
        rules: ['A TIN, when given, must be 10 digits. Tax residency decides the withholding tax on payments made to you.', 'Sign-in & security › My access lists any limit an Admin has set on your account (with the reason and dates). Without any, you can do everything your roles allow.'],
        tour: [
            { tab: 'Summary', text: 'Your shares, contributions, what is due and your certificates.' },
            { tab: 'Personal Info', text: 'Your details — Edit details, Review changes, Confirm and save. Keep your TIN and tax residency correct (the tax return needs it).' },
            { tab: 'Signature', text: 'Draw your signature, then Save this signature; it is used on documents you sign.' },
            { tab: 'Password & Email', text: 'Change your password or your email address.' },
            { tab: 'Security', text: 'Switch on two-factor authentication for extra protection.' },
        ],
    },
    {
        id: 'drafts', always: true, group: 'home', title: 'Unfinished forms', path: '/drafts',
        where: 'Your picture (top right) › Unfinished forms.',
        who: 'Everyone (their own only).',
        summary: 'Forms you started and did not submit, kept for you.',
        purpose: ['Lists each form you started (requisitions, money entries, meetings, minutes, generated documents …) with when it was last kept. See also Part 1, "Unfinished forms".'],
        tasks: [
            { title: 'Carry on with a form', steps: ['Click Open beside it.', 'The form opens with your typing back in place — finish it and submit.'] },
            { title: 'Throw one away', steps: ['Click Discard and confirm.'] },
        ],
        tour: [
            { target: 'title', text: 'Every form you started and did not submit. Open carries on; Discard throws it away.' },
        ],
    },

    // ========================================================
    // MONEY
    // ========================================================
    {
        id: 'accounts', navId: 'accounts', group: 'money', title: 'Accounts', path: '/accounts',
        where: 'Menu › Money › Accounts. Also: top bar › Balances › Open Accounts.',
        who: 'Financial roles. New accounts need the system configuration permission (Admin).',
        summary: 'The company\'s bank accounts, their balances, exchange rates, the share price and floor limits.',
        purpose: [
            'Shows each account — the Primary (Euro) account, the operational accounts (for example UGX) and the Savings account — with its current balance. Open an account to see its full ledger, inflows and outflows and a balance chart.',
            'Also where the Treasurer keeps the reference exchange rates, the share (issue) price and each account\'s floor limit.',
            'Bank of Uganda daily rates (since 1.83): every weekday morning the system reads Bank of Uganda\'s published opening rates (bou.or.ug) and SUGGESTS the day\'s rate for each of the company\'s currencies. Nothing enters the books until a Treasurer, Assistant Treasurer or Admin approves it; the approved rate then shows "Bank of Uganda · approved by …". A rate you entered by hand is never replaced.',
        ],
        tasks: [
            { title: 'Add an operational account in another currency', who: 'Admin', steps: ['Click New Account.', 'Choose its type (Secondary), currency, name, reference prefix and bank details (bank, branch, account number, SWIFT). Tick "No real bank behind it" for a virtual account.', 'Save. It appears in the list and in transfers.'] },
            { title: 'Set an exchange rate', who: 'Treasurer', steps: ['In Currency Exchange Rates click Set Rate.', 'Choose the currency, enter the rate and the date it applies from, and save. Market History keeps every rate.', 'It is recorded as "Entered by hand" with your name. Enter it the way the pair is already kept (1 EUR = … UGX); the opposite direction is refused with the converted figure.'] },
            {
                title: 'Approve the day\'s Bank of Uganda rates', who: 'Treasurer / Assistant Treasurer / Admin',
                steps: [
                    'You are notified "Exchange rates for <date> ready to approve" (or open Money › Accounts › Bank of Uganda daily rates).',
                    'Each waiting rate shows the middle rate (the one used), BoU\'s buying and selling rates, the rate on file before it and the change in %.',
                    'Click Approve. A rate marked "Please check" (it moved more than the limit, the backup source disagrees, or BoU\'s table is old) first needs the "I have checked this rate" tick.',
                    'Or click Reject and say why — nothing changes in the books.',
                    '"Approve all not flagged" approves every waiting rate that is not marked "Please check". "Check BoU now" reads the table straight away instead of waiting for the next scheduled check.',
                ],
            },
            { title: 'Set or propose the share price', who: 'Treasurer', steps: ['In the share price card click Set Price (the first time; every active shareholder is notified).', 'Once a price exists the button reads Propose a Change: enter the new price; it goes to Members\' funds › Share capital › Changes for approval.'] },
            { title: 'Update a floor limit', who: 'Treasurer / Assistant Treasurer', steps: ['Open the account.', 'Click Update Floor Limit, enter the new limit and a note.', 'The floor can be changed once every six months.'] },
            { title: 'Record money in or out of one account', who: 'Treasurer / Assistant Treasurer', steps: ['Open the account (Open — details and connected documents).', 'Click Record Inflow or Record Expense and fill in the form (see Transactions).'] },
        ],
        rules: [
            'The Primary Account receives shareholders\' contributions; money leaves it only by transfer to an operational account, or as spending that never takes it below its floor limit.',
            'The Savings Account never has a floor limit.',
            'Two rates for the same currency pair can never start on the same day. The daily Bank of Uganda check never replaces a rate already on file: if you typed one, the BoU suggestion for that date is closed as "Hand-entered rate kept".',
            'Approving a Bank of Uganda rate (or typing one) re-values the affected entries in UGX, but only in months not yet closed by the month-end revaluation.',
        ],
        tour: [
            { target: 'title', text: 'Every company account and its live balance. Click an account to open its ledger.' },
            { button: 'New Account', text: 'Add another operational account or currency (Admin).' },
            { button: 'Set Rate', text: 'Keep the exchange rates used to value foreign-currency money. A rate typed here is marked "Entered by hand".' },
            { tourId: 'bou-rates', title: 'Bank of Uganda daily rates', text: 'Each weekday the system suggests BoU\'s rate for each currency. A person approves or rejects it — nothing enters the books by itself, and hand-entered rates are never replaced.' },
            { button: 'Set Price', title: 'Share price', text: 'Set the share (issue) price. Every active shareholder is notified.' },
            { button: 'Propose a Change', title: 'Share price', text: 'Once a price is set, changes are proposed here and approved under Members\' funds › Share capital › Changes.' },
            { button: 'Record Inflow', text: 'Inside an open account: record money coming in.' },
            { button: 'Record Expense', text: 'Inside an open account: record money paid out.' },
            { button: 'Update Floor Limit', text: 'The lowest balance this account may reach — changeable once every six months.' },
        ],
    },
    {
        id: 'transactions', navId: 'transactions', group: 'money', title: 'Transactions', path: '/transactions',
        where: 'Menu › Money › Transactions. Quick: + New › Record a contribution / Record an expense.',
        who: 'Financial roles see it; the Treasurer and Assistant Treasurer record; reversals need a second person.',
        summary: 'Every money entry in every account: contributions, expenses, returns and their reversals.',
        purpose: [
            'The full ledger of all accounts with filters (account, category, type, dates, investment), search by reference or Public ID, CSV export and print.',
            'Entries recorded by anyone other than the Treasurer or an Admin wait in Awaiting approval before they reach the ledger.',
        ],
        tabs: [
            { name: 'Ledger', what: 'All posted entries, newest first. Click one to open it.' },
            { name: 'Reversal requests', what: 'Requests to cancel an entry, waiting for a second person.' },
        ],
        tasks: [
            {
                title: 'Record a shareholder\'s contribution', who: 'Treasurer / Assistant Treasurer',
                steps: [
                    'Click Record › Record Contribution (or + New › Record a contribution).',
                    'Choose the shareholder and the account (normally the Primary Account), and enter the amount, the date the money arrived (value date) and the category (INCOME › CAPITAL › CONTRIBUTION).',
                    'Choose the Capital goal it is for (or leave the primary goal for the date). It pays the member\'s pledge only if the pledge was made on or before this date.',
                    'Add a description and save. The entry gets its reference, the shareholder is notified and their shareholding is updated.',
                    'A date in a closed month is refused — use a date in an open month or ask an Admin to reopen it.',
                ],
            },
            {
                title: 'Record an expense', who: 'Treasurer / Assistant Treasurer',
                steps: [
                    'Click Record › Record Expense (or + New › Record an expense).',
                    'Choose the account, amount, value date and the most specific expense category, and describe what it was for.',
                    'If it is for an investment, choose the investment so it is counted against it.',
                    'Save. The system refuses an expense that would take an account below its floor limit.',
                ],
            },
            { title: 'Connect a document (receipt, invoice) to an entry', steps: ['Open the entry.', 'Click Connect document and pick the document from the library (upload it first under Documents if needed).'] },
            {
                title: 'Correct a mistake (reversal)',
                steps: [
                    'Open the wrong entry and click Request reversal. Give the reason.',
                    'A different Treasurer, Assistant Treasurer or an Admin opens Reversal requests and clicks Approve and post (or Refuse). You can Withdraw your request while it waits.',
                    'Once approved, a reversing entry cancels the original. Record the correct entry afresh.',
                ],
            },
            { title: 'Export or print', steps: ['Set the filters you want.', 'Click Export CSV for a spreadsheet, or Print for a printable statement.'] },
        ],
        rules: [
            'Posted entries are never edited or deleted — only reversed.',
            'The person who asked for a reversal cannot approve it.',
            'Note: the Record button is shown to anyone with the transaction permission, but the system only accepts entries from the Treasurer or Assistant Treasurer.',
        ],
        tour: [
            { tab: 'Ledger', text: 'Every posted money entry. Use the filters and search to find one; click it to open it.' },
            { tab: 'Reversal requests', text: 'Requests to cancel an entry wait here for a second person to approve or refuse.' },
            { button: 'Record', text: 'Record a contribution or an expense (Treasurer and Assistant Treasurer).' },
            { button: 'Export CSV', text: 'Download the filtered list as a spreadsheet.' },
            { button: 'Print', text: 'A printable statement of the filtered entries.' },
        ],
    },
    {
        id: 'budget', navId: 'budget', group: 'money', title: 'Budget', path: '/budget',
        where: 'Money › Budget.',
        who: 'Everyone reads it. The Treasurer prepares it, one Director approves it (never the person who prepared it).',
        summary: 'What was planned for the financial year beside what it came to, by category and month (v1.99.0).',
        purpose: [
            'One amount per income and expense category and month, in UGX with EUR beside it.',
            'The actual figures come from the general ledger. The page ends on the profit of the Income Statement; exchange differences and income tax are not budgeted and have lines of their own.',
            'The first approved budget is kept. A later change is a new version, approved the same way.',
        ],
        tabs: [{ name: 'To date', what: 'Each category against its plan up to the end of this month.' }, { name: 'Month by month', what: 'Every month, planned and actual.' }],
        tasks: [
            { title: 'Prepare or change the budget', who: 'Treasurer', steps: ['Click Prepare the budget (or Change the budget).', 'Start from the actual figures of the last 12 months, or add lines. Type the amount for the year, or open Months and type each one.', 'For a change, say why.', 'Save as draft, or Save and send to a Director.'] },
            { title: 'Decide', who: 'A Director', steps: ['Open the budget from To do.', 'Compare the proposed amounts with those in force.', 'Click Approve, or Send back and say what should change.'] },
        ],
        rules: ['Members\' contributions, savings and transfers are not income, so they do not belong in the budget.', 'Money spent in a sub-category without its own line counts on the category above it.'],
        tour: [{ target: 'title', text: 'Planned and actual, side by side.' }],
    },
    {
        id: 'transfers', navId: 'transfers', group: 'money', title: 'Transfers', path: '/transfers',
        where: 'Menu › Money › Transfers. Quick: + New › Transfer between accounts.',
        who: 'Financial roles see it; the Treasurer starts transfers; approvals as below.',
        summary: 'Moving money between the Primary Account and the operational accounts, with the exchange rate.',
        purpose: [
            'Every transfer records the amount sent, the exchange rate, the amount received and any bank charges on either side, so the two accounts always agree.',
            'Since 1.83 the form compares the bank\'s rate with the rate on file for the value date (the approved Bank of Uganda rate, or one entered by hand) and says how much more or less the receiving account gets. That difference is booked as a realised exchange gain or loss when the transfer is approved.',
        ],
        tasks: [
            {
                title: 'Move money from the Primary Account to an operational account', who: 'Treasurer',
                steps: [
                    'Click New Transfer.',
                    'From: the Primary Account. To: the operational account.',
                    'Enter the Amount Sent and the Exchange Rate the bank used; the amount received is worked out.',
                    'Below the rate, check the comparison with the rate on file. If the gap is bigger than the warning limit (3 % unless changed in Settings › Currencies), check the bank\'s figure — and that it is "UGX per 1 EUR", not the other way round — then tick "I have checked the bank\'s rate".',
                    'Enter the Sending Bank Charge and Receiving Bank Charge if any, the category and the value date, and a description.',
                    'Save. It waits for approval and only moves the money once approved.',
                ],
            },
            { title: 'Approve or reject a transfer', steps: ['Open the transfer from the list.', 'Click Approve, or Reject with a reason.'] },
        ],
        rules: [
            'Only Primary ↔ operational transfers are allowed.',
            'Primary → operational: one Treasurer approval.',
            'Operational → Primary: three different Directors must approve.',
            'The sending account may not go below its floor limit.',
            'The books always use the bank\'s rate. The difference from the rate on file is a realised exchange gain (account 4610) or loss (5610); the month-end revaluation of balances stays in 4600 / 5600.',
        ],
        tour: [
            { button: 'New Transfer', text: 'Start a transfer: from, to, amount, exchange rate and bank charges. The form shows the rate on file for that day next to the bank\'s rate.' },
            { target: 'title', text: 'Each transfer shows its status. Open one to Approve or Reject it.' },
        ],
    },
    {
        id: 'requisitions', navId: 'requisitions', group: 'money', title: 'Requisitions', path: '/requisitions',
        where: 'Menu › Money › Requisitions. Quick: + New › New requisition.',
        who: 'Any member can ask. Money requests: approved by the Treasurer, Assistant Treasurer, a Director or the Admin; the money is released by the Treasurer, Assistant Treasurer or Admin (a different person); the requester confirms receipt.',
        summary: 'Asking the company for money, or asking it to acknowledge money you paid.',
        purpose: ['Four kinds of request: Money Request (the company pays for something), Acknowledge My Contribution (you paid capital and want it recorded), Request Savings Deposit, and Acknowledge Side Fund Payment.'],
        tabs: [
            { name: 'My Requests', what: 'Your own requisitions and their status.' },
            { name: 'All Requests', what: 'Everyone\'s (Treasury) — where they are approved, released and followed until received.' },
        ],
        tasks: [
            {
                title: 'Ask for money',
                steps: [
                    'Click New Requisition and choose Money Request.',
                    'Enter the title, amount, currency, category and priority (Low, Normal, High, Urgent), and explain what it is for in Additional Details.',
                    'If the money is for one of the company\'s investments, tick "This money is for one of the company\'s investments", choose the investment and say what the money is for.',
                    'Attach the supporting documents (quotation, invoice). At least one supporting document is needed before it can be paid.',
                    'Submit. You are notified when it is approved, when the money is released, or if it is rejected.',
                    'When the money reaches you, open My Requests and click Acknowledge receipt: the date you received it, a note, tick "I confirm…" (your saved signature is used). If something is wrong (less money, nothing arrived), choose "Report a problem" instead.',
                    'When you acknowledge, a Requisition Form is filed in Documents showing every step — who asked, approved, released and received, when, and their signatures.',
                ],
            },
            { title: 'Have a payment you made acknowledged', steps: ['Click New Requisition and choose Acknowledge My Contribution (or Request Savings Deposit / Acknowledge Side Fund Payment).', 'Enter the amount, the date and the account you paid into ("Received Into Account"), and attach the bank slip.', 'Submit; the Treasurer checks it and records it.'] },
            { title: 'Approve a money request', who: 'Treasurer / Assistant Treasurer / Director / Admin', steps: ['Open All Requests and click the requisition.', 'Check "Before it can be paid" — every point must be ticked (for example a document connected).', 'Click Approve (you may approve less than asked) — no money moves yet; or Reject with a reason. An approved request can still be rejected until the money is released.'] },
            { title: 'Release the money', who: 'Treasurer / Assistant Treasurer / Admin — not the person who asked or approved', steps: ['Open All Requests (filter APPROVED) and click Release money on the requisition.', 'Choose the account it is paid from, the date it was paid, how (bank transfer, mobile money, cash, cheque) and the payment reference (needed for bank, mobile money and cheque), and add proof of payment if you have it.', 'Save: the payment is entered in the books and the requester is asked to confirm receipt.'] },
            { title: 'Undo a paid requisition', who: 'Treasurer', steps: ['Open the paid requisition and click "Reverse this payment", giving the reason.'] },
        ],
        rules: ['You cannot approve or release your own requisition.', 'The person who releases the money must be different from the person who approved it.', 'Only the person who asked confirms receipt.', 'Supporting documents are required before approval; Treasury can add receipts and proof of payment later.', 'Requisitions paid before v1.87.0 (approved and paid in one step) show as Released so they can still be acknowledged.'],
        tour: [
            { tab: 'My Requests', text: 'Your requisitions and where each one has got to.' },
            { tab: 'All Requests', text: 'Everyone\'s requisitions — approve, release the money and follow each one until it is received.' },
            { button: 'New Requisition', text: 'Ask for money, or ask for a contribution, savings deposit or side fund payment to be acknowledged.' },
        ],
    },
    {
        id: 'money-approvals', navId: 'money-approvals', group: 'money', title: 'Awaiting approval', path: '/money-approvals',
        where: 'Menu › Money › Awaiting approval.',
        who: 'Anyone who records money (to follow their entries); the Treasurer or an Admin approves.',
        summary: 'Money entries held until the Treasurer or an Admin approves them.',
        purpose: ['When someone other than the Treasurer or an Admin records money (an expense, a repayment, a side fund expense …), the entry is held here and does not touch any balance until approved.'],
        tabs: [{ name: 'Waiting / Approved / Refused / Withdrawn / All', what: 'Filter chips at the top of the list.' }],
        tasks: [
            { title: 'Approve a held entry', who: 'Treasurer / Admin', steps: ['Open the Waiting list and read the entry.', 'Click Approve and post — it is now in the books — or Refuse entry with a reason.'] },
            { title: 'Take back your own entry', steps: ['Find it under Waiting and click Withdraw entry.'] },
        ],
        rules: ['The person who recorded the entry cannot approve it.'],
        tour: [
            { target: 'title', text: 'Money entries waiting for the Treasurer or an Admin. Nothing here has touched a balance yet.' },
            { button: 'Waiting', text: 'Filter by status: Waiting, Approved, Refused, Withdrawn or All.' },
        ],
    },
    {
        id: 'acknowledgements', navId: 'acknowledgements', group: 'money', title: 'Acknowledgements', path: '/payment-acknowledgements',
        where: 'Menu › Money › Acknowledgements.',
        who: 'Everyone confirms payments made to them; the Treasury records and gives final approval.',
        summary: 'Confirming that money really reached the person it was paid to.',
        tabs: [
            { name: 'My Acknowledgements', what: 'Payments the company made to you — Acknowledge (I received it) or Dispute.' },
            { name: 'All (Treasury)', what: 'Every acknowledgement; Final Approve, or Reopen a disputed one for the recipient.' },
            { name: 'Payment Confirmations', what: 'New Payment entries (for example mobile money) for the recipient to Confirm or Dispute; Cancel entry.' },
        ],
        tasks: [
            { title: 'Confirm a payment you received', steps: ['Open My Acknowledgements.', 'Check the amount and date, then click Acknowledge — or Dispute and say what is wrong.'] },
            { title: 'Record a payment for confirmation', who: 'Treasury', steps: ['Open Payment Confirmations and click New Payment.', 'Choose the person, account, category, provider (MTN, Airtel, Other) and amount, and save. The person is asked to confirm.'] },
        ],
        tour: [
            { tab: 'My Acknowledgements', text: 'Confirm (Acknowledge) or Dispute payments made to you.' },
            { tab: 'All (Treasury)', text: 'Treasury: give final approval or reopen a disputed one.' },
            { tab: 'Payment Confirmations', text: 'Payments recorded for the recipient to confirm.' },
        ],
    },

    // ========================================================
    // MEMBERS' FUNDS
    // ========================================================
    {
        id: 'savings', navId: 'savings', group: 'members', title: 'Savings', path: '/savings',
        where: "Menu › Members' funds › Savings.",
        who: 'Members see their own; the Treasurer and Assistant Treasurer manage and approve.',
        summary: 'Members\' personal savings, in one or more currencies, kept in the Savings Account.',
        tabs: [
            { name: 'My Savings', what: 'Your balance in each currency, deposits, handouts and conversions — and anything awaiting your confirmation.' },
            { name: 'Ledger', what: 'Every movement of your savings since the first day, with a running balance, per currency, also the savings portions of early contributions. The Treasurer, Assistant Treasurer, Directors and Admin can also see every member or one member. Print or PDF, and Excel (CSV).' },
            { name: 'Pending Approvals', what: 'Deposits and pool inflows waiting for a second Treasurer.' },
            { name: 'All Members', what: 'Every member\'s savings and all deposits, handouts and conversions.' },
        ],
        tasks: [
            { title: 'Record a savings deposit', who: 'Treasurer / Assistant Treasurer', steps: ['Click New Deposit.', 'Choose the member, currency, amount, date and category, and save.', 'A different Treasurer or Assistant Treasurer approves it under Pending Approvals.'] },
            { title: 'Pay out interest (a handout)', who: 'Treasury', steps: ['Click New Handout and enter the interest amount for each member.', '15% withholding tax is taken from the interest automatically.', 'Each member confirms it under My Savings ("Confirm I received this") or disputes it.'] },
            { title: 'Turn savings into capital', steps: ['Click Convert to Capital, choose the member and amount.', 'The member confirms ("Confirm — move this into my capital contributions").'] },
            { title: 'Change savings into another currency', steps: ['Click Convert Currency, enter the amount and rate.', 'The member confirms the conversion.'] },
            { title: 'Settle what does not add up', who: 'Treasurer / Admin', steps: ['Open Ledger › Every member. What does not add up is listed under the movements, name by name.', 'A deposit without a member: choose whose it is and click Put under this member. No balance is changed, and the system refuses a member whose savings do not miss that amount.', 'A deposit that was reversed at the bank account but is still on the balance: click Take it off the balance, then Yes, lower this balance.'] },
            { title: 'Withdraw matured fixed-term savings', steps: ['On the matured savings click Withdraw and follow the form.'] },
            { title: 'Money earned by the savings pool itself', steps: ['Click Pool Inflow (for example interest the fund earned), choose the currency and amount; it needs approval like a deposit.'] },
        ],
        rules: ['Savings are always posted to the Savings Account, never to the Primary Account.', 'The person who recorded a deposit cannot approve it.', 'Interest settings (Settings) choose simple or compound interest and the period.'],
        tour: [
            { tab: 'My Savings', text: 'Your savings in every currency and anything waiting for your confirmation.' },
            { tab: 'Pending Approvals', text: 'Deposits waiting for a second Treasurer.' },
            { tab: 'All Members', text: 'Every member\'s savings, deposits and handouts.' },
            { button: 'New Deposit', text: 'Record a member\'s savings deposit.' },
            { button: 'New Handout', text: 'Pay interest out to members (15% withholding tax is taken).' },
            { button: 'Convert to Capital', text: 'Move savings into a member\'s capital contributions — the member confirms.' },
        ],
    },
    {
        id: 'side-fund', navId: 'side-fund', group: 'members', title: 'Side fund', path: '/side-fund',
        where: "Menu › Members' funds › Side fund.",
        who: 'Members see their dues; the Treasury records payments and expenses.',
        summary: 'A shared pool for day-to-day activities, funded by members\' monthly dues and kept inside another account.',
        tabs: [
            { name: 'My Dues', what: 'Your monthly dues, what you have paid and any banked credit.' },
            { name: 'Ledger', what: 'Every payment and reversal with a running balance, yours, or the whole fund and one member for the Treasurer, Assistant Treasurer, Directors and Admin. Print or PDF, and Excel (CSV).' },
            { name: 'All Members', what: 'Everyone\'s dues and arrears.' },
            { name: 'Spending History', what: 'What the fund has been spent on.' },
            { name: 'Member Credit', what: 'Members who paid ahead (credit used automatically on later months).' },
            { name: 'Member Overrides', what: 'A different monthly due for particular members.' },
            { name: 'Membership', what: 'Who is in the fund; Add to Side Fund or Remove (the payout goes to the member\'s savings).' },
        ],
        tasks: [
            { title: 'Record a member\'s payment', steps: ['Click Record Payment on the member (or Bulk Pay Dues for several members and months).', 'Enter the amount; it pays the oldest dues first and any extra is banked as credit for future months.'] },
            { title: 'Record spending from the fund', steps: ['Click Record Expense, choose the category and amount and describe it.'] },
            { title: 'Change the monthly due or switch the fund on', who: 'Treasury', steps: ['Click Settings: "Side fund active", the monthly due and the account it is held in.'] },
        ],
        rules: ['The side fund balance is always shown separately from the account that holds it.', 'When a payment is reversed, what the member still has is spread over the months again, oldest first. Only what is left is credit.', 'Note: side fund payments are posted straight away, without a second-person approval step.'],
        tour: [
            { tab: 'My Dues', text: 'Your monthly dues and any credit you have.' },
            { tab: 'All Members', text: 'Everyone\'s dues and arrears.' },
            { tab: 'Spending History', text: 'What the fund was spent on.' },
            { button: 'Bulk Pay Dues', text: 'Record dues for several members and months at once.' },
            { button: 'Record Expense', text: 'Record spending from the fund.' },
        ],
    },
    {
        id: 'deposits', navId: 'deposits', group: 'members', title: 'Deposits', path: '/deposits',
        where: "Menu › Members' funds › Deposits.",
        who: 'Members see their own; the Treasury records.',
        summary: 'Each member\'s security deposit against the company target.',
        tabs: [
            { name: 'My Deposit', what: 'Your deposit balance, the company target and whether you are on target.' },
            { name: 'All Members', what: 'Every member\'s deposit and standing (On target, Below target, Excused).' },
        ],
        tasks: [
            { title: 'Record a deposit', steps: ['Click Record Deposit, choose the member, amount and account, and save.'] },
            { title: 'Excuse a member from the target', steps: ['On the member click Excuse and give the reason (Clear Excusal undoes it).'] },
            { title: 'Refund a member who leaves', steps: ['Click Exit Refund and choose the kind of exit.', 'Mutual agreement: 5% is deducted. Forced exit: a deduction of at least 50% (up to 100%) is entered.', 'The net amount is paid into the member\'s savings.'] },
        ],
        tour: [
            { target: 'title', text: 'Security deposits against the company target. The tabs appear once deposits are switched on (Settings on this page).' },
            { tab: 'My Deposit', text: 'Your deposit against the company target.' },
            { tab: 'All Members', text: 'Every member\'s deposit and standing.' },
            { button: 'Record Deposit', text: 'Record a member\'s deposit.' },
        ],
    },
    {
        id: 'fines', navId: 'fines', group: 'members', title: 'Fines', path: '/fines',
        where: "Menu › Members' funds › Fines.",
        who: 'Members see their own; the Treasury assigns and clears.',
        summary: 'Fines for late contributions, meeting violations and other breaches, and how they are paid.',
        tabs: [
            { name: 'My Fines', what: 'Your fines and what is outstanding.' },
            { name: 'All Fines', what: 'Everyone\'s fines.' },
        ],
        tasks: [
            { title: 'Assign a fine', steps: ['Click Assign Fine.', 'Choose the member and type: Contribution Failure (worked out as a percentage of what was missed), Meeting Violation or General; enter the details and save. The member is notified.'] },
            { title: 'Clear a paid fine', steps: ['Click Clear Fine, choose the account the money arrived in and the category.'] },
            { title: 'Pardon a fine', who: 'Treasurer, Assistant Treasurer, Admin or Director', steps: ['All Fines › on an outstanding fine click Pardon… (not on your own fine).', 'Write the reason and click Pardon the fine. It no longer has to be paid; it stays listed as Pardoned with who, when and why, and the member is told. A late-payment fine on a pledge is pardoned the same way.'] },
            { title: 'Pay fines from your savings', steps: ['Click Settle With My Savings, tick the fines and confirm.', 'The Treasury approves the settlement (Approve Settlement / Deny Settlement).'] },
        ],
        rules: [
            'A fine in a different currency from the savings cannot be settled from those savings.',
            'A fine marked Pardoned was forgiven — on its own or when a pledge was pardoned (the reason, who and when are shown under it). It no longer has to be paid; a fine already paid is not refunded.',
        ],
        tour: [
            { tab: 'My Fines', text: 'Your fines and what you still owe.' },
            { tab: 'All Fines', text: 'Everyone\'s fines (Treasury).' },
            { button: 'Assign Fine', text: 'Fine a member.' },
            { button: 'Settle With My Savings', text: 'Pay your fines from your savings.' },
        ],
    },
    {
        id: 'share-capital', navId: 'share-capital', group: 'members', title: 'Share capital', path: '/share-capital',
        where: "Menu › Members' funds › Share capital.",
        who: 'Financial roles; changes need two approvers and a FINAL resolution.',
        summary: 'Nominal value, issue price, whole shares allotted to members, returns of allotment and shares registered with URSB.',
        tabs: [
            { name: 'Overview', what: 'Nominal value per share, issue price, shares in issue, members, and the opening conversion of contributions into whole shares.' },
            { name: 'My Shares', what: 'Your whole shares, your share credit (money not yet enough for a whole share) and your allotments.' },
            { name: 'Changes', what: 'Proposed changes to the share price or registered capital — two approvers plus a FINAL resolution from Documents.' },
            { name: 'Allotments & Returns', what: 'Shares allotted inside the company; the return of allotment must be filed with URSB within 60 days ("Mark … filed"). "Rate correction" marks shares added by the v1.84.0 correction.' },
            { name: 'Registered (URSB)', what: 'Each shareholder\'s shares as registered with URSB, and any excess not yet registered. Share certificates, and the shareholding shown in meetings and minutes, use the registered shares only.' },
            { name: 'Credit & Refunds', what: 'Members with share credit and refund requests.' },
        ],
        tasks: [
            { title: 'Propose a change', steps: ['Open Changes and click Propose a change.', 'Enter the new value (Use suggested gives the suggested issue price) and choose the FINAL resolution from Documents.', 'Two different approvers click Approve & apply.'] },
            { title: 'File returns of allotment', steps: ['Open Allotments & Returns.', 'Select the allotments filed (Select this month\'s unfiled), then mark them filed.'] },
            { title: 'Record shares registered with URSB', steps: ['Open Registered (URSB) and enter each member\'s registered shares from the URSB register once; filed returns add to them afterwards.'] },
            { title: 'Issue share certificates for registered shares', who: 'Admin / Secretary / Treasurer', steps: ['Open Registered (URSB) and click Issue certificates for registered shares (once, to start).', 'From then on, marking a return of allotment filed or entering a URSB figure issues a registration certificate by itself, showing the shares registered before, the increase and the effective date.', 'The certificates are emailed once the signatories have signed (Reports › Certificate Signing Rounds).'] },
        ],
        tour: [
            { tab: 'Overview', text: 'The share capital at a glance.' },
            { tab: 'My Shares', text: 'Your whole shares and share credit.' },
            { tab: 'Changes', text: 'Proposed changes, approved by two people with a FINAL resolution.' },
            { tab: 'Allotments & Returns', text: 'Allotments and their returns to URSB (within 60 days).' },
            { tab: 'Registered (URSB)', text: 'Shares registered with URSB for each member.' },
            { tab: 'Credit & Refunds', text: 'Share credit and refund requests.' },
        ],
    },
    {
        id: 'dividends', navId: 'dividends', group: 'members', title: 'Dividends', path: '/dividends',
        where: "Menu › Members' funds › Dividends.",
        who: 'People with full finance view; the Treasurer declares, a different Treasurer approves and pays.',
        summary: 'Sharing profit with shareholders, and payments to authorities.',
        tabs: [
            { name: 'Dividends', what: 'Declared dividends and each shareholder\'s share.' },
            { name: 'Authority Payments', what: 'Payments to authorities (for example URA) — Record Payment.' },
        ],
        tasks: [
            { title: 'Declare and pay a dividend', who: 'Treasurer', steps: ['Click Declare Dividend: total amount, period, account, category.', 'The system splits it by shareholding and takes 15% withholding tax from each share.', 'A different Treasurer clicks Approve and Pay. The net amount goes into each shareholder\'s savings and their certificate appears in My Documents.'] },
            { title: 'Record a payment to an authority', steps: ['Open Authority Payments and click Record Payment: payment type, authority reference, amount and account.'] },
        ],
        rules: ['Only the Treasurer can declare (an Admin sees the button but the system refuses).'],
        tour: [
            { tab: 'Dividends', text: 'Declared dividends and each shareholder\'s share.' },
            { tab: 'Authority Payments', text: 'Payments made to authorities.' },
            { button: 'Declare Dividend', text: 'Share out profit — 15% withholding tax is taken and the rest goes to savings.' },
        ],
    },
    {
        id: 'capital-goals', navId: 'capital-goals', group: 'members', title: 'Capital goals', path: '/capital-goals',
        where: "Menu › Members' funds › Capital goals.",
        who: 'Members pledge and say when they paid; the Treasury creates goals and records pledge payments.',
        summary: 'Raising a set amount of capital, month by month, with members\' pledges.',
        tabs: [
            { name: 'Goals', what: 'v1.96.0 — one card per goal: a progress ring, this month\'s call, what you owe, and one tap to Pledge or Pay. Switch between Active, I owe and All. The Treasury finds all the earlier figures under "All the figures".' },
            { name: 'All goals', what: 'Every goal, past and present.' },
            { name: 'My pledges', what: 'Your pledges: what you pledged, what was accepted (what you owe), what is reserved for round 2, what you paid. "I have paid" tells the Treasurer.' },
            { name: 'Approvals', what: 'Members who say they paid (to confirm), and accepted pledges still to be paid, oldest first.' },
            { name: 'How it works', what: 'The rules explained, and where to change the fine rates or switch tracking off.' },
        ],
        tasks: [
            { title: 'Pledge like a message', steps: ['Tap Pledge (on Home, a goal card or To do).', 'The call is explained: the target, your equal share, the deadline.', 'Tap an amount (your equal share first) or type one.', 'Read "Here is what that means" (due now, held for round 2) and tap Send pledge.', 'After you pay, tap I have paid in the same conversation — the Treasurer confirms it.'] },
            { title: 'Answer round 2 (your reserve)', steps: [
                'When a month falls short, To do shows "Round 2: can you still give …?" — it is the share of what is short asked of your reserve.',
                'Tap Answer, then Yes, I confirm — or Change the amount (any amount, up to what the month still needs) — or I can\'t contribute this.',
                'You have 7 days. Nothing is owed until you confirm; with no answer the reserve is dropped. Every answer is kept on the month\'s page.',
                'A confirmed amount is owed by the round-2 deadline. A late fine applies only if the goal\'s round-2 fines are on (shown on the goal\'s page).',
                'If the month is still short after everyone answered, those who confirmed are asked once whether they can add more — that is optional.',
            ] },
            { title: 'Switch late fines off', who: 'Treasurer, Assistant Treasurer or Admin', steps: ['For every goal: Settings › Capital Goals, the switch "Late fines are ON for capital goals", with the reason. The members are told.', 'For one goal: open it, on the card "Late fines" click Change, untick "Late fines apply to this goal" and give the reason. A Director approves. For a new goal, untick it when you propose the goal.', 'It counts for payments recorded from then on. They are still marked late. Fines already given stay; pardon them under Fines.'] },
            { title: 'Round-2 fines on a goal', who: 'Treasurer, Assistant Treasurer or Admin', steps: ['Open the goal. The card "Round 2: late fines" shows whether they are on (off by default).', 'Click Turn on / Turn off, give the reason and save. It applies to round-2 payments recorded from then on.'] },
            { title: 'Propose a goal', who: 'Treasury', steps: ['Click New Goal: Primary (the year\'s general goal) or Secondary, target, currency, dates.', 'Check every field and confirm. The goal is now waiting for a Director; nobody can pledge yet.', 'A Director (not the person who entered it) opens it from To do and clicks Approve, or Refuse with the reason. A refused goal can be corrected and proposed again.'] },
            { title: 'Correct or cancel a goal', who: 'Treasury, then a Director', steps: ['Open the goal and click Correct or change. "What will this change?" lists the fields and months.', 'Give the reason. The goal runs on unchanged until a Director approves.', 'While nothing is collected, every field can change. Once money is collected, only the title, description, target, end date, pledge day and late fines change, and only for open and future months.', 'Cancel Goal: give the reason and tick "entered by mistake" if it was a wrong entry. The record is kept, unpaid pledges are no longer owed, and a new primary goal can be made.'] },
            { title: 'Pledge', steps: ['Open the goal (or Overview › Open for my pledge) and click Pledge.', 'Enter what you will pay. The form shows what is accepted at once (up to the equal share — what you owe by the deadline) and what is reserved for round 2.', 'Submit. You are told what was accepted and what is reserved. You can change it while round 1 is open and nothing is paid.'] },
            { title: 'Say you paid', steps: ['Pay into the company account as usual.', 'My pledges › on the pledge click I have paid: amount, date, how, the transaction or receipt number.', 'It shows "waiting for the Treasurer" until it is confirmed (you can Withdraw it). If it is declined, the reason is shown on the pledge.'] },
            { title: 'Record a pledge payment', who: 'Treasury', steps: [
                'Approvals › "Members say they paid": open the month, check the account, click Confirm "I have paid"…, choose the account (correct the amount or date if needed) and Confirm and record — or Not received — decline… with a reason.',
                'Or, without a claim: on the month\'s page click Record payment on the pledge.',
                'Or, when recording the money in Transactions › Record Contribution: choose the member, then "This pays a pledge" and the pledge.',
                'A round-1 payment dated after the deadline gets the late fine automatically; it can be pardoned under Fines.',
            ] },
            { title: 'Reject a pledge', who: 'Treasury', steps: ['On the month\'s page click Reject on the pledge (only before anything is paid). The pledge is dropped: nothing is owed and no fine applies.'] },
            { title: 'Put earlier money on pledges', who: 'Treasurer, Assistant Treasurer or Admin', steps: [
                'Open the goal › Contributions. A contribution with money "without a pledge" has Put on pledges….',
                'Enter how much goes to each month (the member\'s pledge that month, or a new one if there is none) and the reason.',
                'Click Put on pledges. Nothing new is recorded in the books, no late fine is created and the member is told.',
            ] },
            { title: 'Pardon a pledge', who: 'Treasurer or a Director', steps: [
                'Open the goal › Months › the month (or a monthly call) › Member by member.',
                'On the member\'s unpaid pledge click Pardon…, write the reason, and tick "Also waive the penalties" if the late fines on it should be forgiven too.',
                'Click Pardon. What was still unpaid is no longer owed, the pledge shows Pardoned and the member is told. No money moves; the month stays short by that amount.',
            ] },
            { title: 'Choose the goal of a contribution', who: 'Treasurer / Assistant Treasurer', steps: [
                'When recording a contribution (Transactions › Record Contribution), choose the Capital goal — or leave it on "the primary goal for the date".',
                'Later: open the goal › Contributions. Move… sends one to another goal covering its date, or to no goal (with a reason). "Contributions in no goal" lists ones that belong nowhere — Add to this goal.',
            ] },
        ],
        rules: [
            'Late payment fines: 5% within the grace period, 10% after it (the rates are in Settings). They can be switched off for every goal or for one goal.',
            'Each contribution belongs to one goal only, and counts only towards that goal.',
            'A contribution pays your pledge for the month only if the pledge was made on or before the day of the contribution; anything else shows as "without a pledge" (it still counts towards the goal).',
            'A contribution that paid a pledge stays with that pledge\'s goal.',
            'Nobody can pardon their own pledge.',
            'One Director approves a new goal, a change to it and its cancellation, never the person who asked.',
            'One primary goal per year; cancelled and refused goals do not count.',
            'A pledge is accepted at once up to the equal share (the month\'s target ÷ the shareholders); that is what is owed by the deadline. Anything above is reserved for round 2.',
            'Round 2: if the month is short after the deadline, the shortfall (with what is carried from earlier months) is asked of the members with a reserve, in proportion to their reserves, never more than each reserve. Nobody pledges again. Round-2 amounts are never fined. If the month is met, the reserves are released.',
            'A rejected pledge is dropped — nothing owed, no fine.',
            'Earlier money put on pledges is never fined.',
        ],
        tour: [
            { tab: 'Overview', text: 'Active goals and what is open for your pledge.' },
            { tab: 'My pledges', text: 'Your pledges and what you still owe.' },
            { tab: 'Approvals', text: 'Members who say they paid, and accepted pledges still to be paid.' },
            { tab: 'How it works', text: 'The rules, in plain words.' },
            { button: 'New Goal', text: 'Propose a capital goal; a Director approves it.' },
        ],
        details: [
            {
                id: 'capital-goal-detail', title: 'One capital goal', match: [/^\/capital-goals\/\d+/],
                tour: [
                    { target: 'title', text: 'One goal: target, collected so far, what is still to raise and who has pledged.' },
                    { button: 'Activate Capital Calls', text: 'Start the monthly capital calls for this goal.' },
                    { button: 'Pledge', text: 'Pledge what you will contribute.' },
                    { tab: 'Contributions', text: 'The goal\'s own contributions: what paid a pledge and what came in without one. The Treasury can move a contribution to another goal.' },
                    { tab: 'Pledgers', text: 'Every member by name: pledged, paid, without a pledge, still owed (pardoned amounts shown).' },
                ],
            },
        ],
    },

    // ========================================================
    // INVESTMENTS
    // ========================================================
    {
        id: 'portfolio', navId: 'portfolio', group: 'investments', title: 'Investments portfolio', path: '/investments',
        where: 'Menu › Investments › Portfolio.',
        who: 'People with investment view; investment managers create; an approver approves.',
        summary: 'All investments — standard projects, bonds, treasury bills and money market funds — in one portfolio. Projects have their own page (Investments › Projects).',
        purpose: [
            'Shows what the company holds in its investments now (the books\' balance: projects, bonds and bills, plus money market funds with their interest and withdrawals), the returns received, the income earned on the money put in, and the active investments. The chart shows the amount held and the returns month by month. Each investment has its own page.',
            'Buying or expanding an investment is capital; its day-to-day running costs and income are "operational" and tracked in its operating budget.',
        ],
        tasks: [
            {
                title: 'Create an investment', steps: [
                    'Click New Investment and choose the type: Standard, Bond, T-Bill or MMF (cannot be changed later).',
                    'Fill in the name, provider, funding account, category, initial amount, dates and responsible person. For a bond: face value, coupon frequency (Monthly … Annually, or single payment at maturity), first coupon date and optional settlement value. For a treasury bill: when the tax is taken.',
                    'Optionally "Fund Now". Save; an approver clicks Approve before money moves.',
                ],
            },
        ],
        tour: [
            { target: 'title', text: 'The whole portfolio: what is held now, the returns received and the income on the money put in. Click an investment to open it.' },
            { button: 'New Investment', text: 'Add a standard investment, bond, treasury bill or money market fund.' },
        ],
        match: [/^\/mmf\//],
        details: [
            {
                id: 'investment-detail', title: 'One investment', match: [/^\/investments\/\d+/],
                purpose: ['The investment\'s budget, spending, returns, return on investment and all its transactions.'],
                tasks: [
                    { title: 'Add capital to it', steps: ['Click Buy / Expand (capital), enter the amount and account.'] },
                    { title: 'Record income from it', steps: ['Click Record Return: type (dividend, profit share, capital gain, interest, rental, other), amount, any tax kept back (final or creditable) and the certificate number.'] },
                    { title: 'Record a running cost or income', steps: ['Click Record Operational Transaction and answer "What was it for?".'] },
                    { title: 'Bond coupons', steps: ['In Bond Coupon Schedule, Mark Paid or Record Actual Payment for each coupon.'] },
                    { title: 'Treasury bill maturity', steps: ['Click Record maturity on the treasury bill card.'] },
                    { title: 'Close the investment', steps: ['Click Terminate Investment, confirm the records are up to date, read the Termination Report and send it; an approver clicks Approve & Close Investment.'] },
                    { title: 'Projects and documents', steps: ['Projects card: New project creates a project inside this investment; click a project to open it.', 'Investment documents: Upload the proposal, bond certificate or agreement straight onto the page (choose its group), or Add existing.', 'Documents are grouped: Buying & expanding, Running costs, Maintenance & repairs, Taxes, Returns & income, Agreements / titles / certificates, Proposals & reports, Other. Receipts of payments follow the payment. Use "Move to" to put a document in another group.'] },
                ],
                tour: [
                    { target: 'title', text: 'One investment: budget, spending, returns and its transactions.' },
                    { button: 'Buy / Expand (capital)', text: 'Put more capital into it.' },
                    { button: 'Record Return', text: 'Income from the investment, with any tax kept back.' },
                    { button: 'Record Operational Transaction', text: 'A running cost or income — tracked in its operating budget.' },
                    { button: 'Terminate Investment', text: 'Close it (three steps, then approval).' },
                ],
            },
            {
                id: 'mmf-detail', title: 'One money market fund', match: [/^\/mmf\/\d+/],
                tasks: [{ title: 'Money market fund entries', steps: ['Top Up adds money; Withdraw takes it out; Record Interest and Record Management Fee keep the balance matching the fund\'s statement.'] }],
                tour: [
                    { target: 'title', text: 'A money market fund: balance, money in and out, interest and fees.' },
                    { button: 'Top Up', text: 'Add money to the fund.' },
                    { button: 'Record Interest', text: 'Monthly interest from the fund statement.' },
                ],
            },
        ],
    },
    // v1.85.0
    {
        id: 'projects', navId: 'projects', group: 'investments', title: 'Projects', path: '/projects',
        where: 'Menu › Investments › Projects (also the Projects card on an investment\'s page).',
        who: 'People with investment view; investment managers create, edit and change status; the Treasury records the money.',
        summary: 'Projects on their own or inside an investment: budget, spending, milestones and documents.',
        purpose: [
            'A project can stand on its own, sit inside an investment, or be added to an investment later.',
            'On its own: each payment is an expense (Record spending, or Record Expense with the project chosen). Inside an investment: money is funding of the investment with the project chosen, and counts in the investment\'s cost.',
            'When a project on its own is added to an investment, what was already spent stays recorded as expenses — entries in the books are never rewritten.',
        ],
        tasks: [
            { title: 'Create a project', steps: ['Click New project.', 'Name, budget and currency (or choose the investment — then its currency is used), dates, category and the responsible person.', 'Or, on an investment\'s page, click New project in the Projects card.'] },
            { title: 'Record money for it', who: 'Treasury', steps: ['On its own: open the project and click Record spending (or Money › Transactions › Record Expense and choose the project). The account must be in the project\'s currency.', 'Inside an investment: on the investment\'s page use the funding button and choose the project.'] },
            { title: 'Add it to an investment later', steps: ['Open the project and click Add to an investment; only investments in the same currency are listed.', 'Take out of the investment is possible only while no investment money has been recorded for it.'] },
            { title: 'Status and milestones', steps: ['Status: pending → active → on hold / completed / cancelled. On hold and cancelled need a note; re-opening needs a reason. No money can be recorded for a completed or cancelled project.', 'Milestones: Add, then change each one\'s status (completed records the date).'] },
            { title: 'Documents', steps: ['In Project documents click Upload for a new file (proposal, report, contract, certificate …) or Add existing for a document already in Documents that belongs to nothing yet.', 'The same card is on each investment\'s page (e.g. bond certificates). Take off removes it from the page only — it stays in Documents.'] },
        ],
        rules: [
            'Spending = investment funding for it + expenses recorded while it was on its own, without reversed entries. A reversal takes the amount off automatically.',
            'A project and its investment always use the same currency.',
        ],
        tour: [
            { target: 'title', text: 'Every project, on its own or inside an investment. Click one to open it.' },
            { button: 'New project', text: 'Create a project — on its own or inside an investment.' },
        ],
        details: [{
            id: 'project-detail', title: 'One project', match: [/^\/projects\/\d+/],
            purpose: ['Budget, spending, where its money comes from, milestones and documents.'],
            tour: [
                { target: 'title', text: 'One project: budget, spending, milestones and documents.' },
                { button: 'Status', text: 'Start, hold, complete, cancel or re-open the project.' },
                { button: 'Upload', text: 'Upload the proposal and other documents straight onto the project.' },
            ],
        }],
    },
    {
        id: 'loans', navId: 'loans', group: 'investments', title: 'Loans', path: '/loans',
        where: 'Menu › Investments › Loans.',
        who: 'People with loan view; repayments by those with the repayment permission; the Treasurer amends rates.',
        summary: 'Money the company borrowed and money it lent, with schedules, interest and repayments.',
        tabs: [
            { name: 'Loans Received', what: 'What the company owes.' },
            { name: 'Loans Given', what: 'What is owed to the company.' },
        ],
        tasks: [
            { title: 'Record a loan', steps: ['On the right tab create the loan: lender or borrower, amount, account, interest (simple or compound), disbursement date, instalments.', 'An approver approves it.'] },
            { title: 'Record a repayment', steps: ['Open the loan and record the repayment (loans received) or receipt (loans given). "Pay off remaining balance" fills in what is left.'] },
            { title: 'Change the penalty rate', who: 'Treasurer', steps: ['Open the loan and click Amend Rate.'] },
        ],
        rules: ['For a lender outside Uganda, 15% withholding tax is taken from the interest paid.'],
        tour: [
            { tab: 'Loans Received', text: 'What the company owes.' },
            { tab: 'Loans Given', text: 'What is owed to the company. Open a loan to see its schedule and record repayments.' },
        ],
        details: [{ id: 'loan-detail', title: 'One loan', match: [/^\/loans\/(received|given)\/\d+/], tour: [
            { target: 'title', text: 'One loan: outstanding principal and interest, schedule and repayments.' },
            { button: 'Amend Rate', text: 'Change the penalty rate (Treasurer).' },
        ] }],
    },
    {
        id: 'grants', navId: 'grants', group: 'investments', title: 'Grants', path: '/grants',
        where: 'Menu › Investments › Grants.',
        who: 'People with grant view; approvers approve.',
        summary: 'Grant money the company receives, its conditions and its tranches.',
        tasks: [
            { title: 'Record a grant', steps: ['Click New Grant: donor, amount, account, start and end dates; tick "This grant has conditions" and list them.', 'An approver clicks Approve.'] },
            { title: 'Record money received', steps: ['On the grant click + Tranche (Record Grant Tranche) and enter the amount received.'] },
        ],
        tour: [{ button: 'New Grant', text: 'Record a grant and its conditions; tranches are added as the money arrives.' }],
    },

    // ========================================================
    // COMPLIANCE
    // ========================================================
    {
        id: 'tax', navId: 'tax', group: 'compliance', title: 'Tax', path: '/tax',
        where: 'Menu › Compliance › Tax.',
        who: 'The Treasurer and Assistant Treasurer prepare; a Director approves; other members see "My withholding tax".',
        summary: 'Withholding tax both ways, payments to URA, corporate tax and the tax calendar.',
        tabs: [
            { name: 'Overview', what: 'What is owed to URA, deadlines coming up and totals for the year.' },
            { name: 'Deducted from us', what: 'Tax others withheld from the company\'s income (final or creditable), with certificates.' },
            { name: 'Withheld & returns', what: 'Tax the company withheld from payments it made, waiting to be paid to URA — Record payment with the PRN.' },
            { name: 'Corporate tax', what: 'The year\'s computation: Prepare (for approval) › Approve › Mark filed, plus provisional instalments, the DT-2002 filing worksheet laid out like URA\'s Excel return (Preview / PDF / Excel), Lines of the return and the URA confirmation.' },
            { name: 'Calendar', what: 'Every tax deadline.' },
            { name: 'Settings', what: 'Registration details, the holding status (for the return\'s Section D Part 1), the withholding agent status, and tax rates with their history.' },
        ],
        tasks: [
            { title: 'Holding status (URA return, Section D Part 1)', who: 'Admin, Director or Treasurer', steps: [
                'Settings › Holding status shows Neither when no related company is recorded — that is what the return says.',
                'Only if one company holds another: Record a related company — whether it holds this company or this company holds it, name, TIN, country, % held and from when.',
                'The status (Holding company / Subsidiary / Both) is worked out on the last day of each tax year and appears in the return\'s Section D Part 1. To end a holding, click Change, give the end date and the reason.',
            ] },
            { title: 'Pay withheld tax to URA', steps: ['Open Withheld & returns.', 'Select what is waiting to be paid and click Record payment: PRN, return reference, date and account.'] },
            { title: 'Corporate tax for a year', steps: ['Close every month of the year first (Reports › Financial Statements › Months).', 'Open Corporate tax; add back or deduct items, then Prepare for approval.', 'A Director clicks Approve (or Send back).', 'After filing, click Mark filed.'] },
            { title: 'Fill the URA return', who: 'Treasurer / Assistant Treasurer', steps: [
                'Open Corporate tax › the year › Filing worksheet (DT-2002).',
                'Choose Final return (after the year) or Provisional return (the estimate), click Preview, then PDF or Excel.',
                'The final return follows URA\'s Excel return (DT-2002) tab by tab — Sec B–C, D, E, F, G, H, SCH 1, SCH 2–3 — with the same lines in URA\'s words, so each figure is copied to the same line. Read the warnings and notes first.',
                'Section D takes each Director\'s, the Secretary\'s and the main shareholders\' TIN from their profile and shows the holding registered (URSB, the one URA asks for) and actual. A missing TIN shows as missing; Remind them now sends them a reminder (also sent automatically, at most once a week).',
                'Fill the return on the URA portal from it — nothing is sent to URA from the system. For the provisional return, record the date and acknowledgement number under Provisional return.',
            ] },
            { title: 'Confirm the lines of the return', who: 'Treasurer, Assistant Treasurer, Admin or Director', steps: [
                'Open Corporate tax › the year › Lines of the return › Show categories and their lines.',
                'Each income and expense category shows the line of URA\'s Section F it goes on, with a badge: Confirmed, From its parent, Suggested, Always this line, or Start-up costs.',
                'Change a line (for Other expenses also type what it is), then Save — or Discard. Confirm all … suggested lines as shown saves every suggestion as it is.',
                'A line saved on a parent category applies to its sub-categories. The worksheet warns while any line is still only suggested.',
            ] },
            { title: 'Start-up costs (first year)', steps: [
                'In the first year\'s Options, tick Treat the expenses before incorporation as start-up costs (ticked by default).',
                'They are added back and 25% is deducted each year for four years (URA Schedule 2 Part 4); the PDF prints a note with what was spent, this year\'s amount and what is left.',
                'Untick it to deduct them in full in the first year instead. A year already prepared must be sent back and prepared again.',
            ] },
            { title: 'Upload and approve the URA confirmation', steps: [
                'After the return is marked filed, the Treasurer or Assistant Treasurer uploads URA\'s acknowledgement under URA confirmation (PDF or picture).',
                'A Director who did not upload it clicks Approve and lock the year (or sends it back with a reason).',
                'Approving locks every month of that year for good: nothing dated in them can be changed any more, by anyone.',
            ] },
        ],
        rules: ['A year can be prepared only when all its months are closed.', 'The person who uploads the URA confirmation cannot approve it.', 'Only the Treasurer, Assistant Treasurer, Admin or a Director can change the lines of the return; every change is in the audit log.', 'Nothing is sent to URA from the system — the worksheet is for filling the return on the URA portal.'],
        tour: [
            { tab: 'Overview', text: 'What is owed to URA and the next deadlines.' },
            { tab: 'Deducted from us', text: 'Tax withheld from the company\'s income.' },
            { tab: 'Withheld & returns', text: 'Tax the company withheld, and its payment to URA.' },
            { tab: 'Corporate tax', text: 'The yearly computation: prepare, approve, file.' },
            { tab: 'Calendar', text: 'All tax deadlines.' },
        ],
    },
    {
        id: 'reports', navId: 'reports', group: 'compliance', title: 'Reports & ledger', path: '/reports',
        where: 'Menu › Compliance › Reports & ledger.',
        who: 'Everyone except the Administrative Officer; the company-wide reports need financial access.',
        summary: 'The monthly reports, financial statements, chart of accounts and the records check.',
        tasks: [
            { title: 'See a month\'s report', steps: ['Choose the month and year.', 'Click General Report (the company) or My Report (your own).', 'Print it from the viewer.'] },
            { title: 'Send the monthly reports now', who: 'Treasury / Admin', steps: ['Click Send Monthly Reports and confirm. (They also go out by themselves on the 1st: general 08:00, personal 09:00.)'] },
            { title: 'Issue share certificates', steps: ['Click Issue Certificates (also automatic on the 1st at 10:00). Certificates show the shares registered with URSB only. Signing rounds (monthly, annual and registration) are listed under Certificate Signing Rounds.'] },
            { title: 'Send an announcement', steps: ['Click Send Announcement: subject, message and an optional link.'] },
            { title: 'Financial statements', steps: ['Click Financial Statements: Trial Balance, General Ledger, Balance Sheet, Income Statement, Cash Flow Statement, Annual Pack & Books, FX & Revaluation (month-end closing) and Ledger Accounts.'] },
            { title: 'Prepare the annual financial statements', who: 'Treasurer / Assistant Treasurer / Admin; directors approve', steps: [
                'Open Financial Statements › Annual Pack & Books and choose the financial year (1 July – 30 June). The figures come straight from the books — this year beside last year.',
                'Settings: enter the auditors (leave empty if not audited), bankers and lawyers, check which accounts are non-current (due after 12 months), and how many directors must approve.',
                'Notes & wording: read the directors\' report, the accounting policies and the notes; click Edit to change any paragraph for this year, or add a comment under a figure. Words in {curly brackets} are filled in by the system. Save.',
                'Read any warning at the top (for example entries without an exchange rate) and fix it in the books first.',
                'Each director opens Approval and clicks Approve — their blue signature goes on the pack. When enough directors approved, the DRAFT mark disappears.',
                'Download the PDF (the full pack) or Excel (the same statements with formulas, plus the trial balance, general ledger and cash book).',
            ] },
            { title: 'Download the books for any dates', steps: ['Financial Statements › Annual Pack & Books › Download the books: choose From and To and click Books (Excel) — trial balance, general ledger and a cash book for each account in its own currency.'] },
            { title: 'Check the records agree', steps: ['Click Records check: every account, investment and fund compared with the ledger. "Check again" re-runs it; anything with a difference is listed.'] },
            { title: 'Close a month', who: 'Treasurer', steps: [
                'Financial Statements › Months shows the next month to close and its checklist: the month has ended, earlier months are closed, every entry has its UGX value, the month-end FX revaluation is done, nothing dated in it waits in Awaiting approval.',
                'Fix anything marked ✗ (often: FX & Revaluation › run the month-end revaluation), add a note if you wish, and click Close.',
                'From then on nothing dated in that month can be added, changed or removed — record a correction in the current month instead.',
            ] },
            { title: 'Reopen a month', who: 'Admin', steps: [
                'Financial Statements › Months › Reopen a month: only the newest closed month, and only until that year\'s tax return is approved.',
                'Write the reason and click Reopen. The Treasurer closes it again after the change.',
            ] },
        ],
        rules: ['Months are closed by the Treasurer, oldest first; only an Admin reopens one, with a reason.', 'Once a Director approves the URA confirmation of a year\'s tax return, its months are locked for good.'],
        tour: [
            { button: 'General Report', text: 'The company report for the chosen month.' },
            { button: 'My Report', text: 'Your own report for the month.' },
            { button: 'Financial Statements', text: 'Trial balance, balance sheet, income statement, cash flow and more.' },
            { button: 'Chart of Accounts', text: 'A live snapshot of every money pool.' },
            { button: 'Records check', text: 'Confirms every page agrees with the ledger.' },
        ],
        details: [
            { id: 'ledger', title: 'Financial statements', match: [/^\/reports\/general-ledger/], tour: [
                { target: 'tabs', text: 'Trial Balance, General Ledger, Balance Sheet, Income Statement, Cash Flow Statement, Annual Pack & Books, FX & Revaluation and Ledger Accounts.' },
                { tab: 'Annual Pack & Books', text: 'The yearly financial statements with notes, directors\' report and approvals — PDF or Excel — and the books for any dates.' },
                { tab: 'Months', text: 'Close each finished month (Treasurer); reopen the newest one with a reason (Admin). Closed months cannot be changed.' },
            ] },
        ],
    },
    {
        id: 'audit-management', navId: 'audit-management', group: 'compliance', title: 'External audit', path: '/audit-management',
        where: 'Menu › Compliance › External audit.',
        who: 'Admin.',
        summary: 'Setting up an audit and giving an outside auditor controlled access.',
        tasks: [
            { title: 'Start an audit', steps: ['Click New Engagement: description, period, accounts covered and when access expires.', 'Attach the auditor logins and share the documents they need ("Select a document to share…").', 'Revoke ends their access.'] },
        ],
        tour: [{ button: 'New Engagement', text: 'Start an audit and decide exactly what the auditor can see.' }],
    },
    {
        id: 'audit-review', navId: 'audit-review', group: 'compliance', title: 'Audit review', path: '/audit-review',
        where: 'Menu › Compliance › Audit review.',
        who: 'Directors and the Secretary.',
        summary: 'Approving what the auditor submitted and their requests for more time.',
        tabs: [
            { name: 'Submissions', what: 'Finished audits — a Director and the Secretary must both approve.' },
            { name: 'Extension Requests', what: 'Requests for more time.' },
        ],
        tasks: [{ title: 'Review a submission', steps: ['Open it, read the comments and files (Preview).', 'Click Approve, or Reject with a reason.'] }],
        tour: [
            { tab: 'Submissions', text: 'Audit submissions — a Director and the Secretary both approve.' },
            { tab: 'Extension Requests', text: 'Requests from the auditor for more time.' },
        ],
    },
    {
        id: 'audit-portal', auditorOnly: true, group: 'compliance', title: 'Auditor portal', path: '/audit',
        where: 'The only page an Auditor sees, straight after signing in.',
        who: 'Auditor.',
        summary: 'Where the outside auditor works.',
        tasks: [
            { title: 'Audit the company', steps: [
                'First time: complete your auditor profile (company name, initials, contact phone).',
                'Choose the engagement and account; review the transactions and the Shared Documents (Preview).',
                'Add comments; upload your report files.',
                'Click Finish Audit when done, or Request More Time (new access expiry date and reason).',
            ] },
        ],
        tour: [{ target: 'title', text: 'Your audit: the accounts and documents shared with you, your comments and report files.' }],
    },

    // ========================================================
    // OFFICE
    // ========================================================
    {
        id: 'events', navId: 'events', group: 'office', title: 'Events', path: '/events',
        where: 'Menu › Office › Events. Quick: + New › New event.',
        who: 'Everyone with event view; creators and approvers.',
        summary: 'The company calendar: meetings, deadlines and anniversaries, with email invitations. Opens on the calendar; List is the other view.',
        tabs: [
            { name: 'Calendar', what: 'A month at a time: every date an event falls on (a repeating event on each of its dates). Company meetings in blue, the anniversary in violet, events waiting for approval in amber. Click an entry for its details; a company meeting opens its meeting.' },
            { name: 'List', what: 'One row per event — a repeating event once, with its next date — with the approve, extend, complete and cancel buttons.' },
        ],
        tasks: [
            { title: 'Open the agenda, minutes and papers of a meeting', steps: ['Click the meeting in the calendar; on a phone, tap the day.', 'Its documents are the same as on the meeting\'s own page. If you may not read that meeting, it says so.'] },
            { title: 'Create an event', steps: [
                'Click New Event: title, type, category, date and time, end date, location, how often it repeats and description.',
                'Tick "This is an online event" to add a Google Meet link.',
                'Tick "Notify by email once approved" and choose who: Everyone, By role, or Individual selection.',
                'Save. An approver clicks Approve & Send Notifications — only then are the emails sent.',
            ] },
            { title: 'Schedule a company meeting from here', who: 'Whoever runs meetings (Secretary, Assistant Secretary, Directors, Admin)', steps: [
                'Click New Event and choose the type Meeting.',
                'Under "Is this a company meeting?" choose Annual General Meeting, Extraordinary General Meeting or Board meeting.',
                'Fill in the title, date and time, place (and online link). Save — the meeting is made under Meetings and resolutions and this entry follows it.',
                'Open the meeting, set its agenda and issue the notice: everyone on its register is emailed then.',
                'An event of the type Meeting already in the list can be made one later with the building button (Make it a meeting), of any type.',
                'Members\' meetings, management meetings, finance reviews and project meetings are planned under Meetings (New meeting) and come into the calendar by themselves.',
            ] },
            { title: 'Change or finish an event', steps: ['Extend Event moves it to a new date; Mark as Completed when it has happened; Cancel Event if it will not.', 'The entry of a company meeting is changed, cancelled or closed on the meeting\'s page; the calendar follows.'] },
        ],
        rules: [
            'Every company meeting is in the calendar as soon as it is made; its date, place and status follow the meeting. The email goes with the notice.',
            'The company\'s anniversary is in the calendar every year, from the date of incorporation (Tax › Registration). Every member is told on the day.',
            'A repeating event is listed once with its next date; the calendar shows every date.',
        ],
        tour: [
            { button: 'Calendar', text: 'The month view — click an entry for its details.' },
            { button: 'List', text: 'One row per event, with the actions.' },
            { button: 'New Event', text: 'Create an event — or a company meeting, when the type is Meeting.' },
        ],
    },
    {
        id: 'laws', navId: 'laws', group: 'office', title: 'Laws', path: '/laws',
        where: 'Menu › Office › Laws.',
        who: 'The Secretary, Assistant Secretary or Admin prepares a version; a Director approves it. Directors and officers can read it.',
        summary: 'The Acts the system cites (Companies Act, Income Tax Act, Tax Procedures Code Act), each in versions with the section number of every provision the system cites.',
        tasks: [
            { title: 'Bring in a new version of an Act (amendment, revised edition)', who: 'Secretary, Assistant Secretary or Admin', steps: [
                'On the Act, click Prepare a new version. It starts as a copy of the version in use.',
                'Change how it is cited (e.g. "Companies Act, Cap. 106"), the heading printed on documents, the date it is in force from and its source.',
                'Change the section numbers that differ — the version in use is shown beside each, changed ones are highlighted. Save.',
                'Click Send to the Directors. They are notified.',
            ] },
            { title: 'Approve a version', who: 'A Director (not the one who prepared it)', steps: [
                'Read the version waiting and compare its numbers with the one in use in the table.',
                'Click Approve and adopt — new documents, the annual financial statements, share capital notes and tax rates cite it from then on; the earlier version is kept. Or Reject… with the reason.',
            ] },
            { title: 'Go back to an earlier version', steps: ['In the table, on the earlier version, click Start from this one, then send it to the Directors as above.'] },
            { title: 'Re-issue a document under the Act now adopted', who: 'Secretary, Assistant Secretary, Directors, Admin', steps: [
                'Documents › All Documents: a notice, minutes, register, proxy form or resolution made under an earlier version shows "Cites the …".',
                'Click the scales button (Re-issue), give the reason (e.g. "URSB query: cite Cap. 106").',
                'A new version of the document is made as a draft with the same content and the new Act and section numbers; the old one is kept as superseded. Approve it to collect the signatures again, then file it.',
            ] },
        ],
        rules: [
            'One version of each Act is in use at a time. Earlier versions are never changed or deleted.',
            'Documents keep the Act they were made under until they are re-issued.',
            'The annual financial statements cite the version in force at the year end.',
            'An Admin can stop one person from approving versions (Members › Access limits › Approve a new version of an Act).',
            'The consent to electronic signatures cites the Electronic Signatures Act and the Data Protection and Privacy Act from here.',
        ],
    },
    {
        id: 'esign-consents', navId: 'esign-consents', group: 'office', title: 'E-signature consents', path: '/esign-consents',
        where: 'Menu › Office › E-signature consents.',
        who: 'The Admin, Secretary, Assistant Secretary and Directors. The Admin, Secretary and Assistant Secretary change the settings.',
        summary: 'Every member\'s consent to signing electronically — renewed every year (or six months) — with their signed forms, and how long a consent lasts and what it says.',
        tasks: [
            { title: 'See who has consented', steps: [
                'Pick a group at the top: In force, Runs out soon (within 30 days), Ran out, Withdrawn, Not given.',
                'View form opens a person\'s latest form; All forms lists every form they signed.',
            ] },
            { title: 'Change how long a consent lasts', who: 'Admin, Secretary or Assistant Secretary', steps: [
                'Under Settings choose One year or Six months, give the reason and click Save.',
                'Consents signed from then on last that long; those in force keep their end date.',
            ] },
            { title: 'Change the wording', who: 'Admin, Secretary or Assistant Secretary', steps: [
                'Click Show and change the wording. Keep the words in {curly brackets} — they are filled in with the person\'s name, position, the company, the dates and the citations from Laws.',
                'Give the reason and click Save. It becomes a new version; forms already signed keep their words.',
                'To have everyone sign the new wording now, tick Ask everyone to consent again now before saving.',
            ] },
        ],
        rules: [
            'Nobody signs anything in the system without a consent in force: the form opens first, and the signing carries on once it is signed.',
            'Receipts and forms the system signs by itself show a person\'s signature image only while their consent is in force; otherwise their name and position are printed without it.',
            'Members are reminded 30 and 7 days before their consent runs out, and told when it has run out.',
            'The forms are filed under Documents › Compliance › Consents › E-signature › year. Only the member and these four roles can open them.',
        ],
    },
    {
        id: 'meetings', navId: 'meetings', group: 'office', title: 'Meetings and resolutions', path: '/meetings',
        where: 'Menu › Office › Meetings and resolutions. Quick: + New › New meeting.',
        who: 'Everyone sees the meetings they are invited to. The Admin, the Secretary, the Assistant Secretary and the Directors call meetings; the Treasurer calls finance reviews.',
        summary: 'Every meeting of the company with its agenda, minutes and papers: members\' meetings, management meetings, finance reviews, project meetings, your own types, and the AGM, EGM and board meeting in the form for URSB.',
        tabs: [
            { name: 'Meetings', what: 'What is coming up and what was held, by kind. Shows whether you are coming and whether the minutes are signed.' },
            { name: 'Action points', what: 'What was agreed that somebody does, open or done, from every meeting you may read.' },
            { name: 'Register of resolutions', what: 'Every resolution passed, with its signatures and URSB filing.' },
            { name: 'Types of meeting', what: 'Your own types, with who is invited, the usual agenda, the notice and who may read the minutes. The AGM, EGM and board meeting are fixed by law.' },
            { name: 'Rules and company details', what: 'Notice periods, quorum and the company details used on notices. The Act and its section numbers are shown from Office › Laws.' },
        ],
        tasks: [
            { title: 'Plan a meeting, once or regular', who: 'Admin, Secretary, Assistant Secretary, Directors; the Treasurer for finance reviews', steps: [
                'Click New meeting and choose the kind. Who is invited, the agenda and the notice are filled in from the type.',
                'Choose the day, the time and where. For a project meeting choose the project or investment.',
                'Under How often choose only once, every week, month, quarter, half year, year, or another period (every 6 weeks, every 45 days). For months, choose the second Saturday, the same day, or the last working day. The next days are shown.',
                'Save. Every meeting has its place in the calendar at once. The invitation goes out by itself on the notice day; Send the invitation now sends it earlier.',
            ] },
            { title: 'Say whether you are coming', who: 'Everyone invited', steps: ['Open the meeting (To do shows it) and press Coming or Not coming. You can change it until the day.', 'It helps to plan. The attendance written in the minutes is what counts.'] },
            { title: 'Make the agenda', steps: [
                'Open the meeting and click Change on the agenda, or go to Documents › Generate Document › Meeting Agenda and choose the meeting. It is the same agenda in both places.',
                'Change, move, add or take out points. The last meeting and the action points still open are added by themselves.',
                'Click Save to the meeting. It also works after the meeting was held, until its minutes are sent for signing.',
            ] },
            { title: 'Write the minutes of one of your own meetings', who: 'The person who writes the minutes, or those who run the meeting', steps: [
                'From the day of the meeting, open it and click Write the minutes (or Documents › Generate Document › Meeting Minutes, and choose the meeting).',
                'Set who was there. This is final, whatever was answered before. Add guests if there were any.',
                'Write what was said on each point, the decisions, and the action points with a person and a day.',
                'Keep for later keeps them; Send for signing sends them to the chairperson and the secretary of the meeting, who always sign.',
                'Before both have signed, Take them back lets you correct something; then both sign the new version. Signed minutes never change.',
            ] },
            { title: 'Record a meeting that was already held', steps: ['Click New meeting and choose a day in the past. Nobody is told.', 'If it lies between two meetings, both sides follow: it names the one before it as its last meeting, and the one after it names this one. Minutes already signed stay as they are, and the page says so.'] },
            { title: 'Move or cancel a meeting', steps: ['Open it and click Move or cancel.', 'For a regular meeting choose Only this one, or This one and all that follow.', 'Everyone already invited is told, and asked again whether they are coming.'] },
            { title: 'Finish an action point', steps: ['It is in your To do, with a reminder 3 days before its day and one message when it is late.', 'Open it and click Done. What is still open goes into the next agenda.'] },
            { title: 'Add or change a type of meeting', who: 'Admin, Secretary, Assistant Secretary, Directors', steps: ['Open the tab Types of meeting and click New type, or the type itself.', 'Set the name, who is invited, how often it usually is, the notice, who must attend, the usual agenda, who may read the minutes and who else may call one. Save.', 'Stop using keeps its meetings but no longer offers the type.'] },
            { title: 'Tie earlier agendas and minutes to their meetings', who: 'Admin, Secretary, Assistant Secretary, Directors', steps: ['If there are any, the Meetings tab shows a line with their number. Click it.', 'Each one is matched by day and title. Say Yes, it belongs, Choose another, Record the meeting, or Leave as it is. Nothing is tied by itself.'] },
            { title: 'Hold an AGM, EGM or board meeting (the form for URSB)', steps: [
                'Click New meeting, choose the kind and Go on with the form: date, time, venue or online link, chairperson, secretary and agenda. It is in the calendar (Events) at once, and its entry follows every change.',
                'Open it and click Issue the notice. Enter the date the notice was actually given (it can be earlier than today) and choose whether to email it now — everyone on the register is notified with the date, place and agenda.',
                'If the notice date was entered wrongly, click Correct the notice date (until the meeting is closed), give the right date and the reason; the days of notice are worked out again.',
                'Members who cannot attend appoint a proxy on the meeting page (Proxies › Appoint a proxy) until 48 hours before the meeting; the Secretary can record a paper or late proxy form for a member.',
                'On the day click Open the meeting. Members confirm attendance with "I\'m here in person" or "I\'ve joined online"; the register of attendance fills itself.',
                'In Resolutions, Propose a resolution and Record the vote.',
                'Write the Minutes (opening, declarations, discussion, decisions, action points, next meeting) — they are kept as you type.',
                'Click Close the meeting with the time it closed.',
            ] },
            { title: 'Appoint a proxy (a member who cannot attend)', steps: ['Open the meeting and, in Proxies, click Appoint a proxy.', 'Choose your proxy from the list of people in the system, or click "Type a name" and type it; add an alternate if you like.', 'For each item say how your proxy votes: For, Against, Abstain, or let the proxy decide.', 'Tick "I sign this form of proxy" (your saved signature is printed) and click Lodge my proxy. It is filed in Documents as a Form of Proxy; the register shows you "By proxy".', 'You can change or withdraw it until the forms close (48 hours before the meeting). If you attend yourself, the proxy is cancelled.'] },
            { title: 'Record or correct a meeting that already took place', who: 'Secretary / meeting managers', steps: ['Open the meeting and click Correct this meeting.', 'Type why (for example "Attendance taken from the signed paper register").', 'While the yellow bar is open, change the details, the attendance, proxies (also lodged after the meeting), resolution wording or votes ("Correct the vote").', 'Click Done. The Overview shows the Corrections history: who, when, why and what. Generate the minutes and register again in Documents.'] },
            { title: 'Choose who signs a meeting\'s documents', steps: ['Open the meeting › Documents › Signatories.', 'Choose the chairperson and secretary for the minutes, resolutions and register, the secretary for the notice, and the director and secretary for certified copies. Empty = the meeting\'s own chairperson / secretary.', 'Save, then generate the documents — the chosen people\'s signatures (blue) are printed.'] },
            { title: 'Pass a written resolution (no meeting)', steps: ['Click New written resolution, write it and send it.', 'Each member opens it ("Read and sign") and signs.'] },
            { title: 'Print a meeting document for signing on paper', steps: ['On the meeting (or resolution), click Preview on the document: notice, proxy form, register of attendance, minutes, resolution, written resolution or certified copy.', 'Choose For signing by hand above the page, then Print or Download PDF.', 'Signatures become blank lines (empty boxes in the register), a written resolution shows tick boxes for Agree / Disagree, and the stamp is left off; everything else is the same as the electronic copy.'] },
        ],
        rules: ['The meetings of your own types record decisions and action points. They cannot pass a resolution for URSB: use a board meeting, a general meeting or a written resolution.', 'The agenda, minutes and papers of your own meetings are read by those invited, the Directors and the Secretary; by every member only if the type says so.', 'The last meeting is always the last one held of the same kind before that day; for project meetings, of the same project.', 'Meeting times are Kampala time everywhere.', 'A special resolution must be filed with URSB — you are reminded and it is tracked in the register.', 'Proxy forms close 48 hours before the meeting (Rules and company details); after that only the Secretary can record one, with the reason.', 'A meeting that already took place can be corrected only with a reason; every correction is kept in its history. Documents already generated are not changed — generate them again.'],
        tour: [
            { tab: 'Meetings', text: 'What is coming up and what was held.' },
            { tab: 'Action points', text: 'What somebody agreed to do, and by when.' },
            { tab: 'Types of meeting', text: 'Your own kinds of meeting and what they fill in.' },
            { tab: 'Register of resolutions', text: 'All resolutions with signatures and filing.' },
            { tab: 'Rules and company details', text: 'Notice periods and quorum.' },
            { button: 'New meeting', text: 'Plan one, once or regular, or record one that was held.' },
            { button: 'New written resolution', text: 'A resolution signed without a meeting.' },
        ],
        details: [
            { id: 'meeting-detail', title: 'One meeting', match: [/^\/meetings\/\d+/], tour: [
                { tab: 'Details & notice', text: 'Date, venue, agenda, quorum and the notice.' },
                { tab: 'Attendance', text: 'The register of attendance.' },
                { tab: 'Resolutions', text: 'Propose resolutions and record the votes.' },
                { tab: 'Minutes', text: 'Write the minutes — kept as you type.' },
                { tab: 'Documents', text: 'Notice, proxy form, register and minutes as documents — and who signs each.' },
                { button: 'Correct this meeting', text: 'Change a meeting that already took place — with a reason kept in its history.' },
                { button: 'Issue the notice', text: 'Send the notice to everyone on the register — with the date it was actually given.' },
            ] },
        ],
    },
    {
        id: 'documents', navId: 'documents', group: 'office', title: 'Documents', path: '/documents',
        where: 'Menu › Office › Documents. Quick: + New › Upload a document / Generate a document.',
        who: 'Everyone with document view; uploading and generating by permission; approvals and signatures by the chosen signatories.',
        summary: 'The company library: uploaded files and documents generated from templates, by category.',
        tabs: [
            { name: 'Library', what: 'A tile for every category (Financial, Corporate, Legal, Agreements …) and the other places. Click a tile to open that category\'s own page with its sub-categories.' },
            { name: 'All Documents', what: 'One list of every document with filters (type, Draft/Final, status, category).' },
            { name: 'Company Archive', what: 'Foundational documents (registration, tax filings, MOU & MOA, licences …) and archived documents.' },
            { name: 'Not in use', what: 'Mistakes, duplicates and replaced documents, kept apart from the ones in use, and those waiting for a Director.' },
            { name: 'Pending My Signature', what: 'Documents and share certificates waiting for your signature.' },
            { name: 'My Documents', what: 'Your own share purchase receipts and certificates.' },
            { name: 'Shareholding Receipts', what: 'Every member\'s receipts (Treasury).' },
        ],
        tasks: [
            { title: 'Upload a document', steps: ['Click Upload (or Upload here inside a category).', 'Choose the file, title, category and Draft or Final, and save.'] },
            { title: 'Generate a document from a template', steps: ['Click Generate.', 'Select Template (meeting agenda, minutes, receipt, board resolution …) › fill in Details › Content › Preview.', 'Click Confirm & Save to Library (or Print / Save as PDF).'] },
            { title: 'Approve and sign', steps: ['Approve on the document row; signatories sign from Pending My Signature. When fully signed, the company stamp is applied.'] },
            { title: 'Print a document for signing by hand', steps: ['Open the document (Preview).', 'Above the page choose For signing by hand: the electronic signatures, their dates and codes become blank lines, Agree / Disagree become tick boxes, and the stamp is left off.', 'Print, or Download PDF (the file name ends in "- for signing by hand"). Electronic copy goes back to the signed version.', 'Keep the signed paper (or a scan) with the records — the codes in its margin match it to the record in the system.'] },
            { title: 'Find a document from a paper copy', steps: ['Scan the QR code on the document with a phone — it opens the document in the system (sign in first if asked).', 'Or type the Document ID or reference from the top right or the left margin into Search (Ctrl K): it shows under Code on a document.'] },
            { title: 'Mark a document as not in use', who: 'The person who made it, the Secretary, Assistant Secretary or Admin', steps: ['On the document\'s row click the crossed circle (Mark as not in use).', 'Choose mistake, duplicate or replaced (and by which document) and give the reason.', 'If it was signed or approved, a Director must agree first (To do).', 'It is now under Not in use, and a generated document prints with NOT IN USE across it. Use again puts it back.'] },
            { title: 'Archive and take out again', steps: ['Archive moves a document into the Company Archive.', 'Take out of the archive puts it back among the regular documents, as it was before.'] },
            { title: 'Give a staff member access to one document', steps: ['Click Grant staff access on the row and choose the person (Revoke access to remove it).'] },
        ],
        tour: [
            { tab: 'Library', text: 'Tiles for every category — click one to open its own page.' },
            { tab: 'All Documents', text: 'Every document in one list with filters.' },
            { tab: 'Company Archive', text: 'Foundational and archived documents.' },
            { tab: 'Pending My Signature', text: 'What is waiting for your signature.' },
            { tab: 'My Documents', text: 'Your receipts and certificates.' },
            { button: 'Upload', text: 'Add a file to the library.' },
            { button: 'Generate', text: 'Create a document from a template.' },
        ],
        details: [
            { id: 'document-category', title: 'One category', match: [/^\/documents\/category\/\d+/], tour: [
                { target: 'title', text: 'One category: its sub-categories as tiles and its documents.' },
                { button: 'Upload here', text: 'Upload straight into this category.' },
            ] },
            { id: 'generate', title: 'Generate a document', match: [/^\/documents\/generate/], tour: [
                { target: 'title', text: 'Choose a template, fill in the details and content, preview, then save it to the library.' },
            ] },
        ],
    },
    {
        id: 'service-fees', navId: 'service-fees', group: 'office', title: 'Service fees', path: '/service-fees',
        where: 'Menu › Office › Service fees.',
        who: 'Contracted people see their own; the Treasury manages agreements and payments.',
        summary: 'Monthly fees for contracted staff, advances and expense reimbursements.',
        tabs: [
            { name: 'My Service Fee', what: 'Your agreement, payment history, unpaid months; Request Payment, Request Advance, Request Reimbursement.' },
            { name: 'Agreements', what: 'Every agreement (New Agreement, Amend Agreement, Terminate Agreement).' },
            { name: 'Treasury Overview', what: 'Paid and outstanding by person.' },
            { name: 'Reimbursement Requests', what: 'Requests to approve or reject.' },
        ],
        tasks: [
            { title: 'Set up an agreement', who: 'Treasury', steps: ['Click New Agreement: contracted person, monthly fee, account, start date and payment day.'] },
            { title: 'Pay a fee', who: 'Treasury', steps: ['On the agreement click Record Payment (Settle Past Months for arrears).'] },
            { title: 'Ask to be reimbursed', steps: ['Click Request Reimbursement, enter the amount and attach the receipt.'] },
        ],
        tour: [
            { tab: 'My Service Fee', text: 'Your agreement, payments and requests.' },
            { tab: 'Agreements', text: 'All agreements (Treasury).' },
            { tab: 'Treasury Overview', text: 'Paid versus outstanding.' },
            { button: 'Request Reimbursement', text: 'Claim back money you spent for the company.' },
        ],
    },
    {
        id: 'members', navId: 'members', group: 'system', title: 'Members', path: '/users',
        where: 'Menu › System › Members.',
        who: 'Admins (and others with the members permission).',
        summary: 'Everyone with an account, their roles and their access.',
        tabs: [
            { name: 'Members', what: 'Every account: name, email, roles, status.' },
            { name: 'Role Requests', what: 'Roles people asked for when registering — Approve (✓) or Decline access (✗).' },
            { name: 'Access Requests', what: 'Accounts that registered and never got a role, with warnings (fake address, scanner, not verified, not invited), where they registered from, and Decline. Also: Declined (with Restore), Blocked addresses (with Unblock) and the access settings.' },
            { name: 'Invitations', what: 'Invite a person by email; see who used their invitation; send again or withdraw.' },
            { name: 'Register', what: 'The register of members and officers, always up to date (made from the live records): every member with roles, details and shares; roles; former members. Download as Excel or CSV, or print / save as PDF. Open to the Admin, Secretary, Assistant Secretary and Directors.' },
            { name: 'Personal limits', what: 'Admin: everyone whose access differs from their roles — permissions taken away or added, actions blocked, approval limits, hidden parts of the system — with Manage to change them.' },
        ],
        tasks: [
            { title: 'Invite a new member', steps: ['Open Invitations.', 'Enter the email address (and the name and role it is for), then Send invitation.', 'The person registers from the link in the email; the role then waits under Role Requests for you to approve.', 'If the email does not arrive, copy the link shown and send it to them yourself — treat it like a password.'] },
            { title: 'Refuse an account you don\'t recognise', steps: ['Open Access Requests (accounts waiting for access).', 'Tick the accounts (or "Select the … flagged in red"), click Decline selected.', 'Give a reason, keep "Block the email address" and "Remove the account completely if it has no activity" ticked, then Decline access.', 'The account cannot sign in; it is removed (or kept inactive if it has any record) and the address cannot register again. Everything is in the audit log.'] },
            { title: 'Undo a decline', steps: ['Access Requests › Declined › Restore. The person can sign in again (without a role until you give one), and the address is unblocked.'] },
            { title: 'Choose how new accounts are made (Admin)', steps: ['Access Requests › Access settings: By invitation only (recommended), Anyone may register, or Closed.', 'Also: after how many days unverified accounts are declined and accounts with no role are removed (every night at 03:20 — 7 days by default), how long invitations last, and email domains that may not register.', 'Removed: accounts that never got a role. Kept: invited people waiting for their role (you decide), and any account with a record (it is declined instead).'] },
            { title: 'Download the register of members', steps: ['Open Register.', 'Download Excel (sheets: Members, Roles, Former members, About), CSV, or Print / Save as PDF.', 'It is made at that moment from the live records, so it is always current. Keep copies safe — it holds ID numbers and addresses. Each download is in the audit log.'] },
            { title: 'Limit what one person may do (whatever their roles)', who: 'Admin', steps: [
                'On the person\'s row click Access limits (you cannot set limits on your own account — another Admin must).',
                'Under Add a rule choose the kind: Take away a permission · Give one extra permission · Block an action (e.g. approve transfers, release requisitions, sign documents or resolutions, approve the financial statements) · Approval limit (the most they may approve in one currency, and/or only on certain accounts — one rule per currency) · Hide a part of the system.',
                'Type the reason (the person sees it) and, if it is temporary, the From and Until dates — it lifts itself after Until.',
                'Save rule. It applies from the person\'s next click; they are told by email and see it under My Profile › My access.',
                'To lift it early, click End now beside the rule and give the reason. Earlier rules stay in the history.',
            ] },
            { title: 'Approve a new member', steps: ['Open Role Requests and click Approve (or open Manage Roles to give a different role).'] },
            { title: 'Give or remove a role', steps: ['On the member\'s row click Manage Roles.', 'Assign New Role, or Remove beside a current role.'] },
            { title: 'Other actions', steps: ['View Portfolio; Change Email (Admin); Deactivate (blocks sign-in, keeps the records); Delete Permanently (only for an account with no activity — if it has records the message says which, and you use Decline access or Deactivate instead).'] },
            { title: 'Who can sign in and who appears in lists', steps: ['With invitation-only (or closed) registration, only invited people and members (people who hold or held a role) can sign in.', 'Accounts without a role never appear in pickers anywhere (member lists, attendees, search) — only here on the Members page, so you can give them a role or decline them.'] },
        ],
        tour: [
            { tab: 'Members', text: 'Every account. Use the row buttons to manage roles, view a portfolio or deactivate.' },
            { tab: 'Role Requests', text: 'New members waiting for their role.' },
            { tab: 'Access Requests', text: 'Accounts nobody has accepted yet — decline the ones you do not recognise.' },
            { tab: 'Invitations', text: 'Invite new members by email; only invited people can register.' },
            { tab: 'Register', text: 'The register of members and officers — always current; download it as Excel, CSV or PDF.' },
        ],
    },
    {
        id: 'backups', navId: 'backups', group: 'system', title: 'Backups', path: '/backups',
        where: 'Menu › System › Backups.',
        who: 'Admin and Directors. The Admin sets up and makes backups; a Director approves where they go.',
        summary: 'A complete, locked copy of the company, made every month and kept outside the system: all ledgers, documents and settings, with a folder for each member.',
        tabs: [
            { name: 'Backups', what: 'The last one, the next one and all earlier ones. Open one to see what is inside, where it arrived and the figures of that day.' },
            { name: 'How often', what: 'Every day, week, month or quarter, the hour, and how many are kept in each place.' },
            { name: 'Where they go', what: 'Google Drive, OneDrive, Dropbox, pCloud and email: one or several at the same time. The company needs at least one.' },
            { name: 'Password', what: 'Who keeps the backup password, proving that you still know it, changing it, and the Excel list with the password of every backup.' },
            { name: 'Put a backup back', what: 'How to put one into a new, empty system, and noting the yearly test.' },
        ],
        tasks: [
            { title: 'Set up the backups', who: 'Admin', steps: ['Password › Set it: at least 16 characters. Write it on paper first.', 'Choose a Director under Who keeps it and tell the password in person.', 'Where they go › Connect (or Use email). The page shows what must be prepared once.', 'A Director approves it in To do. Nothing is sent before.', 'Back up now, and check that every place says Arrived.'] },
            { title: 'Approve a place', who: 'Director', steps: ['Open it from To do.', 'Check the account and the folder: it must belong to the company.', 'Approve, or Decline with a reason. Whoever asked cannot approve.'] },
            { title: 'Prove that you know the password', who: 'Those who keep it', steps: ['Open Password and type the backup password (not your own).', 'It is asked every 2 months. After five wrong tries wait an hour.'] },
            { title: 'Download the list of backup passwords', who: 'Those who keep it', steps: ['Password › List of passwords: type your own sign-in password, then Download the newest list.', 'Keep the Excel file outside the system and never beside the backups.'] },
            { title: 'Open a backup', steps: ['Download it, or take it from the place.', 'Use the free program 7-Zip and the backup password. The file inside then opens as usual.'] },
            { title: 'Do the yearly test', who: 'Admin', steps: ['Put a backup into a new, empty system (docs/BACKUPS_GUIDE.md shows each step). It sends no emails.', 'All figures must agree. Then note it under Put a backup back.'] },
        ],
        tour: [
            { target: 'tabs', text: 'The backups, how often, where they go, the password, and how to put one back.' },
            { button: 'Back up now', text: 'Make one at once, for example before an update.' },
        ],
    },
    {
        id: 'settings', navId: 'settings', group: 'system', title: 'Settings', path: '/settings',
        where: 'Menu › System › Settings.',
        who: 'Admin.',
        summary: 'Everything that configures the system.',
        tabs: [
            { name: 'Company', what: 'Name, logo, address, motto, mission, vision and values (also used on documents and the app icon).' },
            { name: 'Currencies', what: 'Currencies in use, and the daily Bank of Uganda rate settings: on/off, when to flag a daily rate, and when a transfer\'s bank rate needs checking.' },
            { name: 'Roles', what: 'Which permissions each role has — tick and save.' },
            { name: 'Categories', what: 'The category trees for money, documents and events.' },
            { name: 'Signatories', what: 'Who signs which kind of document.' },
            { name: 'Stamps', what: 'Company stamps applied to fully signed documents.' },
            { name: 'Integrations', what: 'Email and Google Calendar / Meet.' },
            { name: 'Email', what: 'Which emails the system sends: for each kind Each time, Daily summary or Off, and whether members may choose for themselves; "Only essential emails" pauses all but meeting notices and security emails; the time of the daily summary.' },
            { name: 'Fiscal Quarters', what: 'The financial year and its quarters.' },
            { name: 'Capital Goals', what: 'Tracking on/off and late fine rates.' },
            { name: 'Membership Agreement', what: 'The agreement every member signs.' },
            { name: 'Registration & Tax', what: 'TIN, URSB number, incorporation date, tax office, withholding agent status.' },
            { name: 'Governance', what: 'Meeting and resolution rules.' },
            { name: 'Maintenance', what: 'Switch maintenance mode on or off.' },
        ],
        tasks: [
            { title: 'Stop the system sending so many emails', steps: ['Open Email.', 'For each kind choose Each time, Daily summary (one email a day) or Off; tick Members may change to let people decide for themselves.', 'During data entry or testing tick Only essential emails. Save. Notifications still appear in the bell.'] },
            { title: 'Give a role a permission', steps: ['Open Roles, choose the role, tick the permissions and save. Members with that role see the change after their next sign-in or page refresh.'] },
        ],
        tour: [
            { tab: 'Company', text: 'Company details, logo and letterhead.' },
            { tab: 'Roles', text: 'What each role may do — this decides which pages and buttons people see.' },
            { tab: 'Categories', text: 'The category trees used everywhere.' },
            { tab: 'Maintenance', text: 'Take the system offline for maintenance.' },
        ],
    },
    {
        id: 'about', navId: 'about', group: 'system', title: 'About & manual', path: '/about',
        where: 'Menu › System › About.',
        who: 'Everyone.',
        summary: 'Company information, this manual, where to find what, the roles, and the PDF download.',
        tasks: [
            { title: 'Download the manual', steps: ['Click Download manual.', 'Choose "For my role" (only what you can use) or "Complete manual (all roles)".', 'In the viewer click Print and choose "Save as PDF".'] },
        ],
        tour: [
            { target: 'tabs', text: 'Company Info, the User manual, Where to find what, and Roles.' },
            { button: 'Download manual', text: 'Save this manual as a PDF — for your role or complete.' },
            { button: 'Take the guided tour', text: 'Walk around the screen again at any time.' },
        ],
    },
];

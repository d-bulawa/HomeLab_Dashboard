// Mace Money version, shown small bottom right and in the profile popover. Pre-launch 0.MINOR.PATCH like
// the other tools: MINOR for a feature round, PATCH for fixes. Bump with every change to the tool and
// keep the ?v= values in index.html in step (cache busting).
//
// 0.1.0  Stage 1: import of statement PDFs (Sparkasse, comdirect), CSV and CAMT.053 with preview,
//        correction, sum check against opening/closing balance and duplicate detection; accounts;
//        booking list; backend money-api (Home Assistant sign-in, rights per account); mock for ?mock=1.
//
// 0.2.0  Stage 2: Overview (income/expenses by month, spending by category, balance curve, each with a
//        table twin), categories with rule set (built-in rules, own rules, "remember for similar
//        bookings", own categories, own-account transfers left out), shared filters (period, accounts,
//        categories, search; bottom sheet on phones), Categories section.
//
// 0.3.0  Stage 3: Recurring section (contracts and subscriptions detected from the bookings: weekly,
//        monthly, quarterly, yearly; cost per month and year, next expected debit, price changes,
//        cancellation hint, own filters).
//
// 0.4.0  Stage 4: anomalies (high booking per category, double charge, fees, price increase, new recurring
//        cost, overdraft / low balance) with explanation, "In Order" dismissal, Alerts section in the
//        Overview and a bell in the header.
//
// 0.5.0  Stage 5: sharing dialog (owner: who has access, add/remove people, role "Read Only" or "Can Edit"),
//        owner sees the people per account; rights stay enforced by money-api.
//
// 0.6.0  Stage 6: enrichment. Paperless-ngx link per booking (suggestions by amount, date, correspondent),
//        PayPal activity and Amazon order history files add shop details to booking notes. No bank link.
//
// 0.6.1  Alert boxes in the Overview all have the same width; "Show Contract" / "Show Bookings" and the
//        category jump filter only the view they open (filters are undone when you leave it).
//
// 0.6.2  The "Income and Expenses by Month" card keeps its full width when switched Table → Chart.
//
// 0.7.0  Header logo opens the tool overview (shared launcher); Home button removed
// 0.7.1  Tool overview links always open in the same window
//
// 0.7.2  Area under the balance line is a gradient (opaque top, transparent bottom).
export const VERSION = "0.7.2";

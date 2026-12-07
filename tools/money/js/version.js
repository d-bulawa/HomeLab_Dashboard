// Mace Money version, shown small bottom right and in the profile popover. Pre-launch 0.MINOR.PATCH like
// the other tools: MINOR for a feature round, PATCH for fixes. Bump with every change to the tool and
// keep the ?v= values in index.html in step (cache busting).
//
// 0.1.0  Stage 1: import of statement PDFs (Sparkasse, comdirect), CSV and CAMT.053 with preview,
//        correction, sum check against opening/closing balance and duplicate detection; accounts;
//        booking list; backend money-api (Home Assistant sign-in, rights per account); mock for ?mock=1.
export const VERSION = "0.1.0";

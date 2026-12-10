// Mace Guns version, shown small bottom right and in the profile popover. Pre-launch 0.MINOR.PATCH like the
// other tools: MINOR for a stage, PATCH for fixes. Bump with every change to the tool and keep the ?v= values
// in index.html in step (cache busting).
//
// 0.1.0  Stage 1: inventory. Guns (serial number masked by default, permit entry, disciplines, photos made
//        small and stripped of EXIF/GPS in the browser), accessories per gun, ammunition with bookings
//        (purchase, use, correction, count) and history; cost per shot. Backend guns-api (Home Assistant
//        sign-in, fixed user list, write/read). Mock with ?mock=1.
export const VERSION = "0.1.0";

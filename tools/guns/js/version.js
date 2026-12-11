// Mace Guns version, shown small bottom right and in the profile popover. Pre-launch 0.MINOR.PATCH like the
// other tools: MINOR for a stage, PATCH for fixes. Bump with every change to the tool and keep the ?v= values
// in index.html in step (cache busting).
//
// 0.1.0  Stage 1: inventory. Guns (serial number masked by default, permit entry, disciplines, photos made
//        small and stripped of EXIF/GPS in the browser), accessories per gun, ammunition with bookings
//        (purchase, use, correction, count) and history; cost per shot. Backend guns-api (Home Assistant
//        sign-in, fixed user list, write/read). Mock with ?mock=1.
//
// 0.2.0  Stage 2: sessions. Trainings and competitions (date, range or club, gun, ammunition, discipline, shots,
//        result per series, weather, notes; competitions with event, organizer, place and participants).
//        A session books its ammunition out (one use booking, kept in step) and counts for the gun's rounds.
//        Sessions is the start tab; the gun page lists its last sessions.
//
// 0.3.0  Stage 3: statistics. Result trend per discipline and gun (average per series, min–max whisker as
//        spread, SD in the table), best values, shots and costs per month, per gun, ammunition range at the
//        pace of the last six months, maintenance meters; every chart with a table twin. Service log per gun
//        ("Log Service" stores the round count of that day). New design-system pieces m-chart-*, m-meter.
//
// 0.4.0  Stage 4: targets. Target types as JSON from the ISSF rules (sources in each file; BDS unverified),
//        scoring with gauge (touch counts higher) and tenths, group (centre, extreme spread, enclosing circle,
//        mean radius, correction hint), photo → mark 4 ring points or sheet corners → rectification in the
//        browser → hits by tap/drag, series; automatic suggestions on request (zone-aware, ring-line mask,
//        overlapping holes split, optional empty-target reference, "unsure" asks to check). Photos are never
//        stored or uploaded. Heat-map overlay. New design-system pieces m-target-*.
//
// 0.4.1  Hit suggestions tuned on Dennis' real target photos: holes count lighter or darker than their zone
//        (white or dark backing), printed ring numbers masked, mean without the holes (no halo), ring-line
//        arcs and the photo edge ignored, round torn holes no longer split. New type BDS precision target
//        (black ring with paper inside; unverified).
//
// 0.4.2  Pages demo with sample data (config.json { "demo": true } = mock); sample guns CZ Shadow 2 OR and
//        Schmeisser AR15 M5FL.
//
// 0.4.3  BDS targets from Sporthandbuch Teil Z (2025): Z1, Z2, Z4, Z5, Z8, Z9 (verified now), Z16, Z17
//        (unverified), Z18, Z19, Z20 (corrected black), Z21.
//
// 0.5.0  Disciplines tab (BDS Sporthandbuch Teil Z Anhang 1): filter "With My Guns" / all, gun ↔ discipline fit
//        read from the names; gun field "action"; gun picture left of the facts.
//
// 0.5.1  Gun page: the placeholder opens the upload dialog, any photo can be made the profile picture (moved to
//        the front of photos[]), the profile picture is scaled to fit instead of cropped.
//
// 0.6.0  Disciplines from the full BDS rule set (Kennziffernliste 11/2026, Sporthandbuch parts A, K, L, Z, LR, S, P,
//        F, IPSC, W, WS, SC, J): all 292 codes with programme, class rules, WBK colour, cartridge lists K8/L17 and
//        references (part, section, page); a sheet per discipline (course of fire in own words, class rules, allowed
//        cartridges, target faces, references); group by programme/distance/part/gun type/WBK, filters; fit uses
//        cartridge lists and the 47 mm case limit. New vector target types Z6, Z10, Z11, Z12 (150/200), Z15.
export const VERSION = "0.6.0";

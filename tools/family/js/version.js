// Version of Mace Family, shown small at the bottom right. Pre-launch: 0.MINOR.PATCH.
// Bump MINOR for a round of new features, PATCH for fixes and small changes, and add a line below.
// Also update the ?v= in index.html, so browsers do not mix a cached stylesheet with new code.
//
// 0.1.0  first version: tree, list, panel, attachments, Immich, family server
// 0.2.0  emergency password while Home Assistant is down
// 0.3.0  usable on the staging PC, iPad layout, data folder ownership
// 0.4.0  local mode (IndexedDB) and GitHub Pages
// 0.5.0  form rework, partial dates, gendered labels, sibling layout, folding branches
// 0.6.0  clearer lines, hover tooltips with kinship, month shortcuts, list grouping
// 0.7.0  birth line from the birth parents' union, people without a name
// 0.8.0  relationship type separated, in-laws only through marriage
// 0.8.1  clicking the background clears the selection
// 0.9.0  simpler panel head, home person picker, second parent question
// 0.9.1  version number at the bottom right
// 0.9.2  lines no longer drawn as black areas when an old stylesheet is cached (phones)
// 0.9.3  no steps in lines: step-parent line joins at the same height, straight line to an only child
// 0.9.4  view stays on the tree (pan and zoom limited to it), overview frame correct when zoomed out
// 0.10.0 add dialog with all fields of the edit form (photo, death, notes, tags, private); asks about unclear inherited relationships
// 0.11.0 "Other family" tab (family by surname or birth name), double spacing between panel sections
// 0.11.1 panning: the tree may leave the screen until one card is left (no longer held inside the overview), zoom free again
// 0.11.2 relation pills for blood relatives of any degree (great-great-grandfather, grand-niece, cousins ...)
// 0.12.0 Statistics view, cause of death, display translation of occupations, causes and places
// 0.13.0 Title Case UI text, table layout in the list, short "Great²-" pills, more occupations, equal statistics cards, pyramid of the deceased
// 0.14.0 "My Family": highlight the direct blood line (ancestors and descendants by birth)
// 0.14.1 family filter and list family groups by surname or birth name only, without partners
// 0.14.2 list grouping "Familie" instead of "Herkunft" in German
// 0.14.3 step-parent line: no second birth line when the child is also under the birth parents' union; the dashed line drops straight onto the birth bar
// 0.14.4 timeline events and eras from 1618 to 1870
// 0.15.0 favourites in the home person picker; focus person with its own frame and pill, tooltips relative to it
// 0.15.1 photo preview fits the whole picture on screen (only shrinks, never enlarges)
// 0.15.2 shared modules moved to tools/shared (no visible change)
// 0.15.3 mouse wheel zooms again with page zoom or display scaling (wheel notches recognised by wheelDelta)
// 0.16.0 profile photo opens in full size; the uncropped upload is kept (photoOriginal)
// 0.16.1 wheel always zooms (Shift+wheel or sideways swipe pans), smaller Ctrl+wheel steps; no dark fringe around photos
// 0.16.2  bar heights from the bars' own spans, lane order with fewest crossings, line jumps at unavoidable crossings
// 0.16.3 hovering a child's line also lights up the parents' line and dot; highlighted lines on top; solid grey lines
// 0.16.4 backdrop colour from the new --scrim design token (no visible change)
// 0.16.5 brand title is never translated
// 0.17.0 Header logo opens the tool overview (shared launcher); Home button removed
// 0.17.1  Tool overview links always open in the same window
// 0.18.0 profile photo opens as the first picture of a gallery with the image attachments
// 0.19.0 arrow at the top of a card folds away the branches above (ancestors and their families)
// 0.19.1 upper fold arrow on the right as well (badge steps aside), "Unfold All" button at the top left while anything is folded
// 0.19.2 profile photo: only the crop is kept again (now 640 × 640 px), the lightbox shows the crop
export const VERSION = "0.19.2";

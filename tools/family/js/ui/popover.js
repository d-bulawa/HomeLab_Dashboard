// Popovers, bottom sheets and the toast come from the shared module (tools/shared/popover.js);
// this tool's classes: fam-pop, fam-sheet, fam-backdrop, #fam-toast.

import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "fam", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

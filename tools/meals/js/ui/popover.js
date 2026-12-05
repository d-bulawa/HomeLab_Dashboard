// Popovers, bottom sheets and the toast come from the shared module (tools/shared/popover.js);
// this tool's classes: ml-pop, ml-sheet, ml-backdrop, #ml-toast.

import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "ml", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

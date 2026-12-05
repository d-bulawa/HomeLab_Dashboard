// Popovers, bottom sheets and the toast come from the shared module (tools/shared/popover.js);
// this tool's classes: mp-pop, mp-sheet, mp-backdrop, #mp-toast.

import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "mp", grip: "mp-grab" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

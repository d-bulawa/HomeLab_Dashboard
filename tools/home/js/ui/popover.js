// Popovers, bottom sheets and the toast come from tools/shared/popover.js;
// this tool's classes: hm-pop, hm-sheet, hm-backdrop, #hm-toast.
import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "hm", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

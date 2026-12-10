// Popovers, bottom sheets and the toast come from tools/shared/popover.js;
// this tool's classes: gn-pop, gn-sheet, gn-backdrop, #gn-toast.
import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "gn", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

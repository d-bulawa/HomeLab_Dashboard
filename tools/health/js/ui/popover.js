// Popovers, bottom sheets and the toast come from tools/shared/popover.js;
// this tool's classes: hl-pop, hl-sheet, hl-backdrop, #hl-toast.
import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "hl", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

// Popovers, bottom sheets and the toast come from tools/shared/popover.js;
// this tool's classes: pe-pop, pe-sheet, pe-backdrop, #pe-toast.
import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "pe", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

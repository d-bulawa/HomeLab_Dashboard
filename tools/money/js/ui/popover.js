// Popovers, bottom sheets and the toast come from tools/shared/popover.js;
// this tool's classes: mn-pop, mn-sheet, mn-backdrop, #mn-toast.
import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "mn", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

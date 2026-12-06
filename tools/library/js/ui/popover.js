// Popovers, bottom sheets and the toast come from tools/shared/popover.js;
// this tool's classes: lb-pop, lb-sheet, lb-backdrop, #lb-toast.
import { configurePopover } from "../../../shared/popover.js";

configurePopover({ prefix: "lb", grip: "m-sheet-grip" });

export { openPopover, closePopover, isOpen, menuKeys, toast } from "../../../shared/popover.js";

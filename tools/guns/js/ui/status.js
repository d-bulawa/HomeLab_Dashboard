// What the page shows while there is no data: loading, not signed in / not set up, server unreachable.
import { h, btn, icon } from "./dom.js";
import { t } from "../i18n.js";
import { connectionFields } from "./profile.js";

export function mountStatus(app, root) {
  const { store } = app;
  const draw = () => {
    const s = store.get();
    root.replaceChildren();
    if (s.status === "loading") return root.append(h("div", { class: "gn-empty", role: "status" }, h("span", { class: "gn-spinner", "aria-hidden": "true" }), h("p", {}, t("Loading…"))));
    if (s.status === "unconfigured") {
      const f = connectionFields();
      const form = h("form", { class: "gn-card gn-setup" },
        h("h2", { class: "gn-h2" }, icon("lock", { cls: "gn-h2ico" }), t("Connect to Mace Guns")),
        h("p", { class: "m-hint" }, t("Your data is stored by the Mace Guns server in your home network and is only readable after signing in with your Home Assistant user, if that user is on the server's list. Enter the server address and your own long-lived token.")),
        s.error ? h("div", { class: "m-notice", "data-level": "error", role: "alert" }, t(s.error)) : null,
        ...f.els,
        h("div", { class: "gn-endrow" }, h("button", { type: "submit", class: "m-btn", text: t("Save and Connect") })));
      form.addEventListener("submit", (e) => { e.preventDefault(); f.save(); app.connect(); });
      return root.append(form);
    }
    root.append(h("div", { class: "gn-empty", role: "alert" },
      icon("warn", { cls: "gn-emptyico" }),
      h("b", {}, s.status === "offline" ? t("The server cannot be reached") : t("Something went wrong")),
      h("p", {}, s.status === "offline" ? t("Check that the guns-api container is running and the address in the profile menu is right.") : s.error),
      btn(t("Try Again"), () => app.connect(), { iconName: "repeat" })));
  };
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("status") || changed.has("error")) draw(); });
  return { destroy: unsub };
}

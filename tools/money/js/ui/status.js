// What the page shows while there is no data: loading, not signed in / not set up, server unreachable.
import { h, btn, icon } from "./dom.js";
import { t } from "../i18n.js";
import { connectionFields } from "./profile.js";

export function mountStatus(app, root) {
  const { store } = app;
  const draw = () => {
    const s = store.get();
    root.replaceChildren();
    if (s.status === "loading") return root.append(h("div", { class: "mn-empty", role: "status" }, h("span", { class: "mn-spinner", "aria-hidden": "true" }), h("p", {}, t("Loading your accounts…"))));
    if (s.status === "unconfigured") {
      const f = connectionFields();
      const form = h("form", { class: "mn-card mn-setup" },
        h("h2", { class: "mn-h2" }, icon("lock", { cls: "mn-h2ico" }), t("Connect to Mace Money")),
        h("p", { class: "m-hint" }, t("Your bookings are stored by the Mace Money server in your home network and are only readable after signing in with your Home Assistant user. Enter the server address and your own long-lived token.")),
        s.error ? h("div", { class: "m-notice", "data-level": "error", role: "alert" }, s.error) : null,
        ...f.els,
        h("div", { class: "mn-endrow" }, h("button", { type: "submit", class: "m-btn", text: t("Save and Connect") })));
      form.addEventListener("submit", (e) => { e.preventDefault(); f.save(); app.connect(); });
      return root.append(form);
    }
    root.append(h("div", { class: "mn-empty", role: "alert" },
      icon("warn", { cls: "mn-emptyico" }),
      h("b", {}, s.status === "offline" ? t("The server cannot be reached") : t("Something went wrong")),
      h("p", {}, s.status === "offline" ? t("Check that the money-api container is running and the address in the profile menu is right.") : s.error),
      btn(t("Try Again"), () => app.connect(), { iconName: "repeat" })));
  };
  draw();
  const unsub = store.subscribe((changed) => { if (changed.has("status") || changed.has("error")) draw(); });
  return { destroy: unsub };
}

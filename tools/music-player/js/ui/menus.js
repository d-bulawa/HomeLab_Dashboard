// Shared menus: "Add to playlist" (row button and playback header), used by the list
// and the playback card.

import { h, icon } from "./dom.js";
import { openPopover, closePopover, menuKeys, toast } from "./popover.js";
import { t } from "../i18n.js";

function item(label, onClick, { lead, sub, current } = {}) {
  const b = h("button", { type: "button", role: "menuitem", class: "m-item mp-menuitem", "aria-current": current ? "true" : null, onclick: onClick },
    lead || null,
    sub ? h("span", { class: "m-item-text" }, h("span", { text: label }), h("span", { text: sub })) : h("span", { class: "m-item-name", text: label }));
  return b;
}
const sectionTitle = (text) => h("div", { class: "m-pop-title mp-section", text, role: "presentation" });

/** Inline "New playlist" form inside a menu. Resolves the created playlist. */
function newPlaylistForm(app, onCreated) {
  const input = h("input", { type: "text", "aria-label": t("Playlist name"), placeholder: t("Playlist name"), "data-autofocus": true });
  const form = h("form", { class: "mp-newpl" },
    h("label", { class: "mp-field" }, input),
    h("div", { class: "m-row" },
      h("button", { type: "button", class: "mp-link", text: t("Cancel"), onclick: () => closePopover() }),
      h("button", { type: "submit", class: "m-pill", "data-active": true, text: t("Create") })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    try {
      const pl = await app.client.createPlaylist(name);
      app.store.set({ playlists: [...app.store.get().playlists, pl] });
      await onCreated(pl);
      toast(t("Playlist {name} created.", { name }));
    } catch (err) { toast(t("Something went wrong: {msg}", { msg: err.message }), { error: true }); }
    closePopover();
  });
  return form;
}

async function ensurePlaylists(app) {
  if (app.store.get().playlists.length) return app.store.get().playlists;
  try { const list = await app.client.listPlaylists(); app.store.set({ playlists: list }); return list; } catch { return []; }
}

/** Menu for one or more tracks: current playlist (queue), existing playlist, new playlist. */
export async function openAddMenu(app, anchor, tracks) {
  const playlists = await ensurePlaylists(app);
  const queueName = app.queueName();
  openPopover({
    id: "add", anchor, role: "menu", label: t("Add to playlist"), width: 290,
    content: (close) => {
      const menu = h("div", { class: "mp-menu" });
      const render = () => {
        menu.replaceChildren(
          item(t("Current playlist"), async () => { close(); await app.act(() => app.client.playTracks(app.queueId(), tracks, "add")); toast(t("Added to {name}.", { name: queueName })); },
            { lead: icon("listAdd", { size: 18 }), sub: queueName }),
          h("div", { class: "m-sep" }),
          sectionTitle(t("Add to playlist")),
          ...playlists.map((p) => item(p.name, async () => { close(); await app.act(() => app.client.addToPlaylist(p.id, tracks)); toast(t("Added to {name}.", { name: p.name })); },
            { lead: h("span", { class: "m-swatch", "aria-hidden": "true" }) })),
          item(t("New playlist…"), () => {
            menu.replaceChildren(sectionTitle(t("New playlist")), newPlaylistForm(app, (pl) => app.act(() => app.client.addToPlaylist(pl.id, tracks))));
            menu.querySelector("input").focus();
          }, { lead: h("span", { class: "m-swatch", "data-web": true, "aria-hidden": "true" }, icon("plus", { size: 16 })) }),
        );
      };
      render();
      menuKeys(menu);
      return menu;
    },
  });
}

/** Playback header menu: add/remove current track, add to playlist, create playlist from track. */
export async function openTrackMenu(app, anchor) {
  const st = app.store.get();
  const cur = st.queue?.current;
  if (!cur) return;
  const track = st.detail || cur.track;
  const playlists = await ensurePlaylists(app);
  const queueName = app.queueName();
  const inQueue = st.queueItems.some((qi) => qi.track.key === track.key);
  openPopover({
    id: "playlist", anchor, role: "menu", label: t("Playlist actions"), width: 300,
    content: (close) => {
      const menu = h("div", { class: "mp-menu" });
      const fromTrack = async (by, name) => {
        close();
        const list = await app.act(() => app.client.tracksLike(track, by));
        if (!list?.length) return;
        await app.act(() => app.client.playTracks(app.queueId(), list, "replace"));
        app.store.set({ queueTitle: name });
      };
      menu.append(
        inQueue
          ? item(t("Remove from {name}", { name: queueName }), async () => {
              close();
              const qi = st.queueItems.find((x) => x.track.key === track.key && x.id !== cur.id) || st.queueItems.find((x) => x.track.key === track.key);
              await app.act(() => app.client.removeQueueItem(app.queueId(), qi.id));
              toast(t("Removed from {name}.", { name: queueName }));
            }, { lead: icon("listRemove", { size: 18 }) })
          : item(t("Add to {name}", { name: queueName }), async () => { close(); await app.act(() => app.client.playTracks(app.queueId(), [track], "add")); }, { lead: icon("listAdd", { size: 18 }) }),
        h("div", { class: "m-sep" }),
        sectionTitle(t("Add to playlist")),
        ...playlists.map((p) => item(p.name, async () => { close(); await app.act(() => app.client.addToPlaylist(p.id, [track])); toast(t("Added to {name}.", { name: p.name })); },
          { lead: h("span", { class: "m-swatch", "aria-hidden": "true" }) })),
        item(t("New playlist…"), () => {
          menu.replaceChildren(sectionTitle(t("New playlist")), newPlaylistForm(app, (pl) => app.act(() => app.client.addToPlaylist(pl.id, [track]))));
          menu.querySelector("input").focus();
        }, { lead: h("span", { class: "m-swatch", "data-web": true, "aria-hidden": "true" }, icon("plus", { size: 16 })) }),
        h("div", { class: "m-sep" }),
        sectionTitle(t("Create playlist from this track")),
        item(t("Same artist"), () => fromTrack("artist", track.artists[0]?.name || track.artist), { sub: track.artists[0]?.name || track.artist || "–" }),
        track.genre ? item(t("Same genre"), () => fromTrack("genre", track.genre), { sub: track.genre }) : null,
        track.year ? item(t("Same year"), () => fromTrack("year", String(track.year)), { sub: String(track.year) }) : null,
      );
      menuKeys(menu);
      return menu;
    },
  });
}

// ID3 round trip, alignment and the real server (spawned, MUSIC_AUTH=none, temp folders).
// Needs ffmpeg for the fixtures and the BPM job; those tests are skipped without it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readInfo, readImages, writeTags, parseTag } from "../id3.mjs";
import { alignLyricsToTranscript, normalizeWord } from "../align.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FF = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "music-api-"));
const music = path.join(tmp, "music"), data = path.join(tmp, "data");
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5e2a3f60000000049454e44ae426082", "hex");

/** 4 s of clicks at 120 BPM as MP3 (ffmpeg), or a fake frame stream without ffmpeg. */
function makeMp3(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (FF) {
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='if(lt(mod(t,0.5),0.02),sin(2*PI*1000*t),0)':s=44100:d=12", "-c:a", "libmp3lame", "-b:a", "96k", file]);
    if (r.status === 0) return;
  }
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(4000)]));
}

test("id3: write, read back, keep the audio", () => {
  const f = path.join(tmp, "a.mp3"); makeMp3(f);
  const audio = fs.readFileSync(f);
  const v1 = writeTags(audio, { title: "Erster", trackNumber: 3, genres: ["Rock"], images: [{ mime: "image/png", type: 0, desc: "", data: PNG }] });
  assert.equal(parseTag(v1).major, parseTag(audio).end ? parseTag(audio).major : 3, "keeps the tag version (v2.3 when there was none)");
  const v2 = writeTags(v1, { title: "Läuft ✓", bpm: 121, lyrics: "eins\nzwei", synced: [{ text: "eins", ms: 1500 }, { text: "zwei 漢", ms: 4200 }], images: [{ mime: "image/png", type: 0, desc: "", data: PNG }, ...readImages(v1)] });
  const info = readInfo(v2);
  assert.equal(info.title, "Läuft ✓");
  assert.equal(info.trackNumber, 3);
  assert.deepEqual(info.genres, ["Rock"]);
  assert.equal(info.bpm, 121);
  assert.equal(info.lyrics, "eins\nzwei");
  assert.deepEqual(info.synced, [{ text: "eins", ms: 1500 }, { text: "zwei 漢", ms: 4200 }]);
  assert.equal(info.images.length, 2);
  assert.equal(info.images[0].type, 3, "first picture is the front cover");
  assert.ok(v2.subarray(parseTag(v2).end).equals(audio.subarray(parseTag(audio).end)), "audio unchanged");
  const cleared = readInfo(writeTags(v2, { bpm: 0, lyrics: "", synced: [], images: [] }));
  assert.equal(cleared.bpm, 0); assert.equal(cleared.lyrics, ""); assert.equal(cleared.synced, null); assert.equal(cleared.images.length, 0);
  assert.equal(cleared.title, "Läuft ✓");
});

test("align: lines get the time of their first matched word", () => {
  assert.equal(normalizeWord("Straße!"), "strasse");
  const words = [["hello", 1], ["world", 1.5], ["this", 5], ["is", 5.3], ["fine", 5.6], ["la", 9]].map(([word, start]) => ({ word, start, end: start + 0.3 }));
  const out = alignLyricsToTranscript([{ text: "Hello world" }, { text: "missing words here" }, { text: "this is fine" }], words);
  assert.equal(out[0].ms, 1000); assert.equal(out[0].status, "matched");
  assert.equal(out[2].ms, 5000);
  assert.notEqual(out[1].status, "matched");
});

let srv, base;
before(async () => {
  makeMp3(path.join(music, "Artist", "Song.mp3"));
  fs.writeFileSync(path.join(music, "Artist", "Song.lrc"), "[00:01.00]old line\n");
  fs.writeFileSync(path.join(tmp, "secret.mp3"), "x");
  srv = spawn(process.execPath, [path.join(here, "..", "server.mjs")], { env: { ...process.env, MUSIC_AUTH: "none", MUSIC_DIR: music, MUSIC_DATA_DIR: data, MUSIC_PORT: "0" }, stdio: ["ignore", "pipe", "inherit"] });
  const port = await new Promise((resolve, reject) => {
    srv.stdout.on("data", (c) => { const m = /listening on (\d+)/.exec(String(c)); if (m) resolve(m[1]); });
    srv.on("exit", () => reject(new Error("server exited")));
  });
  base = `http://127.0.0.1:${port}/api`;
});
after(() => { srv?.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });

const q = "provider=filesystem_local--abc&path=Artist%2FSong.mp3";
const call = async (p, opts = {}) => { const r = await fetch(base + p, { ...opts, body: opts.body && JSON.stringify(opts.body) }); return { status: r.status, body: await r.json().catch(() => null) }; };

test("server: health, read, path safety", async () => {
  const h = await call("/health");
  assert.equal(h.body.ok, true);
  const f = await call(`/file?${q}`);
  assert.equal(f.status, 200);
  assert.equal(f.body.lrcSource, "sidecar");
  assert.equal(f.body.writable, true);
  for (const bad of ["../secret.mp3", "/etc/passwd", "Artist/../../secret.mp3"]) {
    assert.equal((await call(`/file?provider=x&path=${encodeURIComponent(bad)}`)).status, 404, bad);
  }
  assert.equal((await call("/file?provider=x&path=Artist/Song.mp3", { headers: { Origin: "http://evil.example" } })).status, 403);
});

test("server: save writes the file, the sidecar and a backup", async () => {
  const dataUrl = `data:image/png;base64,${PNG.toString("base64")}`;
  const r = await call(`/file?${q}`, { method: "PUT", body: { title: "Neu", bpm: 128, lrc: "[00:02.00]new line", images: [{ data: dataUrl }] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const info = readInfo(fs.readFileSync(path.join(music, "Artist", "Song.mp3")));
  assert.equal(info.title, "Neu"); assert.equal(info.bpm, 128);
  assert.deepEqual(info.synced, [{ text: "new line", ms: 2000 }]);
  assert.equal(info.images.length, 1);
  assert.match(fs.readFileSync(path.join(music, "Artist", "Song.lrc"), "utf8"), /new line/);
  const day = new Date().toISOString().slice(0, 10);
  const bak = path.join(data, "backups", day, "filesystem_local--abc", "Artist");
  assert.ok(fs.existsSync(path.join(bak, "Song.mp3")) && fs.existsSync(path.join(bak, "Song.lrc")));
  assert.equal(readInfo(fs.readFileSync(path.join(bak, "Song.mp3"))).title, "", "backup is the state before the change");
  assert.equal((await call(`/file?${q}`, { method: "PUT", body: { images: [{ url: "https://evil.example/x.jpg" }] } })).status, 400);
  assert.equal((await call(`/file?${q}`, { method: "PUT", body: { bpm: 999 } })).status, 400);
  // clearing the synced lyrics puts the sidecar away (it would win over the tag)
  await call(`/file?${q}`, { method: "PUT", body: { lrc: "" } });
  assert.equal(fs.existsSync(path.join(music, "Artist", "Song.lrc")), false);
});

test("server: BPM job over the whole file", { skip: !FF && "no ffmpeg" }, async () => {
  const start = await call("/bpm", { method: "POST", body: { provider: "x", path: "Artist/Song.mp3" } });
  assert.equal(start.status, 202);
  let job = start.body;
  for (let i = 0; i < 100 && !["done", "error"].includes(job.state); i++) { await new Promise((r) => setTimeout(r, 100)); job = (await call(`/jobs/${job.id}`)).body; }
  assert.equal(job.state, "done", job.error);
  assert.ok(Math.abs(job.result.bpm - 120) <= 1, `bpm ${job.result.bpm}`);
});

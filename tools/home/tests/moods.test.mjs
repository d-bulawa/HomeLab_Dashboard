import { test } from "node:test";
import assert from "node:assert/strict";
import { moodForElevation, sunElevation, currentMood, lampColor, lampLevel, kelvin, MOODS, MOOD_LIGHT } from "../js/view/moods.js";

test("mood from the sun's elevation", () => {
  assert.equal(moodForElevation(40), "day");
  assert.equal(moodForElevation(5), "golden");
  assert.equal(moodForElevation(-3), "blue");
  assert.equal(moodForElevation(-20), "night");
  assert.equal(moodForElevation(NaN), "day");
  for (const m of MOODS) assert.ok(MOOD_LIGHT[m], m);
});

test("sun from the clock (central Germany)", () => {
  // midsummer noon (UTC 11:20 ≈ solar noon at 10° E): about 62°; midwinter midnight: deep below
  const summer = sunElevation(new Date(Date.UTC(2026, 5, 21, 11, 20)));
  assert.ok(summer > 58 && summer < 66, `summer noon ${summer}`);
  const winterNight = sunElevation(new Date(Date.UTC(2026, 11, 21, 23, 0)));
  assert.ok(winterNight < -40, `winter midnight ${winterNight}`);
  // 21 December around 15:45 UTC (16:45 local) is after sunset in Germany
  assert.ok(sunElevation(new Date(Date.UTC(2026, 11, 21, 15, 45))) < 0);
});

test("current mood: fixed choice, HA sun, clock", () => {
  assert.equal(currentMood("night"), "night");
  assert.equal(currentMood("auto", { state: "above_horizon", attributes: { elevation: 30 } }), "day");
  assert.equal(currentMood("auto", { state: "below_horizon", attributes: { elevation: -10 } }), "night");
  assert.equal(currentMood("auto", null, new Date(Date.UTC(2026, 11, 21, 23, 0))), "night");
  assert.equal(currentMood("bogus", null, new Date(Date.UTC(2026, 5, 21, 11, 0))), "day");
});

test("lamp colour and level from HA attributes", () => {
  assert.equal(lampColor({ rgb_color: [255, 0, 0] }), 0xff0000);
  assert.equal(lampColor({ hs_color: [120, 100] }), 0x00ff00);
  assert.equal(lampColor({}), 0xffc98a);
  const warm = kelvin(2700), cold = kelvin(6500);
  assert.ok((warm & 0xff) < (cold & 0xff), "warmer light has less blue");
  assert.equal(lampLevel({ state: "off", attributes: { brightness: 255 } }), 0);
  assert.equal(lampLevel({ state: "on", attributes: {} }), 1);
  assert.equal(lampLevel({ state: "on", attributes: { brightness: 255 } }), 1);
  assert.equal(lampLevel({ state: "on", attributes: { brightness: 10 } }), 0.2);
});

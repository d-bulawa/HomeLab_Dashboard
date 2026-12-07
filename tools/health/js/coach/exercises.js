// Exercise guide: for each exercise of the plan generator a start and end pose (drawn by ui/figure.js),
// its props, three short steps and the muscle zones it trains. Keyed by the English name used in plan.js.
// Poses: side view faces right, hip at about (58, 90) when standing, floor at y = 145 (see figure.js).

import { L } from "./plan.js";

const STAND = { hip: [58, 90], torso: 180, arm: [3, 3], leg: [0, 0, 90] };
const FRONT = { view: "front", hip: [60, 90], torso: 180, arm: [8, 4], leg: [2, -2, 10] };
const pose = (base, extra) => ({ ...base, ...extra });

// figure.js PROPS is injected at render time (keeps this module free of DOM code and testable in Node).
const PROPS_REF = { p: null };
export const useProps = (p) => { PROPS_REF.p = p; };
const P = () => PROPS_REF.p;

export const EXERCISES = {
  "Biceps Curl": {
    zones: ["biceps", "forearms"],
    poses: [pose(STAND, { arm: [4, 8] }), pose(STAND, { arm: [6, 160] })],
    props: (g, s, i, over) => P().dumbbell(over, s.arms[0].e),
    steps: [L("Stand tall, dumbbells at your sides, palms facing forward."), L("Keep your elbows close to your body and curl the weights up to your shoulders."), L("Lower them slowly until your arms are straight again.")],
  },
  "Hammer Curl": {
    zones: ["biceps", "forearms"],
    poses: [pose(STAND, { arm: [4, 8] }), pose(STAND, { arm: [6, 160] })],
    props: (g, s, i, over) => P().dumbbell(over, s.arms[0].e, true),
    steps: [L("Hold the dumbbells at your sides, palms facing each other."), L("Curl them up without turning your wrists, elbows stay still."), L("Lower slowly and keep your shoulders relaxed.")],
  },
  "Triceps Dips": {
    zones: ["triceps", "shoulders", "chest"],
    poses: [{ hip: [62, 97], torso: 182, arm: { to: [52, 100], bend: -1 }, leg: [45, 0, 100] }, { hip: [64, 111], torso: 182, arm: { to: [52, 100], bend: -1 }, leg: { to: [94, 140], bend: -1, foot: 100 } }],
    props: (g) => P().bench(g, 8, 101, 46),
    steps: [L("Put your hands on the edge of a bench behind you, fingers forward."), L("Bend your elbows straight back and lower your hips until your upper arms are level."), L("Press back up until your arms are straight.")],
  },
  "Overhead Triceps Extension": {
    zones: ["triceps", "shoulders"],
    poses: [pose(STAND, { arm: [178, 178] }), pose(STAND, { arm: [172, 320] })],
    props: (g, s, i, over) => P().dumbbell(over, s.arms[0].e, true),
    steps: [L("Hold one dumbbell with both hands above your head."), L("Lower it behind your head by bending only the elbows."), L("Straighten your arms again, ribs down and core tight.")],
  },
  "Bench Press": {
    zones: ["chest", "triceps", "shoulders"],
    poses: [{ hip: [44, 92], torso: 90, head: 90, arm: [180, 180], leg: { to: [26, 139], bend: 1, foot: 100 } }, { hip: [44, 92], torso: 90, head: 90, arm: { to: [72, 78], bend: 1 }, leg: { to: [26, 139], bend: 1, foot: 100 } }],
    props: (g, s, i, over) => { P().bench(g, 34, 104, 62); P().plate(over, s.arms[0].e); },
    steps: [L("Lie on the bench, feet flat on the floor, grip the bar a bit wider than your shoulders."), L("Lower the bar to the middle of your chest with control."), L("Press it back up until your arms are straight, without locking hard.")],
  },
  "Incline Dumbbell Press": {
    zones: ["chest", "shoulders", "triceps"],
    poses: [{ hip: [48, 116], torso: 225, head: 200, arm: [180, 180], leg: [90, 0, 90] }, { hip: [48, 116], torso: 225, head: 200, arm: { to: [26, 76], bend: -1 }, leg: [90, 0, 90] }],
    props: (g, s, i, over) => { P().incline(g); P().dumbbell(over, s.arms[0].e); },
    steps: [L("Sit on a bench set to about 30 to 45 degrees, dumbbells at chest height."), L("Press them up until your arms are straight above your shoulders."), L("Lower slowly until your elbows are just below the bench.")],
  },
  "Push-Ups": {
    zones: ["chest", "triceps", "shoulders", "core"],
    poses: [{ hip: [52, 115], torso: 110, head: 110, arm: [0, 0], leg: [-70, -70, 0] }, { hip: [54.5, 125], torso: 98, head: 98, arm: { to: [84, 141], bend: -1 }, leg: [-82, -82, 0] }],
    steps: [L("Hands under your shoulders, body in one straight line from head to heels."), L("Lower your chest towards the floor, elbows at about 45 degrees."), L("Push back up. Too hard? Put your knees down.")],
  },
  "Pull-Ups": {
    zones: ["upperBack", "biceps", "forearms"],
    noFloor: true,
    poses: [{ hip: [60, 88], torso: 180, arm: [180, 180], leg: [4, -12, 100] }, { hip: [60, 64], torso: 180, arm: { to: [60, 14], bend: 1 }, leg: [8, -14, 100] }],
    props: (g) => P().bar(g, 14),
    steps: [L("Hang from the bar, hands a bit wider than your shoulders."), L("Pull your shoulder blades down and lift your chest towards the bar."), L("Lower yourself slowly until your arms are straight.")],
  },
  "Bent-Over Row": {
    zones: ["upperBack", "biceps", "lowerBack"],
    poses: [{ hip: [48, 94], torso: 128, head: 115, arm: [0, 0], leg: { to: [58, 140], bend: 1, foot: 90 } }, { hip: [48, 94], torso: 128, head: 115, arm: { to: [68, 96], bend: 1 }, leg: { to: [58, 140], bend: 1, foot: 90 } }],
    props: (g, s, i, over) => P().dumbbell(over, s.arms[0].e),
    steps: [L("Hinge at the hips with a flat back, knees slightly bent, weights hanging."), L("Pull the weights to your lower ribs, elbows close to your body."), L("Lower them with control, your back stays still.")],
  },
  "Lat Pulldown": {
    zones: ["upperBack", "biceps"],
    poses: [{ hip: [56, 117], torso: 186, arm: [180, 180], leg: [90, 0, 90] }, { hip: [56, 117], torso: 186, arm: { to: [62, 76], bend: 1 }, leg: [90, 0, 90] }],
    props: (g, s, i, over) => { P().seat(g); P().cable(g, s.arms[0].e, [s.arms[0].e[0], 4]); P().handle(over, s.arms[0].e); },
    steps: [L("Sit with your thighs under the pads, grip the bar wide."), L("Pull the bar down to your upper chest, leaning back only a little."), L("Let it rise slowly until your arms are straight.")],
  },
  "Shoulder Press": {
    zones: ["shoulders", "triceps"],
    poses: [pose(FRONT, { arm: [100, 180] }), pose(FRONT, { arm: [168, 176] })],
    props: (g, s, i, over) => s.arms.forEach((a) => P().dumbbell(over, a.e)),
    steps: [L("Stand tall, dumbbells at shoulder height, palms facing forward."), L("Press them overhead until your arms are straight."), L("Lower back to shoulder height without arching your back.")],
  },
  "Lateral Raise": {
    zones: ["shoulders"],
    poses: [pose(FRONT, { arm: [10, 4] }), pose(FRONT, { arm: [86, 90] })],
    props: (g, s, i, over) => s.arms.forEach((a) => P().dumbbell(over, a.e, true)),
    steps: [L("Stand with light dumbbells at your sides, elbows slightly bent."), L("Raise your arms out to the sides up to shoulder height."), L("Lower them slowly, do not swing.")],
  },
  "Face Pull": {
    zones: ["shoulders", "upperBack"],
    poses: [pose(STAND, { arm: [90, 92] }), pose(STAND, { arm: { to: [68, 44], bend: 1 } })],
    props: (g, s, i, over) => { P().post(g, 114); P().cable(g, s.arms[0].e, [114, 52]); P().handle(over, s.arms[0].e); },
    steps: [L("Set a rope at face height and step back until your arms are straight."), L("Pull the rope towards your face, elbows high and wide."), L("Squeeze your shoulder blades, then return slowly.")],
  },
  "Squat": {
    zones: ["quads", "glutes", "hamstrings", "core"],
    poses: [pose(STAND, { arm: { to: [56, 54], bend: 1 } }), { hip: [40, 112], torso: 152, head: 170, arm: { to: [55, 80], bend: 1 }, leg: { to: [58, 140], bend: -1, foot: 90 } }],
    props: (g, s, i, over) => P().plate(over, [s.shoulderC[0] - 3, s.shoulderC[1] - 3]),
    steps: [L("Stand with feet shoulder-width apart, bar resting on your upper back."), L("Push your hips back and bend your knees until your thighs are about level."), L("Drive up through your whole foot, knees in line with your toes.")],
  },
  "Romanian Deadlift": {
    zones: ["hamstrings", "glutes", "lowerBack"],
    poses: [pose(STAND, { arm: [6, 6] }), { hip: [42, 94], torso: 122, head: 112, arm: [0, 0], leg: { to: [58, 140], bend: -1, foot: 90 } }],
    props: (g, s, i, over) => P().plate(over, s.arms[0].e),
    steps: [L("Stand tall holding the bar in front of your thighs, knees soft."), L("Push your hips back and slide the bar down your legs, back flat."), L("Stop when you feel your hamstrings stretch, then stand up again.")],
  },
  "Lunges": {
    zones: ["quads", "glutes", "hamstrings"],
    poses: [pose(STAND, { arm: [2, 2] }), { hip: [54, 110], torso: 180, arm: [2, 2], leg: { to: [80, 140], bend: -1, foot: 90 }, leg2: { to: [26, 134], bend: 1, foot: 50 } }],
    props: (g, s, i, over) => P().dumbbell(over, s.arms[0].e, true),
    steps: [L("Stand tall, a dumbbell in each hand."), L("Take a long step forward and lower your back knee towards the floor."), L("Push off the front foot and step back to the start, then switch legs.")],
  },
  "Calf Raises": {
    zones: ["calves"],
    poses: [STAND, pose(STAND, { hip: [58, 84], leg: [0, 0, 35] })],
    steps: [L("Stand with the balls of your feet on a step or the floor."), L("Rise up onto your toes as high as you can."), L("Pause at the top, then lower your heels slowly.")],
  },
  "Plank": {
    zones: ["core", "shoulders"],
    poses: [{ hip: [56, 124], torso: 100, head: 100, arm: [0, 90], leg: [-80, -80, 0] }],
    steps: [L("Forearms on the floor, elbows under your shoulders."), L("Lift your body into one straight line, squeeze glutes and belly."), L("Hold and breathe calmly; stop before your hips sag.")],
  },
  "Hanging Leg Raise": {
    zones: ["core"],
    noFloor: true,
    poses: [{ hip: [60, 88], torso: 180, arm: [180, 180], leg: [2, 0, 100] }, { hip: [60, 88], torso: 184, arm: [180, 180], leg: [90, 92, 170] }],
    props: (g) => P().bar(g, 14),
    steps: [L("Hang from a bar with straight arms."), L("Lift your legs in front of you up to hip height without swinging."), L("Lower them slowly. Easier: bend your knees.")],
  },
  "Russian Twist": {
    zones: ["core"],
    poses: [{ hip: [48, 134], torso: 205, head: 190, arm: { to: [72, 118], bend: 1 }, leg: [118, 55, 120] }, { hip: [48, 134], torso: 205, head: 190, arm: { to: [64, 100], bend: 1 }, leg: [118, 55, 120] }],
    props: (g, s, i, over) => P().dumbbell(over, s.arms[0].e),
    steps: [L("Sit with knees bent, lean back slightly, feet on or just above the floor."), L("Hold a weight in both hands and turn your upper body to one side."), L("Turn to the other side, keep your back long.")],
  },
};

// Tips for sessions without exercises, by kind.
export const KIND_TIPS = {
  run: [L("Start slower than you think, the first minutes are a warm-up."), L("On easy runs you should still be able to talk."), L("Finish with five minutes of walking and light stretching.")],
  cardio: [L("Warm up for five minutes before the hard parts."), L("Keep a steady rhythm and breathe calmly."), L("Cool down slowly at the end.")],
  mobility: [L("Move slowly and without pain."), L("Hold each stretch for about 30 seconds and breathe."), L("Do both sides evenly.")],
  strength: [L("Warm up with five minutes of light cardio and a light first set."), L("Clean technique before heavy weight."), L("Rest one to two minutes between sets.")],
};

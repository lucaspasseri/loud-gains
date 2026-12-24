// Match the entire exercise field, never words inside a longer name.
const exercises = new Map([
  ["hot squash", "Hack squat"],
  ["hockey squash", "Hack squat"],
]);

export function spokenExercise(name: string) {
  return exercises.get(name.toLowerCase().replaceAll("-", " ")) ?? name;
}

export const spokenRepLabels = new Set(["wraps"]);

// Inputs have already passed through the shared JS shape/identity projection.
export const projected =
  (call) =>
  (...args) =>
    JSON.parse(call(JSON.stringify(args)));

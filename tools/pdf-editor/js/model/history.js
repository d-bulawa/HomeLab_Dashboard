// Undo/redo over immutable snapshots of the document state (pure). Each push stores the whole
// state object; entries share unchanged arrays, so a snapshot costs little. Limited to `limit`.

export function createHistory(initial, limit = 60) {
  let past = [];
  let future = [];
  let present = { state: initial, label: "" };
  return {
    get state() { return present.state; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** Label of the step undo would revert / redo would repeat. */
    get undoLabel() { return present.label; },
    get redoLabel() { return future[0]?.label || ""; },
    push(state, label = "") {
      if (state === present.state) return false;
      past.push(present);
      if (past.length > limit) past = past.slice(past.length - limit);
      present = { state, label };
      future = [];
      return true;
    },
    /** Replace the present state without a new step (e.g. typing into the same field). */
    replace(state) { present = { ...present, state }; },
    undo() {
      if (!past.length) return null;
      future.unshift(present);
      present = past.pop();
      return present.state;
    },
    redo() {
      if (!future.length) return null;
      past.push(present);
      present = future.shift();
      return present.state;
    },
    reset(state) { past = []; future = []; present = { state, label: "" }; },
  };
}

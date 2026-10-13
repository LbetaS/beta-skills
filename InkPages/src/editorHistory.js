function normalizeSnapshot(snapshot) {
  const value = String(snapshot?.value ?? '');
  const selectionStart = Math.max(0, Math.min(Number(snapshot?.selectionStart) || 0, value.length));
  const selectionEnd = Math.max(selectionStart, Math.min(Number(snapshot?.selectionEnd) || 0, value.length));

  return {
    value,
    selectionStart,
    selectionEnd,
  };
}

function sameSnapshot(left, right) {
  return (
    left.value === right.value &&
    left.selectionStart === right.selectionStart &&
    left.selectionEnd === right.selectionEnd
  );
}

export function createEditorHistory(initialSnapshot, limit = 100) {
  const maximum = Math.max(2, Number(limit) || 100);
  const entries = [
    {
      snapshot: normalizeSnapshot(initialSnapshot),
      group: null,
    },
  ];
  let cursor = 0;

  return {
    record(snapshot, { group = null } = {}) {
      const nextSnapshot = normalizeSnapshot(snapshot);
      const current = entries[cursor];
      if (sameSnapshot(current.snapshot, nextSnapshot)) return false;
      entries.splice(cursor + 1);

      if (group && current.group === group) {
        current.snapshot = nextSnapshot;
      } else {
        entries.push({
          snapshot: nextSnapshot,
          group,
        });
        if (entries.length > maximum) entries.shift();
      }
      cursor = entries.length - 1;
      return true;
    },

    undo() {
      if (cursor <= 0) return null;
      cursor -= 1;
      return { ...entries[cursor].snapshot };
    },

    canUndo() {
      return cursor > 0;
    },
    redo() {
      if (cursor >= entries.length - 1) return null;
      cursor += 1;
      return { ...entries[cursor].snapshot };
    },
    canRedo() { return cursor < entries.length - 1; },
  };
}

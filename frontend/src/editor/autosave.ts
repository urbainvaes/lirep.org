// The editor's autosave: an edit is saved a moment after it, one save at a
// time, and again if more was edited meanwhile; leaving the page waits for
// what is still unsaved.

import { ApiError } from "../api";

/** Thrown by `save` when the study must not be saved, with what to tell
 * the user instead of the usual "Could not save". */
export class SaveRefused extends Error {}

export interface AutosaveDeps<Saved> {
  /** The field a new study's name is typed in. */
  nameInput: HTMLInputElement;
  /** Whether the study is on the server yet (it is from its first save). */
  exists: () => boolean;
  /** The name to save under; "" if there is none yet. */
  name: () => string;
  /** Sends the study; null if the server refuses it. */
  save: (name: string) => Promise<Saved | null>;
  /** A save went through; `creating` if it made the study. */
  saved: (saved: Saved, creating: boolean) => void;
  /** Says where the saving is at. */
  status: (message: string, failed?: boolean) => void;
  /** An edit was made (called at once, before it is saved). */
  edited: () => void;
}

export type Autosave = ReturnType<typeof createAutosave>;

export function createAutosave<Saved>(deps: AutosaveDeps<Saved>) {
  let saveTimer: number | null = null;
  let saveInProgress = false;
  let saveAgain = false;
  // The study is being deleted: nothing is saved any more.
  let deleting = false;
  // Edits made, and edits saved: equal when everything is saved.
  let editVersion = 0;
  let savedVersion = 0;

  /** An edit was made: it is saved a moment later. */
  function schedule(delay = 250): void {
    if (deleting) return;
    editVersion++;
    deps.edited();
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    if (!deps.nameInput.value.trim()) {
      deps.status(
        !deps.exists()
          ? "Enter a name to start auto-saving."
          : "A name is required; other edits will save with the current name.",
      );
      if (!deps.exists()) return;
    }
    if (deps.nameInput.value.trim()) {
      deps.nameInput.classList.remove("study-name-input--attention");
      deps.status("Unsaved changes");
    }
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      void persist();
    }, delay);
  }

  /** Saves now, one save at a time: an edit made meanwhile is saved after. */
  async function persist(): Promise<void> {
    if (deleting) return;
    if (saveInProgress) {
      saveAgain = true;
      return;
    }
    const name = deps.name();
    if (!name) {
      deps.status("Enter a name to start auto-saving.");
      return;
    }

    saveInProgress = true;
    saveAgain = false;
    const savingVersion = editVersion;
    const creating = !deps.exists();
    deps.status("Saving…");
    try {
      const saved = await deps.save(name);
      if (!saved) throw new Error("Save failed");

      savedVersion = savingVersion;
      deps.saved(saved, creating);
      if (!deleting) {
        if (!deps.nameInput.value.trim()) {
          deps.status("Saved with the current name; enter a name to rename this study.");
        } else {
          deps.status(editVersion === savingVersion && !saveAgain ? "Saved" : "Saving…");
        }
      }
    } catch (err) {
      if (!deleting) {
        // With why, when the request says (no connection, the server failing, signed out).
        const why = err instanceof ApiError ? `${err.message} ` : "";
        deps.status(err instanceof SaveRefused ? err.message : `Could not save. ${why}Your edits are still here; change something or reconnect to retry.`, true);
      }
    } finally {
      saveInProgress = false;
      if (saveAgain) {
        saveAgain = false;
        if (!deleting) {
          if (saveTimer !== null) window.clearTimeout(saveTimer);
          saveTimer = null;
          void persist();
        }
      }
    }
  }

  /** Whether an edit is still unsaved, or a save under way. */
  const pending = () => editVersion !== savedVersion || saveInProgress;

  /** Saves what is still unsaved, now (before leaving the page): true once
   * everything is saved, false if a save didn't go through. */
  async function flush(): Promise<boolean> {
    while (pending()) {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = null;
      if (saveInProgress) {
        await new Promise((resolve) => window.setTimeout(resolve, 20));
        continue;
      }
      const previousVersion = savedVersion;
      await persist();
      if (savedVersion === previousVersion && !saveInProgress) return false;
    }
    return true;
  }

  /** Before deleting the study: nothing more is saved, and the save under
   * way, if any, is waited for. */
  async function stopForDelete(): Promise<void> {
    deleting = true;
    if (saveTimer !== null) window.clearTimeout(saveTimer);
    saveTimer = null;
    saveAgain = false;
    while (saveInProgress) await new Promise((resolve) => window.setTimeout(resolve, 20));
  }

  /** The delete failed: saving goes on. */
  function resume(): void {
    deleting = false;
    schedule(0);
  }

  return {
    schedule,
    persist,
    pending,
    flush,
    stopForDelete,
    resume,
    deleting: () => deleting,
    /** How many edits were made: what depends on the study can tell it changed. */
    version: () => editVersion,
  };
}

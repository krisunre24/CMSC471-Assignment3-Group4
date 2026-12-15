/**
 * Data notice shown on every visit.
 *
 * A modal dialog explains where the data comes from and which numbers are
 * calculated estimates. Visitors must acknowledge it before using the site.
 * It appears on every page load unless the visitor ticked "Don't show this
 * message again", which is saved in localStorage and respected on later
 * visits.
 */

export const HIDE_KEY = "dataNoticeHidden";

/**
 * Persistent storage, or null where the browser blocks access to it (for
 * example in some private modes). The notice then simply shows every time.
 */
function getLocalStorage() {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

/** Whether the visitor asked not to see the notice again. */
export function isHidden(storage) {
    try {
        return storage?.getItem(HIDE_KEY) === "1";
    } catch {
        return false;
    }
}

/** Save the "don't show again" choice; failing to save is not an error. */
export function rememberHidden(storage) {
    try {
        storage?.setItem(HIDE_KEY, "1");
    } catch {
        // The notice will show again next time, which is acceptable.
    }
}

/**
 * Show the notice in the given <dialog> unless the visitor chose to hide it.
 *
 * The dialog has no way out except its acknowledge controls. Escape is
 * blocked, and if a browser closes the dialog anyway it is reopened. Each
 * acknowledge control saves the "don't show again" choice only if its
 * checkbox (marked data-remember) is ticked. The "read more" link also
 * opens the collapsed dataset description and then follows its own #hash
 * to it.
 */
export function initializeDataNotice(
    dialog,
    storage = getLocalStorage()
) {
    if (!dialog || typeof dialog.showModal !== "function") {
        return;
    }

    if (isHidden(storage)) {
        return;
    }

    const remember = dialog.querySelector("[data-remember]");
    let acknowledged = false;

    const acknowledge = event => {
        acknowledged = true;

        if (remember?.checked) {
            rememberHidden(storage);
        }

        dialog.close();

        // A control can ask for a collapsed section to be opened, so the
        // link it follows lands on visible content.
        const target = event?.currentTarget?.dataset?.open;

        if (target) {
            globalThis.document?.getElementById(target)
                ?.setAttribute("open", "");
        }
    };

    // Escape closes a modal dialog by default. Browsers only allow this to
    // be cancelled after the visitor has interacted with the page, so the
    // close handler below is the guarantee.
    dialog.addEventListener("cancel", event => event.preventDefault());

    dialog.addEventListener("close", () => {
        if (!acknowledged) {
            dialog.showModal();
        }
    });

    for (const control of dialog.querySelectorAll("[data-acknowledge]")) {
        control.addEventListener("click", acknowledge);
    }

    dialog.showModal();
}

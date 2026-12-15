/**
 * Section sidebar.
 *
 * Highlights the link of the part of the page the visitor is reading. The
 * active section is the last one whose top edge has scrolled above a
 * reading line a little way down the screen.
 */

// Fraction of the window height, from the top, where "current" is judged.
const READING_LINE = 0.35;

/**
 * Pick the active section.
 *
 * `sections` lists { id, top, hidden } in page order, with top measured from
 * the top of the window. Hidden sections (not yet shown, or removed from the
 * layout) are ignored. At the very bottom of the page the last visible
 * section wins, so a short final section can still be reached.
 */
export function findActiveId(sections, line, atBottom = false) {
    const visible = sections.filter(section => !section.hidden);

    if (visible.length === 0) {
        return null;
    }

    if (atBottom) {
        return visible[visible.length - 1].id;
    }

    const passed = visible.filter(section => section.top <= line);

    return passed.length ? passed[passed.length - 1].id : visible[0].id;
}

/** Measure one element, treating a missing or collapsed one as hidden. */
function measure(id) {
    const element = document.getElementById(id);

    if (!element) {
        return { id, top: 0, hidden: true };
    }

    const box = element.getBoundingClientRect();

    return {
        id,
        top: box.top,
        hidden: element.hidden || (box.width === 0 && box.height === 0)
    };
}

/**
 * Keep the highlighted link in step with scrolling.
 *
 * Top-level links carry data-section and optional sub-links sit in a nested
 * list. A sub-link is only highlighted while its parent section is active.
 */
export function initializeSectionNav(nav) {
    if (!nav) {
        return;
    }

    const topLinks = [...nav.querySelectorAll("a[data-section]")]
        .filter(link => !link.closest(".sidebar-sublist"));
    const subLinks = [...nav.querySelectorAll(".sidebar-sublist a")];

    const idOf = link => link.getAttribute("href").slice(1);

    /**
     * Scroll the sidebar itself so the active link is in view. On narrow
     * screens the bar scrolls sideways and on short windows the sidebar
     * scrolls vertically; either way the highlight must not be off screen.
     */
    const reveal = link => {
        const bar = nav.getBoundingClientRect();
        const box = link.getBoundingClientRect();
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches ? "auto" : "smooth";

        // One scroll for both directions: a second smooth scroll would
        // cancel the first.
        const left = nav.scrollWidth > nav.clientWidth
            ? box.left - bar.left - (bar.width - box.width) / 2
            : 0;
        const top = nav.scrollHeight > nav.clientHeight
            ? box.top - bar.top - (bar.height - box.height) / 2
            : 0;

        if (left !== 0 || top !== 0) {
            nav.scrollBy({ left, top, behavior });
        }
    };

    const mark = (links, activeId) => {
        for (const link of links) {
            const isActive = idOf(link) === activeId;
            const changed = isActive && !link.classList.contains("is-active");

            link.classList.toggle("is-active", isActive);

            if (isActive) {
                link.setAttribute("aria-current", "location");
            } else {
                link.removeAttribute("aria-current");
            }

            if (changed) {
                reveal(link);
            }
        }
    };

    function update() {
        const line = window.innerHeight * READING_LINE;
        const atBottom = window.innerHeight + window.scrollY
            >= document.documentElement.scrollHeight - 2;

        const activeId = findActiveId(
            topLinks.map(link => measure(idOf(link))),
            line,
            atBottom
        );

        mark(topLinks, activeId);

        // Sub-links belong to the active section's own list.
        const activeLink = topLinks.find(link => idOf(link) === activeId);
        const ownSubLinks = activeLink
            ?.parentElement.querySelectorAll(".sidebar-sublist a") ?? [];

        const subId = ownSubLinks.length
            ? findActiveId(
                [...ownSubLinks].map(link => measure(idOf(link))),
                line,
                false
            )
            : null;

        // Before the first sub-section is reached, none is highlighted.
        const firstSub = ownSubLinks[0];
        const reached = firstSub
            && measure(idOf(firstSub)).top <= line;

        mark(subLinks, reached ? subId : null);
    }

    let queued = false;

    const schedule = () => {
        if (queued) {
            return;
        }

        queued = true;

        requestAnimationFrame(() => {
            queued = false;
            update();
        });
    };

    window.addEventListener("scroll", schedule, { passive: true });
    // A resize changes how much of the sidebar is visible, so bring the
    // current link back into view even though it has not changed.
    window.addEventListener("resize", () => {
        schedule();

        requestAnimationFrame(() => {
            const current = nav.querySelector(".sidebar-sublist a.is-active")
                ?? nav.querySelector("a.is-active");

            if (current) {
                reveal(current);
            }
        });
    });

    // Sections appear after the data loads and collapse when opened or
    // closed, which changes the layout without any scrolling.
    if (typeof ResizeObserver === "function") {
        new ResizeObserver(schedule).observe(document.body);
    }

    update();
}

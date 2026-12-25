/**
 * Hands focus back after an overlay that opened from no Radix trigger closes, which Radix leaves on the page body. By
 * then whatever opened it may have left the page, been replaced, disabled or hidden, so focus goes to the first of
 * `candidates` that takes it. The page body, where focus sits when nothing had it (Safari focuses no button clicked),
 * and anything in a part of the page hidden from assistive technology, are no place to hand it back to. One that is no
 * control, such as the wrapper standing in for one, takes focus just this once. Like Radix, it never scrolls the page.
 */
export function restoreFocus(
    candidates: (HTMLElement | null | undefined)[],
): void {
    for (const candidate of candidates) {
        if (
            !candidate?.isConnected ||
            candidate === candidate.ownerDocument.body ||
            candidate.closest('[aria-hidden="true"]') !== null
        ) {
            continue;
        }

        const isControl =
            candidate.tabIndex >= 0 || candidate.hasAttribute('tabindex');

        if (!isControl) {
            candidate.setAttribute('tabindex', '-1');
        }

        candidate.focus({ preventScroll: true });

        // Something disabled, hidden or inert takes no focus, so the next one is tried.
        if (candidate.ownerDocument.activeElement === candidate) {
            if (!isControl) {
                candidate.addEventListener(
                    'blur',
                    () => candidate.removeAttribute('tabindex'),
                    { once: true },
                );
            }

            return;
        }

        if (!isControl) {
            candidate.removeAttribute('tabindex');
        }
    }
}

/**
 * The commit card a keyboard action belongs to.
 *
 * Focus inside a reply or a commit wins. On a commit's own page no card has
 * focus until the reader tabs into one, so the page marks its main commit with
 * `data-focused` and that card receives the shortcut.
 */
export function commitActionScope(
    active: Element | null,
    root: ParentNode,
): Element | null {
    return (
        active?.closest('[data-reply], [data-commit]') ??
        root.querySelector('[data-commit][data-focused]')
    );
}

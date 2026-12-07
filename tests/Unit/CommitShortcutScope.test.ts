import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commitActionScope } from '../../resources/js/lib/commit-shortcuts.ts';

function element(name: string): Element {
    return { name } as unknown as Element;
}

function rootReturning(focused: Element | null): ParentNode {
    return {
        querySelector: (selector: string) =>
            selector === '[data-commit][data-focused]' ? focused : null,
    } as unknown as ParentNode;
}

void test('focus inside a reply or commit wins over the page commit', () => {
    for (const name of ['reply', 'commit']) {
        const focused = element(name);
        const active = { closest: () => focused } as unknown as Element;
        const root = {
            querySelector: () => {
                throw new Error('must not fall back to the page commit');
            },
        } as unknown as ParentNode;

        assert.equal(commitActionScope(active, root), focused);
    }
});

void test('the commit page falls back to its focused commit', () => {
    const focused = element('page commit');
    const active = { closest: () => null } as unknown as Element;

    assert.equal(commitActionScope(active, rootReturning(focused)), focused);
    assert.equal(commitActionScope(null, rootReturning(focused)), focused);
});

void test('nothing focused and no page commit resolves to nothing', () => {
    const active = { closest: () => null } as unknown as Element;

    assert.equal(commitActionScope(active, rootReturning(null)), null);
    assert.equal(commitActionScope(null, rootReturning(null)), null);
});
